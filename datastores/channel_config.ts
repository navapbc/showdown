import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

/**
 * One row per channel, holding the Jira a channel links to by default.
 *
 * This outlives any single session, so unlike `showdown_votes` it carries no
 * TTL. A row is overwritten whenever someone sets the channel again; there is
 * never more than one per channel.
 *
 * `set_by` and `set_at` are here for the only question anyone asks when links
 * go somewhere unexpected: who pointed this channel there, and when.
 */
export const ChannelConfigDatastore = DefineDatastore({
  name: "showdown_channel_config",
  primary_key: "channel_id",
  attributes: {
    channel_id: { type: Schema.types.string },
    jira_base_url: { type: Schema.types.string },
    jira_project_keys: { type: Schema.types.string },
    set_by: { type: Schema.slack.types.user_id },
    set_at: { type: Schema.slack.types.timestamp },
  },
});

/** What a channel's row says about Jira, once the bookkeeping is dropped. */
export interface ChannelJira {
  jira_base_url?: string;
  jira_project_keys?: string;
}
