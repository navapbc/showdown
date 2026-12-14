import type { Trigger } from "deno-slack-sdk/types.ts";
import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import { SetJiraWorkflow } from "../workflows/set_jira.ts";

/**
 * The app's own link for pointing a channel at a Jira, so the workflow ships
 * with Showdown instead of being rebuilt by hand in every workspace.
 *
 * Channel and person come from the click, not from the form: the same
 * bookmark configures whichever channel it is used in, and records who did
 * it. `interactivity` is what lets the form open at all, and Slack only
 * issues one when a person started something — which is why this is a
 * shortcut trigger and could never be a scheduled one.
 */
const trigger: Trigger<typeof SetJiraWorkflow.definition> = {
  type: TriggerTypes.Shortcut,
  name: "Set a channel's Jira",
  description: "Point this channel's ticket keys at a Jira",
  workflow: `#/workflows/${SetJiraWorkflow.definition.callback_id}`,
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity },
    channel: { value: TriggerContextData.Shortcut.channel_id },
    set_by: { value: TriggerContextData.Shortcut.user_id },
  },
};

export default trigger;
