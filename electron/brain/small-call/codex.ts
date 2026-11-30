// I-246 step 7 (soft hearts open): the Codex block on the small-call socket. It is conversation-shaped: every quick judgement or line
// is one conversation of one turn on the same app-server her chat keeps open (chat-slot/codex/slot.ts codexSmallCallSlot), the board
// around it (chat-slot/one-turn.ts). A small call runs the model it names when it is one of this edition's Codex models, else the
// edition's small model (Luna); it never moves down the way her chat does. The luna models take pictures (codex-cli 0.167.0-alpha.3.2's
// shipped catalog lists image input for each); it keeps no conversation warm for the reactions' judge, so that asks through smallCall.
import { codexSmallCallSlot } from '../chat-slot/codex/slot';
import type { SmallCallBlock } from './contract';

export const codexSmallCalls: SmallCallBlock = Object.freeze({ agent: 'codex', pictures: true, keepsWarm: false, slot: codexSmallCallSlot });
