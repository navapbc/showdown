import type { Trigger } from "deno-slack-sdk/types.ts";
import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import { ShowdownWorkflow } from "../workflows/showdown.ts";

/**
 * A link trigger with the defaults wired up, for exercising a full session
 * from the CLI. Teams normally configure the "Run a planning poker session"
 * step in Workflow Builder instead — see the README.
 *
 * Jira linking here comes from the app's JIRA_BASE_URL and JIRA_PROJECT_KEYS
 * environment variables, there being no UI to set it on this path.
 */
const trigger: Trigger<typeof ShowdownWorkflow.definition> = {
  type: TriggerTypes.Shortcut,
  name: "Start a showdown",
  description: "Point a ticket with the team",
  workflow: `#/workflows/${ShowdownWorkflow.definition.callback_id}`,
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity },
    channel: { value: TriggerContextData.Shortcut.channel_id },
    creator: { value: TriggerContextData.Shortcut.user_id },
  },
};

export default trigger;
