import { SlackFunction } from "deno-slack-sdk/mod.ts";
import { ChannelConfigDatastore } from "../../datastores/channel_config.ts";
import { parseJiraConfig } from "../run_session/jira.ts";
import { SetChannelJiraFunction } from "./definition.ts";

type DatastoreSchema = typeof ChannelConfigDatastore.definition;

/**
 * Validate before storing, and store what was parsed rather than what was
 * typed.
 *
 * A base URL that `parseJiraConfig` would refuse is worth refusing here,
 * loudly, while someone is looking at the form. Accepting it would push the
 * failure days later into a session, where it shows up as ticket keys that
 * quietly stop linking and no clue as to why.
 */
export default SlackFunction(
  SetChannelJiraFunction,
  async ({ inputs, client }) => {
    const config = parseJiraConfig(
      inputs.jira_base_url,
      inputs.jira_project_keys,
    );

    if (!config) {
      return {
        error:
          "That is not a Jira this app can link to. The URL must be https " +
          "with a hostname, and at least one project key must look like a " +
          "key: a letter, then letters or digits, two characters or more.",
      };
    }

    const response = await client.apps.datastore.put<DatastoreSchema>({
      datastore: ChannelConfigDatastore.name,
      item: {
        channel_id: inputs.channel,
        // The normalised forms, so a pasted /browse URL or lowercase keys
        // are cleaned up once here rather than on every session.
        jira_base_url: config.baseUrl,
        jira_project_keys: config.projectKeys.join(", "),
        set_by: inputs.set_by,
        set_at: Math.floor(Date.now() / 1000),
      },
    });

    if (!response.ok) {
      return {
        error: `Could not save the Jira default for this channel: ${
          response.error ?? "unknown error"
        }`,
      };
    }

    return { outputs: {} };
  },
);
