import { SlackFunction } from "deno-slack-sdk/mod.ts";
import type { SlackAPIClient } from "deno-slack-api/types.ts";
import {
  VOTE_TTL_SECONDS,
  voteId,
  VotesDatastore,
} from "../../datastores/votes.ts";
import { SessionsDatastore } from "../../datastores/sessions.ts";
import { RunSessionFunction } from "./definition.ts";
import {
  CANCEL_ACTION_ID,
  isVoteValue,
  REVEAL_ACTION_ID,
  VOTE_ACTION_IDS,
} from "./constants.ts";
import {
  cancelledBlocks,
  fallbackText,
  revealedBlocks,
  type Session,
  votingBlocks,
} from "./blocks.ts";
import { readArtwork } from "./artwork.ts";
import { resolveJiraConfig } from "./jira.ts";
import { readChannelConfig } from "./channel_config.ts";
import type { ChannelJira } from "../../datastores/channel_config.ts";
import { orderVotes, tallyVotes, type Vote } from "./tally.ts";

type DatastoreSchema = typeof VotesDatastore.definition;
type SessionSchema = typeof SessionsDatastore.definition;

/**
 * Nothing in this file logs a vote value. Function logs are readable by
 * anyone who can run `slack activity` on the app, so a stray log line would
 * defeat the blind vote. Session and user ids only.
 */

/**
 * The session's identity and shape, all of it carried on the execution.
 *
 * Jira linking is resolved here rather than at module load, so the same
 * deployment can serve channels pointed at different projects. Three layers,
 * most specific first: what this workflow's step says, what the channel has
 * been set to, and what the deployment falls back on.
 */
function sessionFrom(
  // deno-lint-ignore no-explicit-any
  inputs: any,
  env: Record<string, string> = {},
  channel: ChannelJira | null = null,
): Session {
  return {
    title: inputs.title,
    artwork: readArtwork(env.SHOWDOWN_CARD_FILES),
    creator: inputs.creator,
    voterIds: inputs.voters ?? [],
    jira: resolveJiraConfig([
      [inputs.jira_base_url, inputs.jira_project_keys],
      [channel?.jira_base_url, channel?.jira_project_keys],
      [env.JIRA_BASE_URL, env.JIRA_PROJECT_KEYS],
    ]),
  };
}

/**
 * The session as it stands now, channel default included.
 *
 * Every handler rebuilds the whole message from scratch, so every handler
 * has to read the channel row too: the execution carries the title but not
 * where its ticket keys point. Resolving without it is what used to strip
 * the Jira links off the message the moment anyone touched a card.
 */
async function sessionFor(
  client: SlackAPIClient,
  // deno-lint-ignore no-explicit-any
  inputs: any,
  env: Record<string, string>,
  channelId: string,
): Promise<Session> {
  return sessionFrom(inputs, env, await readChannelConfig(client, channelId));
}

/** A removed or inaccessible deck image must not strand a round. */
async function sendSession<T extends { ok: boolean; error?: string }>(
  session: Session,
  send: (view: Session) => Promise<T>,
): Promise<T> {
  const result = await send(session);
  const rejectedImage = result.error === "invalid_blocks" ||
    result.error === "invalid_blocks_format" ||
    result.error === "file_not_found";
  if (
    !result.ok && rejectedImage && Object.keys(session.artwork ?? {}).length
  ) {
    console.log("Slack rejected the illustrated message. Retrying with text.");
    return await send({ ...session, artwork: undefined });
  }
  return result;
}

/** Every vote cast in one session, following the cursor to the last page. */
async function readVotes(
  client: SlackAPIClient,
  sessionId: string,
): Promise<Vote[]> {
  const votes: Vote[] = [];
  let cursor: string | undefined;

  do {
    const response = await client.apps.datastore.query<DatastoreSchema>({
      datastore: VotesDatastore.name,
      expression: "#session_id = :session_id",
      expression_attributes: { "#session_id": "session_id" },
      expression_values: { ":session_id": sessionId },
      cursor,
    });
    if (!response.ok) {
      throw new Error(`Could not read votes: ${response.error}`);
    }
    for (const item of response.items) {
      votes.push({ user_id: item.user_id, value: item.value });
    }
    cursor = response.next_cursor || undefined;
  } while (cursor);

  return votes;
}

