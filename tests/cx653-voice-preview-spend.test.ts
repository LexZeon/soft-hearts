// T-653 (Codex audit of the internal channel's permission matrix, 2026-11-26; docs/claude/2026-11-27-codex-five-audits.md): voice_preview
// chose its tier and its dialog from the default voice for new characters (settings.tts.provider), but the preview it starts is the
// control window's 「试听」 button, which reads the voice of the character she is now (src/wiring/settings-wiring.ts currentTtsConfig:
// her own 「她的声音」 first, I-091 / 2026-11-24). With the default free and her own voice Drama 3, a paid preview ran on the user's words
// alone, with no dialog: against the existing rule (spending always asks in the app, even with the user's words). Now the tool resolves
// the voice the button will use, the way the button does (shared/voice characterTtsConfig), and checks it again before the click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { AgentToolRegistry, type AgentConfirmRequest } from '../electron/safety/agent-channel/registry';
import { A, WORDS, makeWorld, type World } from './helpers/app-tools-world';
import type { AppSettings } from '../shared/foundation/settings';

/** Her own voice (the 角色页's 「她的声音」) is Drama 3 with a voice id and a saved key; the default for new characters stays the free one. */
function ownDrama3(world: World): void {
  world.state.settings.tts = { ...world.state.settings.tts!, provider: 'system', fishApiKey: '••••' } as AppSettings['tts'];
  (world.state.cards.cards.find(card => card.id === A) as { voice?: unknown }).voice = { provider: 'fish', voiceId: 'g6_drama' };
}

function registryOf(world: World, answer = true) {
  const asked: AgentConfirmRequest[] = [];
  const registry = new AgentToolRegistry(createAppTools(world.bridge, world.options), {
    enabled: () => true, interconnect: () => true, confirm: async request => { asked.push(request); return answer; },
  });
  return { registry, asked };
}
const previews = (world: World) => world.ops.filter(op => (op as { op: string }).op === 'rendererAction').length;

test('her own voice is Drama 3 while the default is free: the preview opens the paid dialog, and declining plays nothing', async () => {
  const world = makeWorld();
  ownDrama3(world);
  const { registry, asked } = registryOf(world, false);
  const result = await registry.call('voice_preview', { userWords: WORDS });
  assert.equal(asked.length, 1, 'a paid preview asks in the app even with the user\'s words');
  assert.match(asked[0]!.detail, /Drama 3/);
  assert.equal(result.ok, false);
  assert.equal(previews(world), 0, 'nothing plays without the click');
});

test('her own voice is Drama 3: allowed in the dialog, the preview is the paid one and says so', async () => {
  const world = makeWorld();
  ownDrama3(world);
  const { registry, asked } = registryOf(world, true);
  const result = await registry.call('voice_preview', { userWords: WORDS });
  assert.equal(asked.length, 1);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.ok && result.result, { requested: true, provider: 'fish' });
  assert.equal(previews(world), 1);
});

test('the default is paid but her own voice is the free system voice: no paid dialog (the preview plays the system voice)', async () => {
  const world = makeWorld('paid-fish');
  (world.state.cards.cards.find(card => card.id === A) as { voice?: unknown }).voice = { provider: 'system', voiceId: '' };
  const { registry, asked } = registryOf(world, true);
  const result = await registry.call('voice_preview', { userWords: WORDS });
  assert.equal(asked.length, 0, 'the free voice keeps the words-only path');
  assert.deepEqual(result.ok && result.result, { requested: true, provider: 'system' });
});

test('her voice changes to a paid one between the dialog and the click: refused, nothing plays', async () => {
  const world = makeWorld();
  const asked: AgentConfirmRequest[] = [];
  const registry = new AgentToolRegistry(createAppTools(world.bridge, world.options), {
    enabled: () => true, interconnect: () => true,
    // The free preview needs no dialog; make the change land right after the words were checked, before the click.
    confirm: async request => { asked.push(request); return true; },
  });
  const settings = world.bridge.settings;
  let reads = 0;
  world.bridge.settings = () => { if (++reads === 2) ownDrama3(world); return settings(); };
  const result = await registry.call('voice_preview', { userWords: WORDS });
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(previews(world), 0);
});
