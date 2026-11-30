// I-246 shared pieces (item 1): the one shared file an edition branch edits to plug its channel client into the link slot
// (scripts/dev/edition-thin.json allows it), the way electron/brain/edition-blocks.ts takes its chat and small-call blocks. The client
// itself lives in its own file beside this one (clients/<agent>.ts, also allowed) and is an InstalledClient: the 'install' shape of
// link-slot.ts, which at run time only looks (one read-only command, or reading one file) and can never write (I-242).
//
// On the Claude edition the list is empty: its own link registers by itself (I-014) and is built into the table (clients/index.ts).
import { deepseekHarnessClient } from './deepseek-harness';
import type { ChannelClientEntry } from './index';

/** This edition's own channel clients, by the edition file's agent id. */
// soft hearts deep: the user's DeepSeek Harness registered the channel at install time (D-016); at run time it is only looked at.
export const EDITION_CHANNEL_CLIENTS: readonly ChannelClientEntry[] = Object.freeze([{ agent: 'deepseek-harness', installed: deepseekHarnessClient() }]);
