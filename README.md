# Showdown

Planning poker for Slack. Everyone votes blind, the facilitator reveals, the app
shows the spread and the average.

Showdown is modeled on the feature set teams know from Poker Planner — the same
cards, the same blind vote and reveal, the same result format — and adds:

- **Jira keys are linked automatically.** Point it at your own Jira and a
  `PLAT-123` anywhere in the session title becomes a link, so nobody has to go
  hunting for the ticket.
- **The message says who is still out.** Voters and non-voters are both listed
  while voting is open, so the facilitator can see who to chase without asking.
- **Only the facilitator can reveal or cancel**, so a stray click cannot end a
  round early.
- **No vote is kept.** Votes are deleted the moment they are revealed.

It runs on **Run on Slack Infrastructure (ROSI)**, so there is no server, no
vendor, and no stored token anywhere outside Slack.

## How a session runs

1. Click the workflow link bookmarked in your channel.
2. A form asks what is being pointed and who is voting.
3. The app posts the cards: 1, 2, 3, 5, 8, 13, and ☕. Ticket keys in the title
   are linked to Jira, if you have configured one.
4. Voters pick a card. The message shows _who_ has voted and who is still out —
   never what anyone picked. Voters can change their card until reveal.
5. The last vote reveals the message on its own. The facilitator can also click
   **Reveal** to end it early. Either way the message becomes the result:

   ```
   3 people voted *2* (@ana, @ben, @cal)
   1 person voted *5* (@dee)
   *Average: 2.8*
   ```

   Coffee votes are listed but left out of the average.
6. **Cancel** ends a session without revealing anything.

Only the person who started a session can reveal or cancel it, and only the
people named in the form can vote.

A session reveals itself the moment the last person votes, so a round nobody
remembers to close does not sit there with live buttons. **Reveal** is still
there for ending one early, when somebody is away or the room has heard enough.

## Set it up in your channel

Showdown appears in **Workflow Builder** as a step your team configures in the
UI, so each channel gets its own setup — including its own Jira, if your
projects differ. It is a one-time setup: afterwards people click the bookmark
and fill in a short form.

Once an admin has deployed Showdown to your workspace:

1. **Workflow Builder** → **New Workflow** → start **From a link in Slack**.
2. Add a **Collect info in a form** step with two questions:
   - _Ticket or topic_ — short answer
   - _Voters_ — select people, multiple allowed
3. Add the **Run a planning poker session** step, under Showdown.
4. Wire up the three fields that change every session, by picking a variable
   rather than typing a value:

   | Field           | Pick                                           |
   | --------------- | ---------------------------------------------- |
   | Facilitator     | The _Person who started the workflow_ variable |
   | Ticket or topic | The form's answer                              |
   | Voters          | The form's answer                              |

5. Type the three that stay put. Nobody is asked for these again:

   | Field                        | Type                              |
   | ---------------------------- | --------------------------------- |
   | Channel                      | The channel you point tickets in  |
   | Jira URL (optional)          | `https://your-site.atlassian.net` |
   | Jira project keys (optional) | `PLAT, DATA`                      |

6. **Publish**, copy the link it gives you, and bookmark it in your channel.
7. Invite the app so it can post: `/invite @Showdown`. Without this you will see
   `not_in_channel`.

If whoever deployed Showdown set a workspace-wide Jira, leave both Jira fields
blank and you inherit it. Leave them blank with no workspace default and titles
post as plain text, which is a fine way to run it.

Only the project keys you name become links, and Showdown never calls Jira — it
rewrites the title into a Slack link that your browser resolves on click.
Nothing checks that a key is real, so a typo links tidily to a 404.

## Security posture

Running on Slack's own infrastructure removes most of what an app like this
would otherwise have to be trusted with. Worth stating plainly:

