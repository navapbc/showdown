import type { SlackAPIClient } from "deno-slack-api/types.ts";
import {
  ChannelConfigDatastore,
  type ChannelJira,
} from "../../datastores/channel_config.ts";

type DatastoreSchema = typeof ChannelConfigDatastore.definition;

/**
 * What this channel links to by default, or null when it has never been set.
 *
 * A missing row is the ordinary case, not an error: most channels never set
 * a default and fall through to the deployment's environment.
 *
 * A failed read is also not an error worth stopping for. Losing the channel
 * default costs a session its ticket links; failing the step costs the team
 * their session. So this logs and returns null, and the caller carries on to
 * the next layer.
 */
export async function readChannelConfig(
  client: SlackAPIClient,
  channelId: string,
): Promise<ChannelJira | null> {
  const response = await client.apps.datastore.get<DatastoreSchema>({
    datastore: ChannelConfigDatastore.name,
    id: channelId,
  });

  if (!response.ok) {
    console.log(
      `Could not read the Jira default for ${channelId}:`,
      response.error,
    );
    return null;
  }

  // A row that was never written comes back as an empty item rather than an
  // error, so the primary key is what tells the two apart.
  const item = response.item;
  if (!item?.channel_id) return null;

  return {
    jira_base_url: item.jira_base_url,
    jira_project_keys: item.jira_project_keys,
  };
}
