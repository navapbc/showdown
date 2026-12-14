import {
  CANCEL_ACTION_ID,
  COFFEE,
  isVoteValue,
  REVEAL_ACTION_ID,
  VOTE_VALUES,
  voteActionId,
} from "./constants.ts";
import { type Artwork, cardImage } from "./artwork.ts";
import { type JiraConfig, linkTicketKeys } from "./jira.ts";
import {
  formatAverage,
  formatGroup,
  formatMentions,
  formatVoterCount,
  type Tally,
} from "./tally.ts";

// Block Kit payloads are plain JSON; the SDK does not ship a type for them.
// deno-lint-ignore no-explicit-any
type Block = any;

export interface Session {
  title: string;
  /** User who started the session; the only one who may reveal or cancel. */
  creator: string;
  /** Users invited to vote, in the order the facilitator listed them. */
  voterIds: string[];
  /** Where to link ticket keys, or null to post the title as plain text. */
  jira: JiraConfig | null;
  artwork?: Artwork;
}

function titleBlock(session: Session): Block {
  return {
    type: "section",
    text: {
      type: "mrkdwn",
      text: `*${linkTicketKeys(session.title, session.jira)}*`,
    },
  };
}

function contextBlock(text: string): Block {
  return { type: "context", elements: [{ type: "mrkdwn", text }] };
}

/**
 * Who has voted and who is still out — names only, never values. This is the
 * one part of the message that changes on every click.
 */
export function votingStatusText(
  session: Session,
  votedUserIds: string[],
): string {
  const voted = session.voterIds.filter((id) => votedUserIds.includes(id));
  const waiting = session.voterIds.filter((id) => !votedUserIds.includes(id));

  const lines = [
    `*Voted (${voted.length} of ${session.voterIds.length}):* ${
      voted.length === 0 ? "_nobody yet_" : formatMentions(voted)
    }`,
  ];
  if (waiting.length > 0) {
    lines.push(`*Waiting on:* ${formatMentions(waiting)}`);
  }
  return lines.join("\n");
}

/** The live message: cards to vote with, plus the reveal and cancel controls. */
export function votingBlocks(
  session: Session,
  votedUserIds: string[],
): Block[] {
  const showAnimation = session.artwork?.["deal.gif"] &&
    (votedUserIds.length === 0 || !session.artwork["dealt.png"]);
  const deal = cardImage(
    session.artwork,
    showAnimation ? "deal.gif" : "dealt.png",
    "Three face-down Showdown cards",
  );
  return [
    titleBlock(session),
    contextBlock(
      `Started by <@${session.creator}> · votes stay hidden until reveal`,
    ),
    ...(deal ? [deal] : []),
    {
      type: "actions",
      block_id: "cards",
      elements: VOTE_VALUES.map((value) => ({
        type: "button",
        text: {
          type: "plain_text",
          text: value === COFFEE ? ":coffee:" : value,
          emoji: true,
        },
        accessibility_label: `Vote ${value}`,
        action_id: voteActionId(value),
        value,
      })),
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: votingStatusText(session, votedUserIds) },
    },
    {
      type: "actions",
      block_id: "controls",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Reveal" },
          action_id: REVEAL_ACTION_ID,
          style: "primary",
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Cancel" },
          action_id: CANCEL_ACTION_ID,
          style: "danger",
        },
      ],
    },
  ];
}

/** The final message: every vote, grouped by value, and the average. */
export function revealedBlocks(
  session: Session,
  tally: Tally,
  /** Who pressed Reveal, or null when the last vote landing did it. */
  revealedBy: string | null,
): Block[] {
  const blocks = [
    titleBlock(session),
    contextBlock(
      `Started by <@${session.creator}> · ${
        revealedBy
          ? `revealed by <@${revealedBy}>`
          : "revealed once everyone had voted"
      }`,
    ),
  ];

  if (tally.groups.length === 0) {
    blocks.push(
      {
        type: "section",
        text: { type: "mrkdwn", text: "_No votes were cast._" },
      },
    );
    return blocks;
  }

  const first = tally.groups[0];
  if (tally.groups.length === 1 && first.value === COFFEE) {
    const mug = cardImage(
      session.artwork,
      "coffee-reveal.png",
      "A steaming pixel-art coffee card",
    );
    const coffee = mug ??
      cardImage(session.artwork, "coffee.png", "Coffee card");
    const allVoted = session.voterIds.every((id) => first.voters.includes(id));
    const heading = allVoted ? "Everyone picked coffee." : "Coffee only.";
    const count = first.voters.length;
    blocks.push(
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${heading}*\n${formatMentions(first.voters)}`,
        },
        ...(coffee ? { accessory: coffee } : {}),
      },
      contextBlock(
        `${count} coffee ${
          count === 1 ? "vote" : "votes"
        } · No numeric estimate`,
      ),
    );
    return blocks;
  }

  for (const group of tally.groups) {
    const image = isVoteValue(group.value)
      ? cardImage(
        session.artwork,
        `${group.value}.png`,
        `Planning poker card: ${group.value}`,
      )
      : undefined;
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${
          formatVoterCount(group.voters.length)
        } voted ${group.value}*\n${formatMentions(group.voters)}`,
      },
      ...(image ? { accessory: image } : {}),
    });
  }
  blocks.push({
    type: "section",
    text: {
      type: "mrkdwn",
      text: `*Average: ${formatAverage(tally.average)}*`,
    },
  });
  return blocks;
}

/** The final message when the session is abandoned instead of revealed. */
export function cancelledBlocks(
  session: Session,
  cancelledBy: string,
): Block[] {
  return [
    titleBlock(session),
    contextBlock(`Cancelled by <@${cancelledBy}> · no votes were kept`),
  ];
}

/** Notification and screen-reader text for each state of the message. */
export const fallbackText = {
  voting: (session: Session) => `Voting on ${session.title}`,
  revealed: (session: Session, tally: Tally) =>
    tally.groups.length === 0
      ? `No votes were cast for ${session.title}`
      : `Votes revealed for ${session.title}: ${
        tally.groups.map(formatGroup).join("; ")
      } — average ${formatAverage(tally.average)}`,
  cancelled: (session: Session) => `Showdown cancelled for ${session.title}`,
};
