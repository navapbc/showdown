import { stub } from "@std/testing/mock";
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import handler from "./mod.ts";

const { createContext } = SlackFunctionTester("run_session");

const inputs = {
  channel: "C_POINTBREAK",
  creator: "U_LEAD",
  title: "ACME-9204 provider search",
  voters: ["U1", "U2", "U3"],
  jira_base_url: "https://jira.example.net",
  jira_project_keys: "ACME",
  interactivity: {
    interactivity_pointer: "111.222.b79",
    interactor: { id: "U_LEAD", secret: "shhh" },
  },
};

const env = { LOG_LEVEL: "ERROR" };

/**
 * Stub `fetch` so the handler talks to a fake Slack instead of the real one.
 *
 * Every session now begins by reading the channel's Jira default, so that
 * read is answered here rather than in each test. `channelRow` is what the
 * datastore holds for this channel; the empty default is a channel nobody
 * has ever configured.
 */
function stubSlack(
  respond: (url: string, body: FormData) => string,
  channelRow: Record<string, string> = {},
  /** The session's claim ticket. Null is a session somebody already closed. */
  sessionRow: Record<string, string> | null = { session_id: "Fx1" },
) {
  return stub(
    globalThis,
    "fetch",
    async (url: string | URL | Request, options?: RequestInit) => {
      const request = url instanceof Request ? url : new Request(url, options);
      const body = await request.formData();
      const datastore = body.get("datastore");
      const isGet = request.url.endsWith("/apps.datastore.get");

      if (isGet && datastore === "showdown_channel_config") {
        return new Response(
          JSON.stringify({ ok: true, item: channelRow }),
          { status: 200 },
        );
      }
      // Opening and taking the claim ticket is plumbing every session does,
      // so answer it here and let each test assert about its own calls.
      if (datastore === "showdown_sessions") {
        return new Response(
          JSON.stringify({
            ok: true,
            ...(isGet ? { item: sessionRow ?? {} } : {}),
          }),
          { status: 200 },
        );
      }
      return new Response(respond(request.url, body), { status: 200 });
    },
  );
}

/** A configured channel, as the datastore would return it. */
function channelRow(baseUrl: string, projectKeys: string) {
  return {
    channel_id: "C_POINTBREAK",
    jira_base_url: baseUrl,
    jira_project_keys: projectKeys,
  };
}

Deno.test("posting the session opens the cards and keeps the step running", async () => {
  let posted: FormData | undefined;

  using _fetch = stubSlack((url, body) => {
    assertEquals(url, "https://slack.com/api/chat.postMessage");
    posted = body;
    return `{"ok": true, "ts": "1699.0001"}`;
  });

  const result = await handler(createContext({ inputs, env }));

  // Incomplete on purpose: the buttons stay live until reveal or cancel.
  assertEquals(result, { completed: false });

  assertEquals(posted?.get("channel"), "C_POINTBREAK");
  assertEquals(
    posted?.get("text"),
    "Voting on ACME-9204 provider search",
  );

  const blocks = JSON.parse(posted?.get("blocks") as string);
  assertEquals(
    blocks.find((b: { block_id: string }) => b.block_id === "cards")
      .elements.length,
    7,
  );
  assertStringIncludes(
    blocks[0].text.text,
    "<https://jira.example.net/browse/ACME-9204|ACME-9204>",
  );
  // Positional once, brittle forever: the deck adds an image block ahead of
  // this one, so look for the line rather than counting to it.
  assertStringIncludes(
    blocks.map((b: { text?: { text: string } }) => b.text?.text ?? "").join(
      "\n",
    ),
    "*Voted (0 of 3):* _nobody yet_",
  );

  // Nothing configured the deck, so the hosted one is what went out.
  assertEquals(
    blocks.find((b: { type: string }) => b.type === "image"),
    {
      type: "image",
      image_url: "https://navapbc.github.io/showdown/deal.gif",
      alt_text: "Three face-down Showdown cards",
    },
  );
});

