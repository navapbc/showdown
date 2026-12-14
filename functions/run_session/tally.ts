import { COFFEE, VOTE_VALUES } from "./constants.ts";

export interface Vote {
  user_id: string;
  value: string;
}

export interface VoteGroup {
  value: string;
  voters: string[];
}

export interface Tally {
  /** Groups in card order, lowest first, coffee last. Empty values omitted. */
  groups: VoteGroup[];
  /** Mean of the numeric votes, or null when nobody cast one. */
  average: number | null;
}

/**
 * Sort votes into the order the facilitator listed the voters, so the names
 * inside a group read the same way every time the message is rendered.
 * Anyone not on the list sorts to the end, by user id.
 */
export function orderVotes(votes: Vote[], voterIds: string[]): Vote[] {
  const rank = (userId: string) => {
    const index = voterIds.indexOf(userId);
    return index === -1 ? voterIds.length : index;
  };
  return [...votes].sort((a, b) =>
    rank(a.user_id) - rank(b.user_id) || a.user_id.localeCompare(b.user_id)
  );
}

/** Group votes by value and average the numeric ones. Coffee never counts. */
export function tallyVotes(votes: Vote[]): Tally {
  const byValue = new Map<string, string[]>();
  for (const vote of votes) {
    const voters = byValue.get(vote.value) ?? [];
    voters.push(vote.user_id);
    byValue.set(vote.value, voters);
  }

  const order = (value: string) => {
    const index = (VOTE_VALUES as readonly string[]).indexOf(value);
    return index === -1 ? VOTE_VALUES.length : index;
  };

  const groups = [...byValue.entries()]
    .map(([value, voters]) => ({ value, voters }))
    .sort((a, b) => order(a.value) - order(b.value));

  const numeric = votes
    .filter((vote) => vote.value !== COFFEE)
    .map((vote) => Number(vote.value))
    .filter((n) => Number.isFinite(n));

  const average = numeric.length === 0
    ? null
    : numeric.reduce((sum, n) => sum + n, 0) / numeric.length;

  return { groups, average };
}

/**
 * One decimal place, with a trailing `.0` trimmed so a unanimous round of
 * threes reads "3" rather than "3.0".
 */
export function formatAverage(average: number | null): string {
  if (average === null) return "n/a (coffee only)";
  return (Math.round(average * 10) / 10).toString();
}

/** "1 person" / "3 people". */
export function formatVoterCount(count: number): string {
  return count === 1 ? "1 person" : `${count} people`;
}

/** `<@U1>, <@U2>` */
export function formatMentions(userIds: string[]): string {
  return userIds.map((id) => `<@${id}>`).join(", ");
}

/** e.g. `3 people voted *2* (<@a>, <@b>, <@c>)` */
export function formatGroup(group: VoteGroup): string {
  return `${formatVoterCount(group.voters.length)} voted *${group.value}* (${
    formatMentions(group.voters)
  })`;
}
