// I-246 step 4: the one shared file an edition branch edits to plug its own blocks into the board (scripts/dev/edition-thin.json allows
// it). The Claude Code blocks are built in (electron/wiring/chat-slot-wiring.ts chatSlots, small-call/index.ts); an edition adds its
// own here, written in its own folders (electron/brain/chat-slot/<agent>/, electron/brain/small-call/<agent>.ts), and points the
// edition file's slots at its agent. On the Claude edition both lists are empty.
//
// soft hearts deep (owner): chat and small calls borrow the user's signed-in DeepSeek Harness (one resident
// `dsh --profile acp` process with the app's chat-only patch), and fall back to the direct DeepSeek API when the user stores a key
// (chat-slot/deepseek-harness/connection.ts). Small calls take pictures (deepseek-flash) and keep no warm line of their own: each is a
// session in the same resident process.
import type { AgentProgramEntry } from './agent-program';
import type { ChatSlot } from './chat-slot/contract';
import { deepChatSlot, deepSmallCallSlot } from './chat-slot/deepseek-harness';
import { HARNESS_PROGRAM_ENTRY } from './chat-slot/deepseek-harness/program';
import type { SmallCallBlock } from './small-call/contract';

/** This edition's own blocks on the chat socket. */
export const EDITION_CHAT_BLOCKS: readonly ChatSlot[] = Object.freeze([deepChatSlot]);
/** This edition's own blocks on the small-call socket. */
export const EDITION_SMALL_CALL_BLOCKS: readonly SmallCallBlock[] = Object.freeze([
  Object.freeze({ agent: deepSmallCallSlot.agent, pictures: true, keepsWarm: false, slot: deepSmallCallSlot }),
]);
/**
 * I-246 shared pieces (item 2): how this edition's agents' programs are found (agent-program/index.ts): extra install places, an
 * override variable, an environment of their own. An agent with no entry is found by its edition-file command alone.
 */
export const EDITION_AGENT_PROGRAMS: readonly AgentProgramEntry[] = Object.freeze([HARNESS_PROGRAM_ENTRY]);