Deno.test("opening references the configured GIF and retries an inaccessible file with text", async () => {
  const blocksSent: { slack_file?: { id: string }; block_id?: string }[][] = [];
  using _fetch = stubSlack((_url, body) => {
    blocksSent.push(JSON.parse(body.get("blocks") as string));
    return blocksSent.length === 1
      ? '{"ok":false,"error":"invalid_blocks"}'
      : '{"ok":true}';
  });
  const result = await handler(createContext({
    inputs,
    env: {
      ...env,
      SHOWDOWN_CARD_FILES: '{"deal.gif":"FOPENING"}',
    },
  }));
  assertEquals(result, { completed: false });
  assertEquals(blocksSent.length, 2);
  assertEquals(blocksSent[0][2].slack_file?.id, "FOPENING");
  assertEquals(blocksSent[1][2].block_id, "cards");
});

Deno.test("the hosted animation and voting controls open in one post", async () => {
  const gif = "https://navapbc.github.io/showdown/deal.gif";
  const calls: string[] = [];
  using _fetch = stubSlack((url, body) => {
    calls.push(url);
    const blocks = JSON.parse(body.get("blocks") as string);
    assertEquals(blocks[2].image_url, gif);
    assertEquals(blocks[3].block_id, "cards");
    assertEquals(blocks[5].block_id, "controls");
    return '{"ok":true,"ts":"1699.0001"}';
  });
  const result = await handler(createContext({
    inputs,
    env: {
      ...env,
      SHOWDOWN_CARD_FILES: JSON.stringify({
        "deal.gif": gif,
        "dealt.png": "FFAN",
      }),
    },
  }));
  assertEquals(calls, ["https://slack.com/api/chat.postMessage"]);
  assertEquals(result, { completed: false });
});

Deno.test("Reveal pairs one numeric vote with its card before removing the vote", async () => {
  const calls: string[] = [];
  using _fetch = stubSlack((url, body) => {
    const method = url.split("/").pop()!;
    calls.push(method);
    if (method === "apps.datastore.query") {
      return '{"ok":true,"items":[{"user_id":"U1","value":"5"}]}';
    }
    if (method === "chat.update") {
      const blocks = JSON.parse(body.get("blocks") as string);
      assertEquals(blocks[2].accessory, {
        type: "image",
        alt_text: "Planning poker card: 5",
        slack_file: { id: "FFIVE" },
      });
      assertEquals(blocks[2].text.text, "*1 person voted 5*\n<@U1>");
      assertEquals(blocks[3].text.text, "*Average: 5*");
    }
    return '{"ok":true}';
  });
  const action = { action_id: "reveal", block_id: "controls", type: "button" };
  // The SDK registers this router at runtime on the exported function.
  assert(
    "blockActions" in handler && typeof handler.blockActions === "function",
  );
  await handler.blockActions({
    ...createContext({
      inputs,
      env: { ...env, SHOWDOWN_CARD_FILES: '{"5.png":"FFIVE"}' },
    }),
    action,
    body: {
      actions: [action],
      api_app_id: "A1",
      enterprise: null,
      is_enterprise_install: false,
      team: { id: "T1", domain: "test" },
      token: "test",
      trigger_id: "trigger",
      user: { id: inputs.creator, name: "lead", team_id: "T1" },
      function_data: {
        execution_id: "Fx1",
        function: { callback_id: "run_session" },
        inputs,
      },
      interactivity: inputs.interactivity,
      container: { channel_id: inputs.channel, message_ts: "1699.0001" },
    },
  });
  assertEquals(calls, [
    "apps.datastore.query",
    "chat.update",
    "apps.datastore.bulkDelete",
    "functions.completeSuccess",
  ]);
});

