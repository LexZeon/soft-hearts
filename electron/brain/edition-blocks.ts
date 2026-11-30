// I-246 step 4: the one shared file an edition branch edits to plug its own blocks into the board (scripts/dev/edition-thin.json allows
// it). The Claude Code blocks are built in (electron/wiring/chat-slot-wiring.ts chatSlots, small-call/index.ts); an edition adds its
// own here, written in its own folders (electron/brain/chat-slot/<agent>/, electron/brain/small-call/<agent>.ts), and points the
// edition file's slots at its agent. On the Claude edition both lists are empty.
import type { AgentProgramEntry } from './agent-program';
import type { ChatSlot } from './chat-slot/contract';
import type { SmallCallBlock } from './small-call/contract';
// soft hearts gem (I-246 step 5): her chat and the small calls go through the user's own Antigravity CLI (agy); since 2026-11-29 (owner:
// "做一个密钥版本吧，原来的路也保留") they go to the Gemini API instead when the user stores a Google AI Studio key in settings
// (chat-slot/gemini/connection.ts: the rule deep uses). Both blocks serve the slot's agent, `antigravity`.
import { gemChatSlot, GEMINI_AGENT, GEMINI_KEY_NOTE } from './chat-slot/gemini';
import { gemSmallCalls } from './small-call/gemini';
import { AGY_PROGRAM } from './chat-slot/antigravity/program';

/** This edition's own blocks on the chat socket. */
export const EDITION_CHAT_BLOCKS: readonly ChatSlot[] = Object.freeze([gemChatSlot]);
/** This edition's own blocks on the small-call socket. */
export const EDITION_SMALL_CALL_BLOCKS: readonly SmallCallBlock[] = Object.freeze([gemSmallCalls]);
/**
 * I-246 shared pieces (item 2): how this edition's agents' programs are found (agent-program/index.ts): extra install places, an
 * override variable, an environment of their own. An agent with no entry is found by its edition-file command alone.
 */
export const EDITION_AGENT_PROGRAMS: readonly AgentProgramEntry[] = Object.freeze([AGY_PROGRAM]);
/**
 * I-246 (gem, 2026-11-29): the key section's one plain line per key agent (electron/brain/agent-key editionKeyNote, shown by the settings
 * page under the key field). Gemini's: where a Google AI Studio key comes from and what Google does with free-tier and paid chats. An
 * agent with no line here shows none.
 */
export const EDITION_KEY_NOTES: Readonly<Record<string, { readonly zh: string; readonly en: string }>> = Object.freeze({ [GEMINI_AGENT]: GEMINI_KEY_NOTE });
