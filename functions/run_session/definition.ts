import { DefineFunction, Schema } from "deno-slack-sdk/mod.ts";

/**
 * Posts the voting message and then stays alive, handling every card, reveal
 * and cancel click, until the session ends.
 *
 * This is the piece people actually use. It shows up as a step in Workflow
 * Builder, so a team can drop it into a workflow and configure it in the UI
 * without touching this repo. Every input therefore carries a `title` (the
 * field label) and a `hint` (the help text under it) — those strings are the
 * whole configuration experience for most people.
 */
export const RunSessionFunction = DefineFunction({
  callback_id: "run_session",
  title: "Run a planning poker session",
  description: "Post the cards, collect blind votes, then reveal the spread",
  source_file: "functions/run_session/mod.ts",
  input_parameters: {
    properties: {
      interactivity: {
        type: Schema.slack.types.interactivity,
        title: "Interactivity",
        description: "Keeps the message's buttons interactive",
      },
      channel: {
        type: Schema.slack.types.channel_id,
        title: "Channel",
        description: "Channel the session is posted in",
        hint: "Showdown must be a member of this channel",
      },
      creator: {
        type: Schema.slack.types.user_id,
        title: "Facilitator",
        description: "The only person who can reveal or cancel the session",
        hint: "Usually the person who started the workflow",
      },
      title: {
        type: Schema.types.string,
        title: "Ticket or topic",
        description: "What is being pointed",
        hint: "Ticket keys are linked if Jira is configured below",
      },
      voters: {
        type: Schema.types.array,
        items: { type: Schema.slack.types.user_id },
        title: "Voters",
        description: "Who is invited to vote",
        hint: "Only these people can vote",
      },
      jira_base_url: {
        type: Schema.types.string,
        title: "Jira URL",
        description: "Where ticket keys should link to",
        hint:
          "Leave blank to use whatever this channel has been set to. e.g. https://your-site.atlassian.net. Set here to override it for this workflow only",
      },
      jira_project_keys: {
        type: Schema.types.string,
        title: "Jira project keys",
        description: "Which projects to link",
        hint:
          "Set alongside the Jira URL, or leave both blank to use the channel's. e.g. PLAT, DATA — only these keys become links",
      },
    },
    required: ["interactivity", "channel", "creator", "title", "voters"],
  },
  output_parameters: { properties: {}, required: [] },
});