/** Drop every vote for a session. Called on reveal and on cancel. */
async function forgetVotes(
  client: SlackAPIClient,
  sessionId: string,
  userIds: string[],
): Promise<void> {
  if (userIds.length === 0) return;
  const response = await client.apps.datastore.bulkDelete<DatastoreSchema>({
    datastore: VotesDatastore.name,
    ids: userIds.map((userId) => voteId(sessionId, userId)),
  });
  if (!response.ok) {
    console.log(`Could not delete votes for ${sessionId}:`, response.error);
  }
}

/** Open the session's claim ticket. Whoever takes it later closes it. */
async function openSession(
  client: SlackAPIClient,
  sessionId: string,
): Promise<void> {
  const saved = await client.apps.datastore.put<SessionSchema>({
    datastore: SessionsDatastore.name,
    item: {
      session_id: sessionId,
      expires_at: Math.floor(Date.now() / 1000) + VOTE_TTL_SECONDS,
    },
  });
  if (!saved.ok) {
    console.log(`Could not open ${sessionId}:`, saved.error);
  }
}

/**
 * Take the claim ticket, or report that somebody else already has.
 *
 * Sessions opened before this datastore existed have no row, so a missing
 * row would strand them unclosable. They are already over by now, and a
 * failed read is not proof of anything either, so only a clean read showing
 * nothing is treated as "someone else won".
 */
async function claimSession(
  client: SlackAPIClient,
  sessionId: string,
): Promise<boolean> {
  const row = await client.apps.datastore.get<SessionSchema>({
    datastore: SessionsDatastore.name,
    id: sessionId,
  });
  if (row.ok && !row.item?.session_id) return false;
  const gone = await client.apps.datastore.delete<SessionSchema>({
    datastore: SessionsDatastore.name,
    id: sessionId,
  });
  if (!gone.ok) console.log(`Could not close ${sessionId}:`, gone.error);
  return true;
}

/**
 * Turn the live message into the result and complete the step.
 *
 * Shared by the Reveal button and the last vote landing, so the two cannot
 * drift into showing the room different things. `revealedBy` is null when
 * nobody pressed anything and the round simply finished.
 */
async function revealSession(
  client: SlackAPIClient,
  session: Session,
  sessionId: string,
  channel: string,
  messageTs: string,
  revealedBy: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const votes = orderVotes(
    await readVotes(client, sessionId),
    session.voterIds,
  );
  const tally = tallyVotes(votes);

  const update = await sendSession(session, (view) =>
    client.chat.update({
      channel,
      ts: messageTs,
      blocks: revealedBlocks(view, tally, revealedBy),
      text: fallbackText.revealed(session, tally),
    }));
  if (!update.ok) return { ok: false, error: update.error };

  // The results now live in the message; the rows have no reason to exist.
  await forgetVotes(client, sessionId, votes.map((vote) => vote.user_id));

  await client.functions.completeSuccess({
    function_execution_id: sessionId,
    outputs: {},
  });
  return { ok: true };
}

/** A quiet "only you can see this" nudge, used for the two refusals. */
async function nudge(
  client: SlackAPIClient,
  channel: string,
  user: string,
  text: string,
): Promise<void> {
  const response = await client.chat.postEphemeral({ channel, user, text });
  if (!response.ok) {
    console.log("Could not post ephemeral message:", response.error);
  }
}

