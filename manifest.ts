import { Manifest } from "deno-slack-sdk/mod.ts";
import { ChannelConfigDatastore } from "./datastores/channel_config.ts";
import { SessionsDatastore } from "./datastores/sessions.ts";
import { VotesDatastore } from "./datastores/votes.ts";
import { RunSessionFunction } from "./functions/run_session/definition.ts";
import { SetChannelJiraFunction } from "./functions/set_channel_jira/definition.ts";
import { SetJiraWorkflow } from "./workflows/set_jira.ts";
import { ShowdownWorkflow } from "./workflows/showdown.ts";

/**
 * Runs entirely on Slack-managed infrastructure: no server, no install flow,
 * no stored token, and — per `outgoingDomains` — no outbound network calls.
 *
 * `botScopes` is deliberately three entries long. `chat:write` posts and
 * edits the session message; the datastore pair holds votes until reveal and
 * remembers which Jira each channel links to. There is no `channels:history`,
 * no `users:read`, and no file or profile access, so the app cannot read
 * anything in the channel it was not handed.
 */
export default Manifest({
  name: "Showdown",
  description: "Planning poker for the team: vote blind, reveal together",
  icon: "assets/showdown.png",
  datastores: [VotesDatastore, ChannelConfigDatastore, SessionsDatastore],
  functions: [RunSessionFunction, SetChannelJiraFunction],
  workflows: [ShowdownWorkflow, SetJiraWorkflow],
  outgoingDomains: [],
  botScopes: [
    "chat:write",
    "datastore:read",
    "datastore:write",
  ],
});
