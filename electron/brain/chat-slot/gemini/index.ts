// soft hearts gem: the Gemini API block's public page (README.md in this folder), and the two blocks electron/brain/edition-blocks.ts
// plugs in: her chat and the small calls, each choosing per conversation between the Antigravity block (agy, the default) and the direct
// Gemini block (the user's own Google AI Studio key), by connection.ts. Nothing here runs at import: no request, no agy, no key read.
import { chatAgentKey } from '../../agent-key';
import { agyChatSlot, agySmallCallSlot } from '../antigravity';
import type { ChatEngine, ChatEngineOptions } from '../engine';
import type { ChatSlot } from '../contract';
import { createGemConnectionSlot, createRoutedEngine } from './connection';
import { createGeminiChatSlot } from './slot';

export { createGeminiChatSlot, scrubKey, type GeminiChatSlotSeams } from './slot';
export { createGemConnectionSlot, createRoutedEngine, gemConnection, type GemRoute } from './connection';
export { GEMINI_AGENT, GEMINI_BOARD_WORDS, GEMINI_ENDPOINT, GEMINI_FIRST_RESPONSE_MS, GEMINI_HELP, GEMINI_KEY_NOTE } from './descriptor';
export { geminiRequestModel } from './models';

/** A Gemini API key is stored (the shared key entry, main process only): then conversations go direct. Only whether, never the key. */
export async function geminiKeyStored(): Promise<boolean> {
  return !!(await chatAgentKey());
}

const directChat = createGeminiChatSlot();

/**
 * Her chat's engine: the agy block's own engine (one agy kept running) on the default route, the host's one-request-per-turn engine
 * around the direct block on the key route. ../engine.ts is loaded when the first turn goes direct, not at import (the same import-order
 * trap ../antigravity/lazy-engine.ts describes: it reaches most of the brain, which reaches edition-blocks.ts, which imports this file).
 */
function gemEngine(_slot: ChatSlot, options: ChatEngineOptions): ChatEngine {
  const agy = agyChatSlot.engine!(options);
  return createRoutedEngine({ agy, useDirect: geminiKeyStored, direct: async () => (await import('../engine')).slotChatEngine(directChat, options) });
}

/** Her chat on gem: agy by default, the Gemini API when the user stored a key. */
export const gemChatSlot: ChatSlot = createGemConnectionSlot({ agy: agyChatSlot, direct: directChat, useDirect: geminiKeyStored }, gemEngine);
/** The small calls on gem: the same choice; on agy every call its own agy, on the key route one request each. */
export const gemSmallCallSlot: ChatSlot = createGemConnectionSlot({ agy: agySmallCallSlot, direct: directChat, useDirect: geminiKeyStored });
