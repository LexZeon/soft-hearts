// soft hearts gem: the edition's chat blocks in the two shared chat contracts (I-246 fifth batch; see tests/helpers/edition-chat-worlds.ts):
// the Antigravity block on the stand-in agy, and (2026-11-29) the direct Gemini API block on a local stand-in server, alone and behind the
// gem chooser's routed engine with a key stored. No real agy, no real Google endpoint, no real key.
import { slotChatEngine } from '../../electron/brain/chat-slot';
import { createAgyChatEngine } from '../../electron/brain/chat-slot/antigravity/engine';
import { createRoutedEngine } from '../../electron/brain/chat-slot/gemini/connection';
import { AGY_SCENE, agyContractWorld, agyWorld } from './gem-agy-world';
import { geminiChatWorld, geminiEngineWorld } from './gem-gemini-world';
import { idleAgyEngine } from './gem-route-kit';
import type { EngineWorldMaker } from './edition-chat-worlds';

export const CHAT_SLOT_WORLDS = {
  // the Antigravity block on the stand-in agy, through its real starter (tests/helpers/gem-agy-world.ts)
  'Antigravity（agy）块': async () => agyContractWorld(),
  // the Gemini API block on a local stand-in server (tests/helpers/gem-gemini-world.ts)
  'Gemini 直连实现（本机假服务）': async () => geminiChatWorld(),
};

export const CHAT_ENGINE_WORLDS: Record<string, EngineWorldMaker> = {
  // the block's own engine, one agy kept running across turns, on the stand-in agy (tests/gem-agy-engine.test.ts)
  'antigravity · 自己的引擎（一个 agy 一直开着）': (seen, kit) => {
    const world = agyWorld();
    const engine = createAgyChatEngine(world.slot, kit.options(seen, { provider: () => ({ kind: 'claude', model: 'gemini-4-hydrogen-low' }) }));
    engine.prewarm('start');
    let n = 0;
    return { engine, reportsUsage: true, dispose: () => { engine.dispose(); void world.dispose(); },
      task: scene => ({ ...kit.plain(''), model: 'gemini-4-hydrogen-low', replyId: `r-${++n}`, session: { key: 'one', basePersona: '角色名称：Gene', persona: '角色名称：Gene', messages: [{ role: 'user', content: AGY_SCENE + scene }] } }) };
  },
  // no key stored: the gem chooser's routed engine hands every call to the agy engine (the default route, unchanged)
  'antigravity · 没存 Gemini Key · 经路由走 agy': (seen, kit) => {
    const world = agyWorld();
    const options = kit.options(seen, { provider: () => ({ kind: 'claude', model: 'gemini-4-hydrogen-low' }) });
    const engine = createRoutedEngine({ agy: createAgyChatEngine(world.slot, options), useDirect: async () => false,
      direct: () => { throw new Error('the direct route must not be used without a key'); } });
    engine.prewarm('start');
    let n = 0;
    return { engine, reportsUsage: true, dispose: () => { engine.dispose(); void world.dispose(); },
      task: scene => ({ ...kit.plain(''), model: 'gemini-4-hydrogen-low', replyId: `r-${++n}`, session: { key: 'one', basePersona: '角色名称：Gene', persona: '角色名称：Gene', messages: [{ role: 'user', content: AGY_SCENE + scene }] } }) };
  },
  // a key stored: the routed engine sends every turn to the host's engine around the direct Gemini block; agy is never asked
  'antigravity · 存了 Gemini Key · 直连本机假服务': async (seen, kit) => {
    const world = await geminiEngineWorld();
    const agy = idleAgyEngine();
    const engine = createRoutedEngine({ agy: agy.engine, useDirect: async () => true, direct: () => slotChatEngine(world.slot, kit.options(seen)) });
    engine.prewarm('start');
    return { engine, reportsUsage: true, task: scene => { world.select(scene); return kit.plain(`场景:${scene}`); },
      dispose: async () => { engine.dispose(); await world.server.close(); if (agy.calls.some(call => call.startsWith('stream') || call.startsWith('prewarm'))) throw new Error(`agy was asked: ${agy.calls.join(', ')}`); } };
  },
  'gemini · 宿主的引擎 · 直连本机假服务': async (seen, kit) => {
    const world = await geminiEngineWorld();
    const engine = slotChatEngine(world.slot, kit.options(seen));
    return { engine, reportsUsage: true, task: scene => { world.select(scene); return kit.plain(`场景:${scene}`); }, dispose: async () => { engine.dispose(); await world.server.close(); } };
  },
};
