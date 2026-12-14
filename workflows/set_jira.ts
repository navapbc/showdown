import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { SetChannelJiraFunction } from "../functions/set_channel_jira/definition.ts";

/**
 * Two steps: ask which Jira a channel points at, then record it against the
 * channel the link was clicked in.
 *
 * The channel and the person come from the trigger rather than the form, so
 * one bookmarked link configures every channel a team has — nobody is asked
 * to name the channel they are already standing in.
 */
export const SetJiraWorkflow = DefineWorkflow({
  callback_id: "set_jira",
  title: "Set a channel's Jira",
  description: "Point this channel's ticket keys at a Jira",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      channel: { type: Schema.slack.types.channel_id },
      set_by: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "channel", "set_by"],
  },
});

const form = SetJiraWorkflow.addStep(Schema.slack.functions.OpenForm, {
  title: "Set a channel's Jira",
  interactivity: SetJiraWorkflow.inputs.interactivity,
  submit_label: "Save",
  description: "Sessions in this channel will link ticket keys here.",
  fields: {
    required: ["jira_base_url", "jira_project_keys"],
    elements: [
      {
        name: "jira_base_url",
        title: "Jira URL",
        type: Schema.types.string,
        description:
          "e.g. https://your-site.atlassian.net. Must be https, and a pasted /browse URL is fine",
      },
      {
        name: "jira_project_keys",
        title: "Jira project keys",
        type: Schema.types.string,
        description: "e.g. PLAT, DATA — only these keys become links",
      },
    ],
  },
});

SetJiraWorkflow.addStep(SetChannelJiraFunction, {
  channel: SetJiraWorkflow.inputs.channel,
  set_by: SetJiraWorkflow.inputs.set_by,
  jira_base_url: form.outputs.fields.jira_base_url,
  jira_project_keys: form.outputs.fields.jira_project_keys,
});
