// I-246 step 2: which block is plugged into the board's chat socket (electron/brain/chat-slot/README.md). The edition file says it
// (shared/foundation/edition.json slots.chat names an agent); this table says which implementation serves that agent. An edition adds
// its own block in electron/brain/edition-blocks.ts and to nothing else of the app. Read by electron/wiring/brain-wiring.ts (the
// "needs attention" panel's help pages).
// I-246 step 4: and her chat itself: brain-wiring.ts asks pluggedChatEngine for the engine every chat turn goes through; every
// turn's usage goes to the one outlet (electron/brain/turn-usage.ts) from here.
import { EDITION, type Edition } from '../../shared/foundation/edition.mjs';
import { claudeChatSlot, slotChatEngine, type ChatEngine, type ChatEngineOptions, type ChatSlot } from '../brain/chat-slot';
import { claudeChatEngine } from '../brain/chat-slot/claude-code/engine';
import { reportTurnUsage } from '../brain/turn-usage';
import { claudeLoginAddress } from '../brain/claude-login-address';
import { provideLoginAddress } from '../brain/envelope-values';
import { isRealProfileFolder } from '../profile';
import { EDITION_CHAT_BLOCKS } from '../brain/edition-blocks';
import { withStanding } from '../brain/standing-line';
import { helpHere } from './help-here-wiring';

/**
 * The implementations in this build, by the agent id each serves (a function: a wiring module runs nothing on import): the Claude Code
 * block, and an edition's own (electron/brain/edition-blocks.ts).
 */
export const chatSlots = (): ReadonlyMap<string, ChatSlot> => new Map([[claudeChatSlot.agent, claudeChatSlot], ...EDITION_CHAT_BLOCKS.map(block => [block.agent, block] as const)]);

/**
 * The built-in blocks that run her chat with an engine of their own, by block: the Claude Code block's is the session pool
 * (electron/brain/chat-slot/claude-code/engine.ts; kept off the block itself, see that file). An edition's block brings its own as
 * ChatSlot.engine, or none.
 */
export const chatEngines = (): ReadonlyMap<ChatSlot, (options: ChatEngineOptions) => ChatEngine> => new Map([[claudeChatSlot, claudeChatEngine]]);

/** The block plugged into the chat socket for `edition` (this one by default). Throws when this build has no block for its agent. */
export function pluggedChatSlot(edition: Edition = EDITION, blocks: ReadonlyMap<string, ChatSlot> = chatSlots()): ChatSlot {
  const slot = blocks.get(edition.slots.chat);
  if (!slot) throw new Error(`聊天插口接的是 ${edition.slots.chat}，这一版没有这块实现。`);
  return slot;
}

/**
 * Her chat on the plugged block: the block's own engine when it has one (Claude Code: the session pool, unchanged), otherwise the
 * host's engine with the board around every turn (slotChatEngine). Every turn knows the numbers on the help card (help-here-wiring.ts). Each turn's usage also goes to the one outlet, as 'chat'.
 */
export function pluggedChatEngine(options: ChatEngineOptions, edition: Edition = EDITION, blocks: ReadonlyMap<string, ChatSlot> = chatSlots()): ChatEngine {
  const slot = pluggedChatSlot(edition, blocks);
  const metered: ChatEngineOptions = { ...options, usage: usage => { reportTurnUsage('chat', usage); options.usage?.(usage); } };
  const own = slot.engine ? slot.engine.bind(slot) : chatEngines().get(slot);
  return withStanding(own ? own(metered) : slotChatEngine(slot, metered), helpHere);
}

/**
 * The last gate of her replies (electron/brain/reply-envelope.ts) learns the login's address, so that only this one is taken for Claude
 * Code's. Only where her chat is Claude Code, and only in the user's own profiles: a test profile starts no process for it (true: connected).
 */
export function connectLoginAddress(profile: string, edition: Edition = EDITION, reader: () => () => string | null | undefined = claudeLoginAddress): boolean {
  if (edition.slots.chat !== claudeChatSlot.agent || !isRealProfileFolder(profile)) return false;
  provideLoginAddress(reader());
  return true;
}
