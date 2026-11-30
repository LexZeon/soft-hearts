// soft hearts gem (owner): the small-call socket's block on gem. It serves the slot's agent
// (`antigravity`) and chooses per call, like her chat (../chat-slot/gemini/connection.ts): with a Gemini API key stored, one request to
// the Gemini API; otherwise one fresh agy, exactly as ./antigravity.ts. Conversation-shaped, the board around every call (index.ts). It
// takes no pictures on either route: the agy route cannot (its stream input is text only), and the picture gate follows the chat slot's
// agent (electron/senses/vision-support.ts), so a call with pictures is refused before anything is sent, as before.
import { gemSmallCallSlot } from '../chat-slot/gemini';
import { AGY_AGENT } from '../chat-slot/antigravity/descriptor';
import type { SmallCallBlock } from './contract';

// `slot` is read when a call is made, not at load (the blocks and this file may load in either order through edition-blocks.ts).
export const gemSmallCalls: SmallCallBlock = Object.freeze({ agent: AGY_AGENT, pictures: false, keepsWarm: false, get slot() { return gemSmallCallSlot; } });
