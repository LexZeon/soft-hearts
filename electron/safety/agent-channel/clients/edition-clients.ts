// I-246 shared pieces (item 1): the one shared file an edition branch edits to plug its channel client into the link slot
// (scripts/dev/edition-thin.json allows it), the way electron/brain/edition-blocks.ts takes its chat and small-call blocks. The client
// itself lives in its own file beside this one (clients/<agent>.ts, also allowed) and is an InstalledClient: the 'install' shape of
// link-slot.ts, which at run time only looks (one read-only command, or reading one file) and can never write (I-242).
//
// On the Claude edition the list is empty: its own link registers by itself (I-014) and is built into the table (clients/index.ts).
import type { ChannelClientEntry } from './index';
// soft hearts open (I-246 step 7): the user's own Codex, looked at only (clients/codex.ts).
import { CODEX_INSTALLED_CLIENT } from './codex';

/** This edition's own channel clients, by the edition file's agent id. */
export const EDITION_CHANNEL_CLIENTS: readonly ChannelClientEntry[] = Object.freeze([{ agent: 'codex', installed: CODEX_INSTALLED_CLIENT }]);
