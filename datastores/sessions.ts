import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

/**
 * One row per session still open, and nothing else.
 *
 * The row is a claim ticket. Reveal, cancel, and the last vote landing all
 * want to close the same session, and the last two can happen at once — two
 * people clicking their cards together both see a full set. Whoever deletes
 * this row wins and closes the session; whoever finds it gone has lost and
 * leaves the message alone. Without it the loser re-reads a session whose
 * votes are already deleted and paints "no votes were cast" over the result.
 *
 * `expires_at` is the same backstop the votes table has: an abandoned
 * session must not leave a row behind for ever.
 */
export const SessionsDatastore = DefineDatastore({
  name: "showdown_sessions",
  primary_key: "session_id",
  time_to_live_attribute: "expires_at",
  attributes: {
    session_id: { type: Schema.types.string },
    expires_at: { type: Schema.slack.types.timestamp },
  },
});
