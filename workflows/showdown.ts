import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { RunSessionFunction } from "../functions/run_session/definition.ts";

/**
 * Two steps: ask the facilitator what is being pointed and who is voting,
 * then run the session in the channel the trigger was clicked from.
 */
export const ShowdownWorkflow = DefineWorkflow({
  callback_id: "showdown",
  title: "Showdown",
  description: "Point a ticket as a team: everyone votes blind, then reveal",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      channel: { type: Schema.slack.types.channel_id },
      creator: { type: Schema.slack.types.user_id },
      jira_base_url: { type: Schema.types.string },
      jira_project_keys: { type: Schema.types.string },
    },
    required: ["interactivity", "channel", "creator"],
  },
});

const form = ShowdownWorkflow.addStep(Schema.slack.functions.OpenForm, {
  title: "Start a showdown",
  interactivity: ShowdownWorkflow.inputs.interactivity,
  submit_label: "Deal",
  description: "What are we pointing, and who is voting?",
  fields: {
    required: ["title", "voters"],
    elements: [
      {
        name: "title",
        title: "Ticket or topic",
        type: Schema.types.string,
        description: "Ticket keys are linked to Jira when it is configured",
      },
      {
        name: "voters",
        title: "Voters",
        type: Schema.types.array,
        items: { type: Schema.slack.types.user_id },
        description: "Only these people can vote",
      },
    ],
  },
});

ShowdownWorkflow.addStep(RunSessionFunction, {
  interactivity: form.outputs.interactivity,
  channel: ShowdownWorkflow.inputs.channel,
  creator: ShowdownWorkflow.inputs.creator,
  title: form.outputs.fields.title,
  voters: form.outputs.fields.voters,
  jira_base_url: ShowdownWorkflow.inputs.jira_base_url,
  jira_project_keys: ShowdownWorkflow.inputs.jira_project_keys,
});
