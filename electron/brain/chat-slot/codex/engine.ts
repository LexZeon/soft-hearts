// I-246 step 7 (soft hearts open, 11-28): her chat on the Codex block, as the host drives it. Every turn still goes the host's way
// (chat-slot/engine.ts slotChatEngine: one conversation of one turn, the board around it); this adds only what a block that keeps a
// process open needs from the host's hooks:
//   - prewarm (the app is ready, the window came up, full screen), a call holding her warm, the window seen: the app-server, the
//     zero-tool check and a warm thread for the model her chat would run (slot.ts warm), never a model call;
//   - after a chat turn that moved to another model by itself (models.ts), the chat page's one line saying so, as a `status` of that turn
//     (shared/brain/claude-model.ts chatModelSwitchNotice; src/brain/chat-status-notice.ts shows only those fixed lines);
//   - dispose (the app quitting): the app-server's whole process tree ends.
// tests/chat-engine-contract.test.ts plays the board's scenes through this engine.
import { chatModelSwitchNotice } from '../../../../shared/brain/claude-model';
import { EDITION } from '../../../../shared/foundation/edition.mjs';
import { slotChatEngine, type ChatEngine, type ChatEngineOptions } from '../engine';
import type { ChatSlot } from '../contract';
import { CODEX_AGENT } from './descriptor';

/** What the engine needs of the block. */
export interface CodexEngineBlock {
  warm(saved: string): Promise<void>;
  shutdown(): void;
  /** The model her chat moved to, once (null: nothing to say). */
  takeNotice(): string | null;
}

/** The label of a model in this edition's Codex table (the name itself when it has none). */
export function codexModelLabel(model: string): string {
  const models = (EDITION.agents as Record<string, { models: { chat: string; chatLabel: string; choices: Record<string, string> } } | undefined>)[CODEX_AGENT]?.models;
  if (!models) return model;
  return model === models.chat ? models.chatLabel : models.choices[model] ?? model;
}

export function codexChatEngine(slot: ChatSlot, block: CodexEngineBlock, options: ChatEngineOptions = {}): ChatEngine {
  const base = slotChatEngine(slot, options);
  const saved = (): string => { try { return String(options.provider?.()?.model ?? ''); } catch { return ''; } };
  const warm = () => { void block.warm(saved()).catch(() => {}); };
  return {
    get active() { return base.active; },
    async stream(task, signal, emit, control) {
      const outcome = await base.stream(task, signal, emit, control);
      const moved = block.takeNotice();
      if (moved && !signal.aborted) { try { emit('status', chatModelSwitchNotice(codexModelLabel(moved))); } catch { /* the window may be gone; the reply is not */ } }
      return outcome;
    },
    continueReply: (task, signal, emit) => base.continueReply(task, signal, emit),
    regroup: (replyIds, shown) => base.regroup(replyIds, shown),
    prewarm() { warm(); },
    noteVisible(visible) { if (visible) warm(); },
    close(reason) { base.close(reason); },
    forgetCharacter(characterId) { base.forgetCharacter(characterId); },
    forgetFrames() { base.forgetFrames(); },
    holdWarm(on) { if (on) warm(); },
    reportedModel: () => base.reportedModel(),
    dispose() { base.dispose(); block.shutdown(); },
  };
}
