// soft hearts gem (I-246 step 5): the Antigravity block's public page (README.md in this folder).
export { agyChatSlot, agySmallCallSlot, createAgySlot, type AgySlot, type AgySlotOptions } from './slot';
export { AGY_AGENT, AGY_BOARD_WORDS, AGY_FIRST_RESPONSE_MS, AGY_HELP } from './descriptor';
// engine.ts is not re-exported here: it is loaded on first use (lazy-engine.ts says why); tests import it directly.
