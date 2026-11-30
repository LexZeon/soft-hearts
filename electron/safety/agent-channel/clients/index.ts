// I-246 shared pieces (item 1): the table of channel clients the link slot (../link-slot.ts channelLinkFor) picks from, by the agent
// plugged into the edition file's channel slot. Two kinds of entry:
//   self       the app registers the channel in that agent by itself: only the Claude edition's own link (I-014, ../claude-code-link.ts,
//              unchanged), built in here.
//   installed  the agent that installed the app registered the channel then (I-242): an InstalledClient, wrapped by the slot in the
//              'install' shape, which only looks and never writes. An edition adds its own in ./edition-clients.ts.
// An agent with no entry gets the generic 'install' entry (it cannot look; it offers the stdio server as JSON to paste).
//
// tests/channel-link-slot.test.ts runs every 'installed' entry of this table through the 'install' contract with a file port that fails
// on the first write and a command port that fails on anything but the client's own read-only look.
import type { ChannelLink, InstalledClient } from '../link-slot';
import { CLAUDE_CODE_CHANNEL_LINK } from '../claude-code-link';
import { EDITION_CHANNEL_CLIENTS } from './edition-clients';

export type ChannelClientEntry =
  | { readonly agent: string; readonly self: ChannelLink }
  | { readonly agent: string; readonly installed: InstalledClient };

/** Built into the shared code: the Claude edition's link, which registers by itself. */
const SHARED_CHANNEL_CLIENTS: readonly ChannelClientEntry[] = Object.freeze([{ agent: 'claude-code', self: CLAUDE_CODE_CHANNEL_LINK }]);

/** Every channel client this build has, one per agent id (a second entry for an agent is a mistake, not an override). */
export function channelClients(extra: readonly ChannelClientEntry[] = EDITION_CHANNEL_CLIENTS): readonly ChannelClientEntry[] {
  const all = [...SHARED_CHANNEL_CLIENTS, ...extra];
  const seen = new Set<string>();
  for (const entry of all) {
    if (seen.has(entry.agent)) throw new Error(`通道客户端登记了两次：${entry.agent}`);
    seen.add(entry.agent);
  }
  return Object.freeze(all);
}
