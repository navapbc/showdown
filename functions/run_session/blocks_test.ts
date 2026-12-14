import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  cancelledBlocks,
  fallbackText,
  revealedBlocks,
  type Session,
  votingBlocks,
  votingStatusText,
} from "./blocks.ts";
import { tallyVotes } from "./tally.ts";
import { VOTE_VALUES } from "./constants.ts";
import { readArtwork } from "./artwork.ts";
import { parseJiraConfig } from "./jira.ts";

const session: Session = {
  title: "ACME-9204 provider search",
  creator: "U_LEAD",
  voterIds: ["U1", "U2", "U3"],
  jira: parseJiraConfig("https://jira.example.net", "ACME"),
};

Deno.test("votingStatusText says nobody has voted yet", () => {
  assertEquals(
    votingStatusText(session, []),
    "*Voted (0 of 3):* _nobody yet_\n*Waiting on:* <@U1>, <@U2>, <@U3>",
  );
});

Deno.test("votingStatusText names who has voted and who is outstanding", () => {
  assertEquals(
    votingStatusText(session, ["U2"]),
    "*Voted (1 of 3):* <@U2>\n*Waiting on:* <@U1>, <@U3>",
  );
});

Deno.test("votingStatusText drops the waiting line once everyone is in", () => {
  assertEquals(
    votingStatusText(session, ["U1", "U2", "U3"]),
    "*Voted (3 of 3):* <@U1>, <@U2>, <@U3>",
  );
});

Deno.test("votingStatusText lists voters in the facilitator's order", () => {
  assertEquals(
    votingStatusText(session, ["U3", "U1"]),
    "*Voted (2 of 3):* <@U1>, <@U3>\n*Waiting on:* <@U2>",
  );
});

Deno.test("votingStatusText ignores votes from people off the list", () => {
  assertEquals(
    votingStatusText(session, ["U2", "U_STRANGER"]),
    "*Voted (1 of 3):* <@U2>\n*Waiting on:* <@U1>, <@U3>",
  );
});

Deno.test("votingBlocks offers one card per value, each with its own action", () => {
  const cards = votingBlocks(session, []).find((b) => b.block_id === "cards");
  assertEquals(
    cards.elements.map((e: { action_id: string }) => e.action_id),
    [
      "vote_1",
      "vote_2",
      "vote_3",
      "vote_5",
      "vote_8",
      "vote_13",
      "vote_coffee",
    ],
  );
  assertEquals(
    cards.elements.map((e: { value: string }) => e.value),
    [...VOTE_VALUES],
  );
  assertEquals(cards.elements.at(-1).text.text, ":coffee:");
  // The coffee button reads as an emoji with no words, so every card carries a
  // spoken label.
  assertEquals(
    cards.elements.map((e: { accessibility_label: string }) =>
      e.accessibility_label
    ),
    VOTE_VALUES.map((value) => `Vote ${value}`),
  );
});

Deno.test("votingBlocks offers reveal and cancel", () => {
  const controls = votingBlocks(session, []).find((b) =>
    b.block_id === "controls"
  );
  assertEquals(
    controls.elements.map((e: { action_id: string }) => e.action_id),
    ["reveal", "cancel"],
  );
});

Deno.test("votingBlocks links the ticket key in the title", () => {
  assertStringIncludes(
    votingBlocks(session, [])[0].text.text,
    "<https://jira.example.net/browse/ACME-9204|ACME-9204>",
  );
});

Deno.test("votingBlocks posts a plain title when Jira is not configured", () => {
  const unconfigured: Session = { ...session, jira: null };
  assertEquals(
    votingBlocks(unconfigured, [])[0].text.text,
    "*ACME-9204 provider search*",
  );
});

Deno.test("votingBlocks links a different team's project just as well", () => {
  const other: Session = {
    ...session,
    title: "PLAT-7 rate limiting",
    jira: parseJiraConfig("https://navapbc.atlassian.net", "PLAT"),
  };
  assertStringIncludes(
    votingBlocks(other, [])[0].text.text,
    "<https://navapbc.atlassian.net/browse/PLAT-7|PLAT-7>",
  );
});

Deno.test("the voting message never carries a vote value", () => {
  // The blocks are built from user ids alone, so there is nothing in the
  // posted message a reader could work a hidden vote out of.
  const rendered = JSON.stringify(votingBlocks(session, ["U1", "U2", "U3"]));
  const cardLabels = JSON.stringify(
    votingBlocks(session, []).find((b) => b.block_id === "cards"),
  );
  for (const value of VOTE_VALUES) {
    const occurrences = rendered.split(`"${value}"`).length - 1;
    const onCards = cardLabels.split(`"${value}"`).length - 1;
    assertEquals(
      occurrences,
      onCards,
      `"${value}" appears outside the card buttons`,
    );
  }
});

const artwork = {
  "deal.gif": "FDEAL",
  "dealt.png": "FDEALT",
  "5.png": "FFIVE",
  "8.png": "FEIGHT",
  "coffee.png": "FMUG",
  "coffee-reveal.png": "FCOFFEE",
};
const illustrated = { ...session, artwork, voterIds: ["U1", "U2", "U3", "U4"] };

