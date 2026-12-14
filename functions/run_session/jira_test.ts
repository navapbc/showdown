import { assertEquals } from "@std/assert";
import {
  escapeMrkdwn,
  type JiraConfig,
  linkTicketKeys,
  parseJiraConfig,
  resolveJiraConfig,
} from "./jira.ts";

const onprem = parseJiraConfig(
  "https://jira.example.net",
  "ACME",
) as JiraConfig;
const cloud = parseJiraConfig(
  "https://navapbc.atlassian.net",
  "PLAT, DATA",
) as JiraConfig;

Deno.test("parseJiraConfig reads a host and a single key", () => {
  assertEquals(onprem, {
    baseUrl: "https://jira.example.net",
    projectKeys: ["ACME"],
  });
});

Deno.test("parseJiraConfig accepts keys separated by commas, spaces or both", () => {
  const expected = ["PLAT", "DATA"];
  for (
    const input of ["PLAT,DATA", "PLAT DATA", "PLAT, DATA", " PLAT ,  DATA "]
  ) {
    assertEquals(
      parseJiraConfig("https://x.atlassian.net", input)?.projectKeys,
      expected,
    );
  }
});

Deno.test("parseJiraConfig uppercases keys and drops duplicates", () => {
  assertEquals(
    parseJiraConfig("https://x.atlassian.net", "plat, PLAT, data")?.projectKeys,
    ["PLAT", "DATA"],
  );
});

Deno.test("parseJiraConfig orders longer keys first so they match first", () => {
  assertEquals(
    parseJiraConfig("https://x.atlassian.net", "CC, ACME")?.projectKeys,
    ["ACME", "CC"],
  );
});

Deno.test("parseJiraConfig tolerates a pasted browse URL and trailing slashes", () => {
  for (
    const url of [
      "https://jira.example.net/",
      "https://jira.example.net///",
      "https://jira.example.net/browse",
      "https://jira.example.net/browse/",
    ]
  ) {
    assertEquals(
      parseJiraConfig(url, "ACME")?.baseUrl,
      "https://jira.example.net",
    );
  }
});

Deno.test("parseJiraConfig keeps a path prefix some Server installs sit behind", () => {
  assertEquals(
    parseJiraConfig("https://example.org/jira/", "PLAT")?.baseUrl,
    "https://example.org/jira",
  );
  assertEquals(
    linkTicketKeys(
      "PLAT-3",
      parseJiraConfig("https://example.org/jira", "PLAT"),
    ),
    "<https://example.org/jira/browse/PLAT-3|PLAT-3>",
  );
});

Deno.test("parseJiraConfig disables linking when either value is missing", () => {
  assertEquals(parseJiraConfig(undefined, "ACME"), null);
  assertEquals(parseJiraConfig("https://jira.example.net", undefined), null);
  assertEquals(parseJiraConfig("", ""), null);
  assertEquals(parseJiraConfig("   ", "ACME"), null);
  assertEquals(parseJiraConfig("https://jira.example.net", "   "), null);
});

Deno.test("parseJiraConfig refuses a non-https host", () => {
  assertEquals(parseJiraConfig("http://jira.example.net", "ACME"), null);
  assertEquals(parseJiraConfig("jira.example.net", "ACME"), null);
  assertEquals(parseJiraConfig("https://", "ACME"), null);
});

Deno.test("parseJiraConfig rejects keys that are not Jira-shaped", () => {
  assertEquals(parseJiraConfig("https://x.atlassian.net", "A"), null);
  assertEquals(parseJiraConfig("https://x.atlassian.net", "1ABC"), null);
  assertEquals(parseJiraConfig("https://x.atlassian.net", "A-B"), null);
  // The good keys survive alongside the bad ones.
  assertEquals(
    parseJiraConfig("https://x.atlassian.net", "A, PLAT, 1ABC")?.projectKeys,
    ["PLAT"],
  );
});

Deno.test("linkTicketKeys links a configured key", () => {
  assertEquals(
    linkTicketKeys("ACME-12345", onprem),
    "<https://jira.example.net/browse/ACME-12345|ACME-12345>",
  );
});

Deno.test("linkTicketKeys works against any Jira, not just one", () => {
  assertEquals(
    linkTicketKeys("PLAT-7 rate limiting", cloud),
    "<https://navapbc.atlassian.net/browse/PLAT-7|PLAT-7> rate limiting",
  );
  assertEquals(
    linkTicketKeys("DATA-19 backfill", cloud),
    "<https://navapbc.atlassian.net/browse/DATA-19|DATA-19> backfill",
  );
});

Deno.test("linkTicketKeys links every configured key in the title", () => {
  assertEquals(
    linkTicketKeys("PLAT-1 blocks DATA-22", cloud),
    "<https://navapbc.atlassian.net/browse/PLAT-1|PLAT-1> blocks " +
      "<https://navapbc.atlassian.net/browse/DATA-22|DATA-22>",
  );
});

