// soft hearts gem: the block hands the host its engine (engine.ts) without importing it at load time.
//
// Why: electron/brain/edition-blocks.ts imports this block, and the shared code reads edition-blocks.ts from deep inside the brain (the
// small-call socket, the program table). engine.ts needs the persistent session's prompt pieces and the host's own engine, which import
// most of the brain; importing them from here would close a loop through edition-blocks.ts and leave it half-loaded (an import-order trap
// that fails at start). So engine.ts is loaded on first use (the app asks for the engine once, at start), and the calls made before it
// is there wait for it, in order: a prewarm at start runs a few milliseconds later, a turn awaits it.
import type { ChatSlot } from '../contract';
import type { ChatEngine, ChatEngineOptions } from '../engine';
import type { AgyEngineSeams } from './engine';
import { AGY_CHAT_KNOBS } from './knobs';

export function lazyAgyChatEngine(slot: ChatSlot, options: ChatEngineOptions, seams: AgyEngineSeams = {}): ChatEngine {
  let real: ChatEngine | null = null;
  const waiting: ((engine: ChatEngine) => void)[] = [];
  const loading = import('./engine').then(module => {
    real = module.createAgyChatEngine(slot, options, seams);
    for (const call of waiting.splice(0)) { try { call(real); } catch { /* One queued call never stops the rest. */ } }
    return real;
  });
  const soon = (call: (engine: ChatEngine) => void) => { if (real) call(real); else waiting.push(call); };
  return {
    get active() { return real ? real.active : (seams.limits?.resident ?? AGY_CHAT_KNOBS.resident); },
    async stream(task, signal, emit, control) { return (real ?? await loading).stream(task, signal, emit, control); },
    async continueReply(task, signal, emit) { return (real ?? await loading).continueReply(task, signal, emit); },
    regroup: (replyIds, shown) => real ? real.regroup(replyIds, shown) : false,
    prewarm: why => soon(engine => engine.prewarm(why)),
    noteVisible: visible => soon(engine => engine.noteVisible(visible)),
    close: reason => soon(engine => engine.close(reason)),
    forgetCharacter: characterId => soon(engine => engine.forgetCharacter(characterId)),
    forgetFrames: () => soon(engine => engine.forgetFrames()),
    holdWarm: on => soon(engine => engine.holdWarm(on)),
    reportedModel: () => real ? real.reportedModel() : null,
    dispose: () => soon(engine => engine.dispose()),
  };
}
