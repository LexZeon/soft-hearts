// soft hearts gem (I-246 step 5): the Antigravity block on the small-call socket. Conversation-shaped (the host runs each call as one
// conversation of one turn with the board around it: ../chat-slot/one-turn.ts), so every call starts its own agy. It cannot take pictures
// (agy's stream input is text only): a call with pictures is refused before anything is sent (index.ts). It keeps no warm process, so the
// reactions' judge makes one small call each time.
import { agySmallCallSlot } from '../chat-slot/antigravity';
import { AGY_AGENT } from '../chat-slot/antigravity/descriptor';
import type { SmallCallBlock } from './contract';

// `slot` is read when a call is made, not at load (the chat block and this file may load in either order through edition-blocks.ts).
export const agySmallCalls: SmallCallBlock = Object.freeze({ agent: AGY_AGENT, pictures: false, keepsWarm: false, get slot() { return agySmallCallSlot; } });