Deno.test("linkTicketKeys leaves keys from other projects alone", () => {
  assertEquals(linkTicketKeys("ACME-1", cloud), "ACME-1");
  assertEquals(linkTicketKeys("PLAT-1", onprem), "PLAT-1");
});

Deno.test("linkTicketKeys does not invent links out of lookalikes", () => {
  // The reason keys are configured rather than pattern-matched.
  for (const title of ["COVID-19 dashboard", "ICD-10 codes", "UTF-8 bug"]) {
    assertEquals(linkTicketKeys(title, cloud), title);
  }
});

Deno.test("linkTicketKeys ignores keys inside a longer token", () => {
  assertEquals(linkTicketKeys("XACME-1", onprem), "XACME-1");
  assertEquals(linkTicketKeys("ACME-12abc", onprem), "ACME-12abc");
  assertEquals(linkTicketKeys("ACME-", onprem), "ACME-");
});

Deno.test("linkTicketKeys links lowercase keys but keeps the typed casing", () => {
  assertEquals(
    linkTicketKeys("acme-77", onprem),
    "<https://jira.example.net/browse/ACME-77|acme-77>",
  );
});

Deno.test("linkTicketKeys posts the title as plain text when unconfigured", () => {
  assertEquals(
    linkTicketKeys("ACME-1 provider search", null),
    "ACME-1 provider search",
  );
});

Deno.test("escapeMrkdwn neutralises Slack's markup characters", () => {
  assertEquals(escapeMrkdwn("a & b <c> d"), "a &amp; b &lt;c&gt; d");
});

Deno.test("linkTicketKeys escapes the title before adding its own link", () => {
  assertEquals(
    linkTicketKeys("<script> ACME-5", onprem),
    "&lt;script&gt; <https://jira.example.net/browse/ACME-5|ACME-5>",
  );
  assertEquals(linkTicketKeys("<script>", null), "&lt;script&gt;");
});

Deno.test("resolveJiraConfig takes the first layer that names a URL", () => {
  assertEquals(
    resolveJiraConfig([
      ["https://jira.example.net", "ACME"],
      ["https://navapbc.atlassian.net", "PLAT"],
    ]),
    { baseUrl: "https://jira.example.net", projectKeys: ["ACME"] },
  );
});

Deno.test("resolveJiraConfig skips layers that name no URL", () => {
  assertEquals(
    resolveJiraConfig([
      [undefined, "IGNORED"],
      ["", "IGNORED"],
      ["   ", "IGNORED"],
      ["https://navapbc.atlassian.net", "PLAT"],
    ]),
    { baseUrl: "https://navapbc.atlassian.net", projectKeys: ["PLAT"] },
  );
});

Deno.test("resolveJiraConfig never mixes a URL with another layer's keys", () => {
  // The winning layer named a URL but no keys, so the answer is "do not
  // link" — not "borrow the keys below and point them somewhere new".
  assertEquals(
    resolveJiraConfig([
      ["https://jira.example.net", ""],
      ["https://navapbc.atlassian.net", "PLAT"],
    ]),
    null,
  );
});

Deno.test("resolveJiraConfig returns null when no layer is configured", () => {
  assertEquals(resolveJiraConfig([]), null);
  assertEquals(resolveJiraConfig([[undefined, undefined], ["", ""]]), null);
});

Deno.test("a pasted ticket URL links as though the key had been typed", () => {
  assertEquals(
    linkTicketKeys("https://jira.example.net/browse/ACME-9204", onprem),
    "<https://jira.example.net/browse/ACME-9204|ACME-9204>",
  );
  assertEquals(
    linkTicketKeys("https://jira.example.net/browse/acme-9204 search", onprem),
    "<https://jira.example.net/browse/ACME-9204|acme-9204> search",
  );
});

Deno.test("a link to anything else is left as the author wrote it", () => {
  // Another host's /browse path is somebody's actual link, not a ticket key
  // this app should rewrite.
  assertEquals(
    linkTicketKeys("https://example.com/browse/ACME-9204", onprem),
    "<https://example.com/browse/ACME-9204>",
  );
});

Deno.test("a bare URL is wrapped so Slack cannot auto-link past it", () => {
  // The bug this guards: titleBlock wraps the title in asterisks, and
  // Slack's auto-linker swallowed the closing one into the URL, leaving the
  // opening asterisk stranded as a literal character.
  assertEquals(
    linkTicketKeys("https://jira.example.net/browse/ACME-9204", null),
    "<https://jira.example.net/browse/ACME-9204>",
  );
  assertEquals(
    linkTicketKeys("see https://example.com/spec", onprem),
    "see <https://example.com/spec>",
  );
});

Deno.test("a linked key is not re-matched as a bare URL", () => {
  // The link written for a key contains a URL. A second pass would find it.
  assertEquals(
    linkTicketKeys("ACME-9204", onprem),
    "<https://jira.example.net/browse/ACME-9204|ACME-9204>",
  );
});