export default SlackFunction(
  RunSessionFunction,
  async ({ inputs, client, env, event }) => {
    const sessionId = event.function_execution_id;
    const session = await sessionFor(client, inputs, env, inputs.channel);

    const post = await sendSession(session, (view) =>
      client.chat.postMessage({
        channel: inputs.channel,
        blocks: votingBlocks(view, []),
        text: fallbackText.voting(view),
      }));

    if (!post.ok) {
      return {
        error:
          `Could not post the session message to <#${inputs.channel}>: ${post.error}. ` +
          `If this is "not_in_channel", invite Showdown to the channel first.`,
      };
    }

    await openSession(client, sessionId);

    // Stay incomplete so the cards, Reveal and Cancel keep working. Every
    // path out of the handlers below completes the function.
    return { completed: false };
  },
)
  .addBlockActionsHandler(
    VOTE_ACTION_IDS,
    async ({ action, body, client, env }) => {
      const sessionId = body.function_data.execution_id;
      const voter = body.user.id;
      const channel = body.container.channel_id;
      const session = await sessionFor(
        client,
        body.function_data.inputs,
        env,
        channel,
      );

      if (!session.voterIds.includes(voter)) {
        await nudge(
          client,
          channel,
          voter,
          "You are not on the voter list for this session. " +
            "Ask whoever started it to run a new one that includes you.",
        );
        return;
      }

      if (!isVoteValue(action.value)) {
        console.log(`Ignoring unknown card from ${voter} in ${sessionId}`);
        return;
      }

      const saved = await client.apps.datastore.put<DatastoreSchema>({
        datastore: VotesDatastore.name,
        item: {
          id: voteId(sessionId, voter),
          session_id: sessionId,
          user_id: voter,
          value: action.value,
          expires_at: Math.floor(Date.now() / 1000) + VOTE_TTL_SECONDS,
        },
      });

      if (!saved.ok) {
        console.log(`Could not save a vote in ${sessionId}:`, saved.error);
        await nudge(
          client,
          channel,
          voter,
          "Slack would not record that vote. Try the card again.",
        );
        return;
      }

      const votes = await readVotes(client, sessionId);
      const voted = new Set(votes.map((vote) => vote.user_id));
      const everyoneVoted = session.voterIds.length > 0 &&
        session.voterIds.every((id) => voted.has(id));

      // Nothing left to wait for, so do not make the room wait. Two people
      // can cast the last vote at once and both land here, which is what the
      // claim is for: the loser must not touch the message at all, neither to
      // reveal it a second time nor to repaint the cards over the result.
      if (everyoneVoted) {
        if (!await claimSession(client, sessionId)) return;
        const revealed = await revealSession(
          client,
          session,
          sessionId,
          channel,
          body.container.message_ts,
          null,
        );
        if (!revealed.ok) {
          console.log(`Could not close ${sessionId}:`, revealed.error);
        }
        return;
      }

      const update = await sendSession(session, (view) =>
        client.chat.update({
          channel,
          ts: body.container.message_ts,
          blocks: votingBlocks(view, votes.map((vote) => vote.user_id)),
          text: fallbackText.voting(session),
        }));
      if (!update.ok) {
        console.log(`Could not refresh ${sessionId}:`, update.error);
      }
    },
  )
  .addBlockActionsHandler(
    REVEAL_ACTION_ID,
    async ({ body, client, env }) => {
      const sessionId = body.function_data.execution_id;
      const channel = body.container.channel_id;
      const session = await sessionFor(
        client,
        body.function_data.inputs,
        env,
        channel,
      );

      if (body.user.id !== session.creator) {
        await nudge(
          client,
          channel,
          body.user.id,
          `Only <@${session.creator}> can reveal this session.`,
        );
        return;
      }

      // The last vote may have closed this a moment ago.
      if (!await claimSession(client, sessionId)) return;

      const revealed = await revealSession(
        client,
        session,
        sessionId,
        channel,
        body.container.message_ts,
        body.user.id,
      );
      if (!revealed.ok) {
        console.log(`Could not reveal ${sessionId}:`, revealed.error);
        await nudge(
          client,
          channel,
          body.user.id,
          "Slack could not show the results. Your votes are saved. Try Reveal again.",
        );
      }
    },
  )
  .addBlockActionsHandler(
    CANCEL_ACTION_ID,
    async ({ body, client, env }) => {
      const sessionId = body.function_data.execution_id;
      const channel = body.container.channel_id;
      const session = await sessionFor(
        client,
        body.function_data.inputs,
        env,
        channel,
      );

      if (body.user.id !== session.creator) {
        await nudge(
          client,
          channel,
          body.user.id,
          `Only <@${session.creator}> can cancel this session.`,
        );
        return;
      }

      // Same ticket: a round that just revealed itself is not cancellable.
      if (!await claimSession(client, sessionId)) return;

      const votes = await readVotes(client, sessionId);

      const update = await client.chat.update({
        channel,
        ts: body.container.message_ts,
        blocks: cancelledBlocks(session, body.user.id),
        text: fallbackText.cancelled(session),
      });
      if (!update.ok) {
        console.log(`Could not cancel ${sessionId}:`, update.error);
      }

      await forgetVotes(client, sessionId, votes.map((vote) => vote.user_id));

      await client.functions.completeSuccess({
        function_execution_id: sessionId,
        outputs: {},
      });
    },
  );
