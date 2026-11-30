// I-246 step 4: the one shared file an edition branch edits to plug its own blocks into the board (scripts/dev/edition-thin.json allows
// it). The Claude Code blocks are built in (electron/wiring/chat-slot-wiring.ts chatSlots, small-call/index.ts); an edition adds its
// own here, written in its own folders (electron/brain/chat-slot/<agent>/, electron/brain/small-call/<agent>.ts), and points the
// edition file's slots at its agent. On the Claude edition both lists are empty.
import type { AgentProgramEntry } from './agent-program';
import type { ChatSlot } from './chat-slot/contract';
import type { SmallCallBlock } from './small-call/contract';
// soft hearts open (I-246 step 7): the Codex block, direct (chat-slot/codex/), on both sockets.
import { codexChatSlot } from './chat-slot/codex/slot';
import { codexSmallCalls } from './small-call/codex';
import { CODEX_PROGRAM_ENTRY } from './chat-slot/codex/locate';

/** This edition's own blocks on the chat socket. */
export const EDITION_CHAT_BLOCKS: readonly ChatSlot[] = Object.freeze([codexChatSlot]);
/** This edition's own blocks on the small-call socket. */
export const EDITION_SMALL_CALL_BLOCKS: readonly SmallCallBlock[] = Object.freeze([codexSmallCalls]);
/**
 * I-246 shared pieces (item 2): how this edition's agents' programs are found (agent-program/index.ts): extra install places, an
 * override variable, an environment of their own. An agent with no entry is found by its edition-file command alone.
 */
export const EDITION_AGENT_PROGRAMS: readonly AgentProgramEntry[] = Object.freeze([CODEX_PROGRAM_ENTRY]);
