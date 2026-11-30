// deep edition: its two chat blocks in the shared chat contracts (I-246 fifth shared batch; read by tests/helpers/edition-chat-worlds.ts).
// The DeepSeek Harness block on the in-process fake dsh (tests/helpers/deep-harness-world.ts), and the direct DeepSeek fallback on a local
// stand-in HTTP server (tests/helpers/deep-direct-world.ts). No real DeepSeek, no real Harness.
import { slotChatEngine } from '../../electron/brain/chat-slot';
import type { EngineWorldMaker } from './edition-chat-worlds';
import { deepHarnessChatWorld, harnessWorld, sceneText } from './deep-harness-world';
import { deepseekChatWorld, deepseekEngineWorld } from './deep-direct-world';

export const CHAT_SLOT_WORLDS = {
  'DeepSeek Harness 实现（假 dsh）': async () => deepHarnessChatWorld(),
  'DeepSeek 直连实现（本机假服务）': async () => deepseekChatWorld(),
};

export const CHAT_ENGINE_WORLDS: Record<string, EngineWorldMaker> = {
  'deepseek-harness · 宿主的引擎 · 假 dsh': async (seen, kit) => {
    const world = await harnessWorld();
    const engine = slotChatEngine(world.slot, kit.options(seen));
    return { engine, task: scene => kit.plain(sceneText(scene)), reportsUsage: true, dispose: async () => { engine.dispose(); await world.dispose(); } };
  },
  'deepseek · 宿主的引擎 · 直连本机假服务': async (seen, kit) => {
    const world = await deepseekEngineWorld();
    const engine = slotChatEngine(world.slot, kit.options(seen));
    return { engine, task: scene => { world.select(scene); return kit.plain(sceneText(scene)); }, reportsUsage: true, dispose: async () => { engine.dispose(); await world.server.close(); } };
  },
};
