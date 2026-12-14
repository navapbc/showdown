import { stub } from "@std/testing/mock";
import { assertEquals, assertStringIncludes } from "@std/assert";
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import handler from "./mod.ts";

const { createContext } = SlackFunctionTester("set_channel_jira");

const inputs = {
  channel: "C_POINTBREAK",
  jira_base_url: "https://jira.example.net",
  jira_project_keys: "ACME",
  set_by: "U_LEAD",
};

/** Stub `fetch` so the handler writes to a fake datastore. */
function stubSlack(respond: (url: string, body: FormData) => string) {
  return stub(
    globalThis,
    "fetch",
    async (url: string | URL | Request, options?: RequestInit) => {
      const request = url instanceof Request ? url : new Request(url, options);
      const body = await request.formData();
      return new Response(respond(request.url, body), { status: 200 });
    },
  );
}

Deno.test("setting a channel stores the row", async () => {
  let put: FormData | undefined;

  using _fetch = stubSlack((url, body) => {
    assertEquals(url, "https://slack.com/api/apps.datastore.put");
    put = body;
    return `{"ok": true}`;
  });

  const result = await handler(createContext({ inputs }));
  assertEquals(result, { outputs: {} });

  const item = JSON.parse(put?.get("item") as string);
  assertEquals(item.channel_id, "C_POINTBREAK");
  assertEquals(item.jira_base_url, "https://jira.example.net");
  assertEquals(item.jira_project_keys, "ACME");
  assertEquals(item.set_by, "U_LEAD");
});

Deno.test("what is stored is the cleaned-up form, not what was typed", async () => {
  let put: FormData | undefined;

  using _fetch = stubSlack((_url, body) => {
    put = body;
    return `{"ok": true}`;
  });

  await handler(createContext({
    inputs: {
      ...inputs,
      jira_base_url: "https://jira.example.net/browse/",
      jira_project_keys: "acme plat,ACME",
    },
  }));

  const item = JSON.parse(put?.get("item") as string);
  assertEquals(item.jira_base_url, "https://jira.example.net");
  // Deduplicated, uppercased, and longest first, as parseJiraConfig orders it.
  assertEquals(item.jira_project_keys, "ACME, PLAT");
});

Deno.test("a Jira the app could not link to is refused, not stored", async () => {
  using _fetch = stubSlack((url) => {
    throw new Error(`nothing should have been called, got ${url}`);
  });

  const result = await handler(createContext({
    inputs: { ...inputs, jira_base_url: "http://jira.example.net" },
  }));

  assertStringIncludes((result as { error: string }).error, "must be https");
});

Deno.test("a URL with no usable project key is refused", async () => {
  using _fetch = stubSlack((url) => {
    throw new Error(`nothing should have been called, got ${url}`);
  });

  const result = await handler(createContext({
    inputs: { ...inputs, jira_project_keys: "x, 9, !" },
  }));

  assertStringIncludes((result as { error: string }).error, "project key");
});

Deno.test("a datastore failure is reported rather than swallowed", async () => {
  using _fetch = stubSlack(() => `{"ok": false, "error": "datastore_error"}`);

  const result = await handler(createContext({ inputs }));

  assertStringIncludes(
    (result as { error: string }).error,
    "datastore_error",
  );
});
