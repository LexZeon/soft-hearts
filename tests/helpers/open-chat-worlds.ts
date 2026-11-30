// soft hearts open (I-246 fifth batch): the Codex block's worlds in the two shared chat contracts (tests/helpers/edition-chat-worlds.ts).
// Before the batch these were hand-added to tests/chat-slot-contract.test.ts and tests/chat-engine-contract.test.ts.
import { createCodexChatSlot } from '../../electron/brain/chat-slot/codex/slot';
import { CODEX_SCENE, FakeCodex } from './open-fake-codex';
import { openCodexWorld } from './open-codex-world';
import type { EngineWorldMaker } from './edition-chat-worlds';

/** The Codex block (electron/brain/chat-slot/codex/) on a stand-in codex (tests/helpers/open-fake-codex.ts). */
export const CHAT_SLOT_WORLDS = {
  'Codex 直连块（假 Codex）': async () => openCodexWorld(),
};

/** The Codex block's engine (the host's engine around one kept app-server), on a stand-in codex. */
export const CHAT_ENGINE_WORLDS: Record<string, EngineWorldMaker> = {
  'codex · 宿主的引擎 · Codex 直连块（假 Codex）': (seen, kit) => {
    const codex = new FakeCodex();
    const slot = createCodexChatSlot({ launch: codex.launch, binary: async () => 'C:/fake/codex.exe', log: () => {} });
    const engine = slot.engine(kit.options(seen)); // the block's own engine: the host's engine underneath, with its warm-up and its one model line
    return { engine, task: scene => { codex.next = scene; return kit.plain(CODEX_SCENE + scene); }, reportsUsage: true, dispose: () => { codex.release(); engine.dispose(); } };
  },
};