Deno.test("a channel's Jira survives into the vote and reveal updates", async () => {
  // The step carries no Jira and neither does the deployment, so the channel
  // row is the only thing that can link the title. Every update rebuilds the
  // whole message, so each one has to read that row again.
  const bare = { ...inputs, jira_base_url: "", jira_project_keys: "" };
  const linked = "<https://jira.example.net/browse/ACME-9204|ACME-9204>";

  for (
    const [actionId, blockId, actor] of [
      // Only a listed voter may vote, and only the creator may reveal.
      ["vote_5", "cards", "U1"],
      ["reveal", "controls", inputs.creator],
    ] as const
  ) {
    let updated: FormData | undefined;
    using _fetch = stubSlack(
      (url, body) => {
        if (url.endsWith("/apps.datastore.query")) {
          return '{"ok":true,"items":[{"user_id":"U1","value":"5"}]}';
        }
        if (url.endsWith("/chat.update")) updated = body;
        return '{"ok":true}';
      },
      channelRow("https://jira.example.net", "ACME"),
    );

    const action = { action_id: actionId, block_id: blockId, type: "button" };
    assert(
      "blockActions" in handler && typeof handler.blockActions === "function",
    );
    await handler.blockActions({
      ...createContext({ inputs: bare, env }),
      action: { ...action, value: "5" },
      body: {
        actions: [action],
        api_app_id: "A1",
        enterprise: null,
        is_enterprise_install: false,
        team: { id: "T1", domain: "test" },
        token: "test",
        trigger_id: "trigger",
        user: { id: actor, name: "voter", team_id: "T1" },
        function_data: {
          execution_id: "Fx1",
          function: { callback_id: "run_session" },
          inputs: bare,
        },
        interactivity: bare.interactivity,
        container: { channel_id: bare.channel, message_ts: "1699.0001" },
      },
    });

    const blocks = JSON.parse(updated?.get("blocks") as string);
    assertStringIncludes(blocks[0].text.text, linked);
  }
});

/** Cast a card as `voter`, against whatever the stub is answering. */
function castVote(voter: string) {
  const action = { action_id: "vote_5", block_id: "cards", type: "button" };
  assert(
    "blockActions" in handler && typeof handler.blockActions === "function",
  );
  return handler.blockActions({
    ...createContext({ inputs, env }),
    action: { ...action, value: "5" },
    body: {
      actions: [action],
      api_app_id: "A1",
      enterprise: null,
      is_enterprise_install: false,
      team: { id: "T1", domain: "test" },
      token: "test",
      trigger_id: "trigger",
      user: { id: voter, name: "voter", team_id: "T1" },
      function_data: {
        execution_id: "Fx1",
        function: { callback_id: "run_session" },
        inputs,
      },
      interactivity: inputs.interactivity,
      container: { channel_id: inputs.channel, message_ts: "1699.0001" },
    },
  });
}

const everyVote = JSON.stringify({
  ok: true,
  items: inputs.voters.map((user_id) => ({ user_id, value: "5" })),
});

Deno.test("the last vote in closes the round with nobody pressing Reveal", async () => {
  const calls: string[] = [];
  let updated: FormData | undefined;

  using _fetch = stubSlack((url, body) => {
    const method = url.split("/").pop()!;
    calls.push(method);
    if (method === "apps.datastore.query") return everyVote;
    if (method === "chat.update") updated = body;
    return '{"ok":true}';
  });

  await castVote("U3");

  const blocks = JSON.parse(updated?.get("blocks") as string);
  assertStringIncludes(
    blocks[1].elements[0].text,
    "revealed once everyone had voted",
  );
  assertEquals(blocks[2].text.text, "*3 people voted 5*\n<@U1>, <@U2>, <@U3>");
  assert(calls.includes("functions.completeSuccess"));
  // The votes are gone the moment they are shown, same as a manual reveal.
  assert(calls.includes("apps.datastore.bulkDelete"));
});

Deno.test("a vote with somebody still out only refreshes the cards", async () => {
  const calls: string[] = [];
  let updated: FormData | undefined;

  using _fetch = stubSlack((url, body) => {
    const method = url.split("/").pop()!;
    calls.push(method);
    if (method === "apps.datastore.query") {
      return '{"ok":true,"items":[{"user_id":"U1","value":"5"},{"user_id":"U2","value":"5"}]}';
    }
    if (method === "chat.update") updated = body;
    return '{"ok":true}';
  });

  await castVote("U2");

  const blocks = JSON.parse(updated?.get("blocks") as string);
  assertStringIncludes(
    blocks.map((b: { text?: { text: string } }) => b.text?.text ?? "").join(
      "\n",
    ),
    "*Waiting on:* <@U3>",
  );
  assertEquals(calls.includes("functions.completeSuccess"), false);
});

