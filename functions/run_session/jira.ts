/**
 * Jira linking is optional and carries no hardcoded host or project. A team
 * points Showdown at their own Jira (Cloud or Server) and names the project
 * keys they want linked; with neither configured, titles are posted as
 * plain text and the app never mentions Jira at all.
 */
export interface JiraConfig {
  /** Jira origin, no trailing slash and no `/browse`. */
  baseUrl: string;
  /** Uppercase project keys to link, longest first. */
  projectKeys: string[];
}

/** Jira project keys: a letter, then letters or digits. At least two chars. */
const PROJECT_KEY = /^[A-Z][A-Z0-9]+$/;

/**
 * Escape the three characters Slack treats as markup in `mrkdwn` text.
 * Run this before adding links of our own, never after.
 */
export function escapeMrkdwn(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Read the two configuration values into something usable, or null when
 * either is missing or unusable. Null means "do not link", which is a
 * perfectly good way to run the app.
 *
 * `baseUrl` must be https. `projectKeys` is a loose list: commas, spaces or
 * both, in any casing.
 */
export function parseJiraConfig(
  baseUrl: string | undefined,
  projectKeys: string | undefined,
): JiraConfig | null {
  const url = (baseUrl ?? "").trim();

  // Parse rather than string-match: "https://" alone has no host, and
  // trimming its slashes would otherwise leave a usable-looking "https:".
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname === "") return null;

  // Tolerate a pasted browse URL and any number of trailing slashes, while
  // keeping a path prefix like /jira that some Server installs sit behind.
  const origin = url
    .replace(/\/+$/, "")
    .replace(/\/browse$/i, "")
    .replace(/\/+$/, "");

  const keys = [
    ...new Set(
      (projectKeys ?? "")
        .split(/[\s,]+/)
        .map((key) => key.trim().toUpperCase())
        .filter((key) => PROJECT_KEY.test(key)),
    ),
  ].sort((a, b) => b.length - a.length);

  return keys.length === 0 ? null : { baseUrl: origin, projectKeys: keys };
}

/**
 * Pick the configuration from the first layer that names a base URL.
 *
 * Callers pass the layers in precedence order — the workflow step, then the
 * channel's default, then the deployment's environment. The two values are
 * taken together, never mixed: a layer that names a URL answers for both,
 * even when its keys are missing and the result is therefore "do not link".
 *
 * Resolving them separately would be worse. A channel that sets a URL and
 * forgets its keys would silently inherit keys from the deployment default
 * and link its tickets to the wrong Jira, which is the one failure here that
 * looks like success.
 */
export function resolveJiraConfig(
  layers: ReadonlyArray<readonly [string | undefined, string | undefined]>,
): JiraConfig | null {
  for (const [baseUrl, projectKeys] of layers) {
    if ((baseUrl ?? "").trim() !== "") {
      return parseJiraConfig(baseUrl, projectKeys);
    }
  }
  return null;
}

/**
 * Turn a session title into `mrkdwn`, linking the configured project keys.
 *
 * Only the keys a team names are linked. Matching every `ABC-123`-shaped
 * token instead would turn COVID-19, ICD-10 and UTF-8 into broken ticket
 * links, which is why the keys are configuration rather than a guess.
 *
 * A key is matched case-insensitively but always linked to its uppercase
 * form, since that is the only casing Jira resolves. The label keeps
 * whatever the facilitator typed.
 */
export function linkTicketKeys(
  title: string,
  config: JiraConfig | null,
): string {
  const escaped = escapeMrkdwn(title);
  const collapsed = config ? collapseBrowseUrls(escaped, config) : escaped;

  // One pass over the text, matching either a bare URL or a ticket key.
  // Linking the keys first and guarding the URLs afterwards would not work:
  // the links we just wrote contain URLs, and the second pass would find
  // them. A single `replace` never re-scans what it has already written.
  //
  // Safe to interpolate: every key passed PROJECT_KEY.
  const keys = config ? `|\\b(?:${config.projectKeys.join("|")})-\\d+\\b` : "";
  const pattern = new RegExp(`(https?://[^\\s<>|]+)${keys}`, "gi");

  return collapsed.replace(pattern, (match, url: string | undefined) => {
    // Angle brackets stop Slack auto-linking the URL itself, which it does
    // greedily enough to swallow the `*` that closes the bold title around
    // it and leave the opening one stranded as a literal asterisk.
    if (url) return `<${url}>`;
    return `<${config!.baseUrl}/browse/${match.toUpperCase()}|${match}>`;
  });
}

/**
 * Reduce a pasted ticket URL to its key, so someone who copies the link out
 * of their browser gets what they would have got by typing `ACME-1`.
 *
 * Without this, the key inside the URL matches and is linked in place,
 * leaving the original URL stranded in front of it as plain text.
 *
 * Only URLs on the configured Jira collapse. A link to anything else is
 * someone's actual link, and belongs in the title as they wrote it.
 */
function collapseBrowseUrls(text: string, config: JiraConfig): string {
  const base = config.baseUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(
    new RegExp(`${base}/browse/([A-Za-z][A-Za-z0-9]+-\\d+)\\b`, "gi"),
    (_match, key: string) => key,
  );
}
