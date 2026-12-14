import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

/** Seven days, in seconds. */
export const VOTE_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * One row per cast vote, and the only place a vote is written down.
 *
 * A row is keyed by `<session id>.<user id>`, so a voter changing their mind
 * overwrites their own row and can never race with anyone else's write.
 *
 * Everything else a session needs — title, channel, creator, voter list — is
 * already carried on the function execution, so it is read from
 * `body.function_data` rather than stored a second time here. Neither of the
 * app's other tables holds a vote: `showdown_sessions` is a claim ticket per
 * open session, and `showdown_channel_config` is a channel's Jira.
 *
 * Rows are deleted on reveal and on cancel. `expires_at` is the backstop for
 * sessions that are simply abandoned: Slack drops the row once it passes.
 */
export const VotesDatastore = DefineDatastore({
  name: "showdown_votes",
  primary_key: "id",
  time_to_live_attribute: "expires_at",
  attributes: {
    id: { type: Schema.types.string },
    session_id: { type: Schema.types.string },
    user_id: { type: Schema.types.string },
    value: { type: Schema.types.string },
    expires_at: { type: Schema.slack.types.timestamp },
  },
});

/** Primary key for one voter's vote in one session. */
export function voteId(sessionId: string, userId: string): string {
  return `${sessionId}.${userId}`;
}
