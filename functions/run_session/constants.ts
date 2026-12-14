/** The value recorded for a "needs a break / can't size this" vote. */
export const COFFEE = "coffee";

/** Card values, in the order they are shown and tallied. */
export const VOTE_VALUES = ["1", "2", "3", "5", "8", "13", COFFEE] as const;

export type VoteValue = typeof VOTE_VALUES[number];

/** `action_id` for the card buttons, one per value. */
export const voteActionId = (value: string) => `vote_${value}`;

export const VOTE_ACTION_IDS = VOTE_VALUES.map(voteActionId);

export const REVEAL_ACTION_ID = "reveal";
export const CANCEL_ACTION_ID = "cancel";

export function isVoteValue(value: string): value is VoteValue {
  return (VOTE_VALUES as readonly string[]).includes(value);
}
