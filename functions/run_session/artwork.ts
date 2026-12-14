import type { VoteValue } from "./constants.ts";

type CardFile =
  | `${VoteValue}.png`
  | "coffee-reveal.png"
  | "deal.gif"
  | "dealt.png";
export type Artwork = Partial<Record<CardFile, string>>;

const slackFileId = /^F[A-Z0-9]+$/;

/**
 * Where the deck lives. `.github/workflows/pages.yml` publishes
 * `assets/cards/` as the root of this repo's Pages site, so these URLs track
 * whatever is on `main` and no workspace has to host or upload anything.
 */
const DECK_BASE = "https://navapbc.github.io/showdown/";

const CARD_FILES: CardFile[] = [
  "deal.gif",
  "dealt.png",
  "1.png",
  "2.png",
  "3.png",
  "5.png",
  "8.png",
  "13.png",
  "coffee.png",
  "coffee-reveal.png",
];

/** The cards every deployment gets without being asked to configure one. */
export const DEFAULT_ARTWORK: Artwork = Object.fromEntries(
  CARD_FILES.map((file) => [file, DECK_BASE + file]),
);

function isImageSource(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (slackFileId.test(value)) return true;
  if (value.length > 3000 || !/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * The hosted deck, unless a deployment names its own images.
 *
 * A supplied map replaces the default outright rather than merging into it,
 * so a workspace that wants its own cards gets exactly those and is never
 * left with a half-and-half deck it did not ask for.
 */
export function readArtwork(setting?: string): Artwork {
  if (!setting) return DEFAULT_ARTWORK;
  try {
    const files = JSON.parse(setting);
    if (files && typeof files === "object" && !Array.isArray(files)) {
      return Object.fromEntries(
        Object.entries(files).filter(([, source]) => isImageSource(source)),
      );
    }
  } catch {
    // Ignored: the fallback below says what to do about it.
  }
  // A setting that parsed to an object is honoured even when empty, which is
  // how a deployment turns the art off. Anything unreadable is a mistake, and
  // a mistake should not silently strip the deck.
  console.log(
    "SHOWDOWN_CARD_FILES must map filenames to image URLs or Slack file IDs. " +
      "Using the standard deck.",
  );
  return DEFAULT_ARTWORK;
}

export function cardImage(
  files: Artwork | undefined,
  file: CardFile,
  alt: string,
) {
  const source = files?.[file];
  if (!source) return undefined;
  const location = slackFileId.test(source)
    ? { slack_file: { id: source } }
    : { image_url: source };
  return { type: "image", ...location, alt_text: alt };
}
