import { DefineFunction, Schema } from "deno-slack-sdk/mod.ts";

/**
 * Points a channel at a Jira, once, for every session run there afterwards.
 *
 * This is the other half of the "set it up in the GUI" story. One workflow
 * built from this step serves every channel: give it the channel the trigger
 * was run from, and the same link can configure as many channels as a team
 * has, rather than needing a workflow apiece.
 *
 * Like `run_session`, every input carries a `title` and a `hint`, because
 * those strings are the whole configuration experience for a GUI user.
 */
export const SetChannelJiraFunction = DefineFunction({
  callback_id: "set_channel_jira",
  title: "Set Jira defaults for a channel",
  description: "Point a channel's ticket keys at a Jira, once and for all",
  source_file: "functions/set_channel_jira/mod.ts",
  input_parameters: {
    properties: {
      channel: {
        type: Schema.slack.types.channel_id,
        title: "Channel",
        description: "Channel these defaults apply to",
        hint: "Sessions here link ticket keys to the Jira below",
      },
      jira_base_url: {
        type: Schema.types.string,
        title: "Jira URL",
        description: "Where ticket keys should link to",
        hint:
          "e.g. https://your-site.atlassian.net. Must be https, and a pasted /browse URL is fine",
      },
      jira_project_keys: {
        type: Schema.types.string,
        title: "Jira project keys",
        description: "Which projects to link",
        hint: "e.g. PLAT, DATA — only these keys become links",
      },
      set_by: {
        type: Schema.slack.types.user_id,
        title: "Set by",
        description: "Who is making this change",
        hint: "Recorded so the team can see who pointed the channel here",
      },
    },
    required: ["channel", "jira_base_url", "jira_project_keys", "set_by"],
  },
  output_parameters: { properties: {}, required: [] },
});