Deno.test("a last vote that loses the race leaves the finished message alone", async () => {
  const calls: string[] = [];
  using _fetch = stubSlack(
    (url) => {
      const method = url.split("/").pop()!;
      calls.push(method);
      if (method === "apps.datastore.query") return everyVote;
      return '{"ok":true}';
    },
    {},
    // Reveal, Cancel, or a simultaneous last vote already took the ticket.
    null,
  );

  await castVote("U3");

  assertEquals(calls.includes("chat.update"), false);
  assertEquals(calls.includes("functions.completeSuccess"), false);
});

Deno.test("Jira config falls back to the environment when the trigger omits it", async () => {
  let posted: FormData | undefined;

  using _fetch = stubSlack((_url, body) => {
    posted = body;
    return `{"ok": true, "ts": "1699.0001"}`;
  });

  await handler(createContext({
    inputs: { ...inputs, jira_base_url: "", jira_project_keys: "" },
    env: {
      ...env,
      JIRA_BASE_URL: "https://navapbc.atlassian.net",
      JIRA_PROJECT_KEYS: "ACME",
    },
  }));

  const blocks = JSON.parse(posted?.get("blocks") as string);
  assertStringIncludes(
    blocks[0].text.text,
    "<https://navapbc.atlassian.net/browse/ACME-9204|ACME-9204>",
  );
});

Deno.test("a channel's default links the tickets when the step is blank", async () => {
  let posted: FormData | undefined;

  using _fetch = stubSlack(
    (_url, body) => {
      posted = body;
      return `{"ok": true, "ts": "1699.0001"}`;
    },
    channelRow("https://jira.example.net", "ACME"),
  );

  await handler(createContext({
    inputs: { ...inputs, jira_base_url: "", jira_project_keys: "" },
    // Set, and deliberately different: the channel must win over this.
    env: {
      ...env,
      JIRA_BASE_URL: "https://navapbc.atlassian.net",
      JIRA_PROJECT_KEYS: "ACME",
    },
  }));

  const blocks = JSON.parse(posted?.get("blocks") as string);
  assertStringIncludes(
    blocks[0].text.text,
    "<https://jira.example.net/browse/ACME-9204|ACME-9204>",
  );
});

Deno.test("the workflow step overrides the channel's default", async () => {
  let posted: FormData | undefined;

  using _fetch = stubSlack(
    (_url, body) => {
      posted = body;
      return `{"ok": true, "ts": "1699.0001"}`;
    },
    channelRow("https://navapbc.atlassian.net", "ACME"),
  );

  // `inputs` names jira.example.net, which is the most specific layer.
  await handler(createContext({ inputs, env }));

  const blocks = JSON.parse(posted?.get("blocks") as string);
  assertStringIncludes(
    blocks[0].text.text,
    "<https://jira.example.net/browse/ACME-9204|ACME-9204>",
  );
});

Deno.test("a channel nobody configured still falls through to the environment", async () => {
  let posted: FormData | undefined;

  using _fetch = stubSlack((_url, body) => {
    posted = body;
    return `{"ok": true, "ts": "1699.0001"}`;
  });

  await handler(createContext({
    inputs: { ...inputs, jira_base_url: "", jira_project_keys: "" },
    env: {
      ...env,
      JIRA_BASE_URL: "https://navapbc.atlassian.net",
      JIRA_PROJECT_KEYS: "ACME",
    },
  }));

  const blocks = JSON.parse(posted?.get("blocks") as string);
  assertStringIncludes(
    blocks[0].text.text,
    "<https://navapbc.atlassian.net/browse/ACME-9204|ACME-9204>",
  );
});

Deno.test("an unconfigured deployment posts the title and links nothing", async () => {
  let posted: FormData | undefined;

  using _fetch = stubSlack((_url, body) => {
    posted = body;
    return `{"ok": true, "ts": "1699.0001"}`;
  });

  await handler(createContext({
    inputs: { ...inputs, jira_base_url: "", jira_project_keys: "" },
    env,
  }));

  const blocks = JSON.parse(posted?.get("blocks") as string);
  assertEquals(blocks[0].text.text, "*ACME-9204 provider search*");
});

Deno.test("a failed post fails the step with an actionable message", async () => {
  using _fetch = stubSlack(() => `{"ok": false, "error": "not_in_channel"}`);

  const result = await handler(createContext({ inputs, env })) as {
    error: string;
  };

  assertStringIncludes(result.error, "not_in_channel");
  assertStringIncludes(result.error, "invite Showdown to the channel");
});