Deno.test("a mixed deck uses direct URLs for hosted art and file objects for uploaded cards", () => {
  const url = "https://assets.example.org/cards/5.png";
  const deck = readArtwork(
    JSON.stringify({
      "5.png": url,
      "8.png": "FEIGHT",
      "1.png": "https://",
      "2.png": 2,
    }),
  );
  assertEquals(deck, { "5.png": url, "8.png": "FEIGHT" });
  const round = { ...session, artwork: deck };
  const five = { user_id: "U1", value: "5" };
  const image = {
    type: "image",
    image_url: url,
    alt_text: "Planning poker card: 5",
  };
  assertEquals(
    revealedBlocks(round, tallyVotes([five]), "U_LEAD")[2].accessory,
    image,
  );
  const split = revealedBlocks(
    round,
    tallyVotes([five, { user_id: "U2", value: "8" }]),
    "U_LEAD",
  );
  assertEquals(split[2].accessory, image);
  assertEquals(split[3].accessory.slack_file, { id: "FEIGHT" });
});

Deno.test("the opening shows the animated deal and vote updates show the settled fan", () => {
  for (const [votes, id] of [[[], "FDEAL"], [["U1"], "FDEALT"]] as const) {
    const images = votingBlocks(illustrated, [...votes]).filter((b) =>
      b.type === "image"
    );
    assertEquals(images.map((b) => b.slack_file.id), [id]);
  }
});

Deno.test("a partial opening deck goes straight to a playable message", () => {
  for (
    const artwork of [{ "dealt.png": "FFAN" }, { "deal.gif": "FDEAL" }, {}]
  ) {
    const partial = { ...session, artwork };
    const blocks = votingBlocks(partial, []);
    assertEquals(blocks.some((block) => block.block_id === "cards"), true);
    assertEquals(
      blocks.find((block) => block.type === "image")?.slack_file.id,
      artwork["dealt.png"] ?? artwork["deal.gif"],
    );
  }
});

Deno.test("one coffee vote can use the regular card when the mug banner is missing", () => {
  const partial = { ...session, artwork: { "coffee.png": "FMUG" } };
  const blocks = revealedBlocks(
    partial,
    tallyVotes([{ user_id: "U1", value: "coffee" }]),
    "U_LEAD",
  );
  assertEquals(blocks[2].accessory.slack_file.id, "FMUG");
  assertEquals(blocks[2].text.text, "*Coffee only.*\n<@U1>");
});

Deno.test("a 5/8 split pairs each card with its voters and averages all four votes", () => {
  const tally = tallyVotes(
    ["5", "5", "5", "8"].map((value, i) => ({
      value,
      user_id: illustrated.voterIds[i],
    })),
  );
  const blocks = revealedBlocks(illustrated, tally, "U_LEAD");
  assertEquals(
    blocks.slice(2, 4).map((b) => [b.text.text, b.accessory.slack_file.id]),
    [
      ["*3 people voted 5*\n<@U1>, <@U2>, <@U3>", "FFIVE"],
      ["*1 person voted 8*\n<@U4>", "FEIGHT"],
    ],
  );
  assertEquals(blocks[4].text.text, "*Average: 5.8*");
  assertStringIncludes(blocks[1].elements[0].text, "revealed by <@U_LEAD>");
});

Deno.test("all coffee has its own illustration, count, and participation-aware headline", () => {
  const votes = illustrated.voterIds.map((user_id) => ({
    user_id,
    value: "coffee",
  }));
  const blocks = revealedBlocks(illustrated, tallyVotes(votes), "U_LEAD");
  assertEquals(blocks[2].accessory.slack_file.id, "FCOFFEE");
  assertEquals(
    blocks[2].text.text,
    "*Everyone picked coffee.*\n<@U1>, <@U2>, <@U3>, <@U4>",
  );
  assertEquals(
    blocks[3].elements[0].text,
    "4 coffee votes · No numeric estimate",
  );
  const early = revealedBlocks(
    illustrated,
    tallyVotes(votes.slice(0, 1)),
    "U_LEAD",
  );
  assertEquals(early[2].text.text, "*Coffee only.*\n<@U1>");
  assertEquals(
    early[3].elements[0].text,
    "1 coffee vote · No numeric estimate",
  );
});

Deno.test("mixed coffee gets a normal result row and stays out of the average", () => {
  const tally = tallyVotes([{ user_id: "U1", value: "5" }, {
    user_id: "U2",
    value: "coffee",
  }]);
  const blocks = revealedBlocks(illustrated, tally, "U_LEAD");
  assertEquals(blocks[3].accessory.slack_file.id, "FMUG");
  assertEquals(blocks[4].text.text, "*Average: 5*");
});

Deno.test("revealedBlocks says so when nobody voted, and shows no average", () => {
  const blocks = revealedBlocks(session, tallyVotes([]), "U_LEAD");
  assertEquals(blocks.length, 3);
  assertEquals(blocks[2].text.text, "_No votes were cast._");
});

Deno.test("cancelledBlocks records who cancelled and keeps nothing else", () => {
  const blocks = cancelledBlocks(session, "U_LEAD");
  assertEquals(blocks.length, 2);
  assertEquals(
    blocks[1].elements[0].text,
    "Cancelled by <@U_LEAD> · no votes were kept",
  );
});

Deno.test("fallbackText describes each state without leaking a vote", () => {
  assertEquals(
    fallbackText.voting(session),
    "Voting on ACME-9204 provider search",
  );
  assertEquals(
    fallbackText.revealed(session, tallyVotes([{ user_id: "U1", value: "5" }])),
    "Votes revealed for ACME-9204 provider search: 1 person voted *5* (<@U1>) — average 5",
  );
  assertEquals(
    fallbackText.cancelled(session),
    "Showdown cancelled for ACME-9204 provider search",
  );
});