|                    |                                                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting            | Slack-managed. No server, no public endpoint, no OAuth install flow.                                                                                                                           |
| Bot scopes         | `chat:write`, `datastore:read`, `datastore:write` — that is all. No `chat:write.public`, so it posts only in channels it was invited to, and no channel history, user profile, or file access. |
| Outbound calls     | None. `outgoingDomains` is empty, so the runtime will not let the app reach the internet even if a future change tried to.                                                                     |
| Secrets            | None stored. Slack issues and holds the token.                                                                                                                                                 |
| Data kept          | One row per cast vote, deleted at reveal or cancel. Two bookkeeping tables besides, neither holding a vote — see below.                                                                        |
| Abandoned sessions | A 7-day datastore TTL (`expires_at`) on votes and open sessions clears anything a reveal or cancel missed. No cleanup job to own.                                                              |
| Dependencies       | The Deno Slack SDK, pinned, and nothing else.                                                                                                                                                  |

**Votes live in one table.** Title, channel, creator and the voter list all
travel on the workflow execution and are read from `body.function_data`, so
`showdown_votes` is the only place a card is written down. The app keeps two
other tables, and neither holds a vote:

| Table                     | Holds                                                                                              | Cleared                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `showdown_votes`          | One row per cast vote                                                                              | Reveal, cancel, or the 7-day TTL                                                   |
| `showdown_sessions`       | The id of a session still open, so reveal, cancel and the last vote landing cannot race each other | Whichever of those closes the session, or the 7-day TTL                            |
| `showdown_channel_config` | A channel's Jira URL and project keys, and who set them when                                       | Overwritten when the channel is set again. No TTL: it is meant to outlive sessions |

Vote values are never written to the function logs, which are readable by anyone
who can run `slack activity` on the app.

## Deploying it

For whoever maintains the app. Requires [Deno](https://deno.land) and the
[Slack CLI](https://docs.slack.dev/tools/slack-cli/).

Develop against a **Slack developer sandbox**, not the production workspace.

```sh
slack login      # pick the sandbox workspace
slack deploy     # build and push to Slack's infrastructure
```

Optionally set a workspace-wide Jira default, so teams building workflows only
have to fill in their project keys:

```sh
slack env add JIRA_BASE_URL https://your-site.atlassian.net
slack env add JIRA_PROJECT_KEYS "PLAT,DATA"
```

A value set on the Workflow Builder step always wins over these, so one
deployment can serve channels pointing at different projects.

Showdown ships two link triggers. Create them once after deploying — each prints
a URL to bookmark in a channel, and both are usable by every workspace the app
is granted to, so this is not repeated per workspace:

```sh
slack trigger create --trigger-def triggers/start_showdown.ts  # run a session
slack trigger create --trigger-def triggers/set_jira.ts        # point a channel at a Jira
```

The second one is the app's own version of the Jira setup: it asks for the URL
and the project keys, and takes the channel and the person from the click, so
the same bookmark configures whichever channel it is used in. Building the
equivalent in Workflow Builder still works and is described above; the
difference is that this one arrives with the app and carries its icon.

## Development

```sh
deno task test     # fmt check, lint, and unit tests
slack run          # run locally against the sandbox, hot-reloading
slack activity -t  # tail the deployed app's logs
```

The logic worth testing is pure and sits apart from the Slack plumbing:

| File                                  | What it does                                                      |
| ------------------------------------- | ----------------------------------------------------------------- |
| `functions/run_session/tally.ts`      | Grouping votes, the average, result formatting                    |
| `functions/run_session/jira.ts`       | Jira config parsing, ticket key linking, `mrkdwn` escaping        |
| `functions/run_session/blocks.ts`     | Every state of the message                                        |
| `functions/run_session/definition.ts` | The step's inputs, and the labels Workflow Builder shows          |
| `functions/run_session/mod.ts`        | The Slack side: posting, the three button handlers, the datastore |

## Keeping it current

Dependabot watches the GitHub Actions in `.github/workflows`. The Deno SDK pins
in `deno.jsonc` are not a Dependabot ecosystem; bump them with:

```sh
slack update
```

Check <https://github.com/slackapi/deno-slack-sdk/releases> when you do, and
only move to a version published on `deno.land/x` — Slack's runtime resolves
those, and recent SDK tags have gone to JSR only.
