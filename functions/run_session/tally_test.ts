import { assertEquals } from "@std/assert";
import {
  formatAverage,
  formatGroup,
  formatVoterCount,
  orderVotes,
  tallyVotes,
  type Vote,
} from "./tally.ts";

const vote = (user_id: string, value: string): Vote => ({ user_id, value });

Deno.test("tallyVotes groups voters by the value they picked", () => {
  const { groups } = tallyVotes([
    vote("U1", "2"),
    vote("U2", "3"),
    vote("U3", "2"),
  ]);
  assertEquals(groups, [
    { value: "2", voters: ["U1", "U3"] },
    { value: "3", voters: ["U2"] },
  ]);
});

Deno.test("tallyVotes orders groups by card value, not by popularity", () => {
  const { groups } = tallyVotes([
    vote("U1", "13"),
    vote("U2", "2"),
    vote("U3", "2"),
    vote("U4", "5"),
  ]);
  assertEquals(groups.map((g) => g.value), ["2", "5", "13"]);
});

Deno.test("tallyVotes puts coffee last, after every number", () => {
  const { groups } = tallyVotes([
    vote("U1", "coffee"),
    vote("U2", "1"),
    vote("U3", "13"),
  ]);
  assertEquals(groups.map((g) => g.value), ["1", "13", "coffee"]);
});

Deno.test("tallyVotes averages the numeric votes", () => {
  // Four 2s and a 3: the spec's worked example.
  const { average } = tallyVotes([
    vote("U1", "2"),
    vote("U2", "2"),
    vote("U3", "2"),
    vote("U4", "2"),
    vote("U5", "3"),
  ]);
  assertEquals(average, 2.2);
});

Deno.test("tallyVotes excludes coffee from the average", () => {
  const { average } = tallyVotes([
    vote("U1", "2"),
    vote("U2", "4"),
    vote("U3", "coffee"),
  ]);
  assertEquals(average, 3);
});

Deno.test("tallyVotes reports no average when every vote is coffee", () => {
  const { groups, average } = tallyVotes([
    vote("U1", "coffee"),
    vote("U2", "coffee"),
  ]);
  assertEquals(groups, [{ value: "coffee", voters: ["U1", "U2"] }]);
  assertEquals(average, null);
});

Deno.test("tallyVotes handles a session nobody voted in", () => {
  assertEquals(tallyVotes([]), { groups: [], average: null });
});

Deno.test("orderVotes follows the facilitator's voter list", () => {
  const ordered = orderVotes(
    [vote("U3", "2"), vote("U1", "2"), vote("U2", "2")],
    ["U1", "U2", "U3"],
  );
  assertEquals(ordered.map((v) => v.user_id), ["U1", "U2", "U3"]);
});

Deno.test("orderVotes sorts anyone off the list to the end", () => {
  const ordered = orderVotes(
    [vote("U9", "2"), vote("U2", "2"), vote("U8", "2")],
    ["U1", "U2"],
  );
  assertEquals(ordered.map((v) => v.user_id), ["U2", "U8", "U9"]);
});

Deno.test("formatAverage shows one decimal and trims a trailing zero", () => {
  assertEquals(formatAverage(2.2), "2.2");
  assertEquals(formatAverage(2), "2");
  assertEquals(formatAverage(2.25), "2.3");
  assertEquals(formatAverage(2.04), "2");
  assertEquals(formatAverage(null), "n/a (coffee only)");
});

Deno.test("formatVoterCount keeps the singular readable", () => {
  assertEquals(formatVoterCount(1), "1 person");
  assertEquals(formatVoterCount(3), "3 people");
});

Deno.test("formatGroup matches the format the old app used", () => {
  assertEquals(
    formatGroup({ value: "2", voters: ["U1", "U2", "U3"] }),
    "3 people voted *2* (<@U1>, <@U2>, <@U3>)",
  );
  assertEquals(
    formatGroup({ value: "coffee", voters: ["U9"] }),
    "1 person voted *coffee* (<@U9>)",
  );
});
