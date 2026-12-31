// set_voice_style when a voice or provider set through it turns free reading into paid reading (2026-12-25, docs/claude/2026-12-25-small-paid.md):
// the user's words AND the dialog that names the company, that it costs money and the monthly limit. Already paid and only another id: as before.
// 「不允许」 changes nothing. Invented data, the real host and tools; nothing is spent.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { AgentToolRegistry, type AgentUndoOffer } from '../electron/safety/agent-channel/registry';
import * as appTools from '../electron/safety/agent-channel/app-tools';
import { AGENT_ALWAYS_DIALOG_TOOLS, AGENT_TOOLS } from '../shared/safety/agent-channel';
import { A, WORDS, type Tweak } from './helpers/app-tools-world';
import { truthWorld, type TruthWorld } from './helpers/app-tools-truth';

const root = mkdtempSync(path.join(os.tmpdir(), 'shn-voice-charges-'));
const worlds: TruthWorld[] = [];
after(async () => { for (const world of worlds) await world.host.dispose(); rmSync(root, { recursive: true, force: true }); });

type Provider = 'instrument' | 'system' | 'bailian' | 'fish';
async function open(voice: CharacterVoice | null, standard: Provider, tweak: Tweak = 'paid-fish', binding?: Record<string, unknown>): Promise<TruthWorld> {
  const world = await truthWorld(path.join(root, String(worlds.length)), tweak);
  worlds.push(world);
  if (voice) world.card(A).voice = voice; else delete world.card(A).voice;
  const settings = world.state.settings;
  settings.tts = { ...settings.tts!, provider: standard, ...(binding ? { styleBindings: [{ characterId: A, modelPath: settings.model!.path, voice: 'longanlingxin_v3.1', instruction: '', emotion: 'custom', rate: 1, ...binding }] as never } : {}) };
  return world;
}
const everything = (world: TruthWorld) => JSON.stringify([world.card(A).voice ?? null, world.state.settings.tts]);
function surface(world: TruthWorld, options: { answer?: boolean; interconnect?: boolean; during?: () => void } = {}) {
  const asked: { title: string; detail: string }[] = [];
  let undo: AgentUndoOffer | undefined;
  const registry = new AgentToolRegistry(appTools.createAppTools(world.bridge, world.options), {
    enabled: () => true, interconnect: () => options.interconnect ?? true,
    confirm: async request => { asked.push({ title: request.title, detail: request.detail }); options.during?.(); return options.answer ?? true; },
    called: (_summary, offer) => { undo = offer; },
  });
  const call = (args: Record<string, unknown>) => registry.call('set_voice_style', args) as Promise<{ ok: boolean; result?: any; error?: { code: string; message: string } }>;
  return { asked, call, undo: () => undo };
}

test('her Drama 3 has no voice id: filling one starts paid reading, so it needs the words and the dialog', async () => {
  const world = await open({ provider: 'fish', voiceId: '' }, 'instrument'), before = everything(world);
  const run = surface(world);
  const quiet = await run.call({ voiceId: 'drama-one' });
  assert.equal(quiet.error?.code, 'needs_user_words');
  assert.deepEqual([everything(world) === before, run.asked.length, world.ops.length], [true, 0, 0]);

  const done = await run.call({ voiceId: 'drama-one', userWords: WORDS });
  assert.ok(done.ok, JSON.stringify(done.error));
  assert.equal(run.asked.length, 1);
  assert.match(run.asked[0].title, /花钱/u);
  assert.match(run.asked[0].detail, /Drama 3[\s\S]*按字节付费[\s\S]*每月上限：不设/u);
  assert.ok(run.asked[0].detail.includes(WORDS));
  assert.equal(world.reads().provider, 'fish');
  assert.equal(world.card(A).voice?.voiceId, 'drama-one');
});

test('「不允许」 changes nothing: no save, the card and the settings as before', async () => {
  for (const interconnect of [true, false]) {
    const world = await open({ provider: 'fish', voiceId: '' }, 'instrument'), before = everything(world);
    const run = surface(world, { answer: false, interconnect });
    const said = await run.call({ voiceId: 'drama-one', actingStyle: 'soft', userWords: WORDS });
    assert.equal(said.error?.code, 'denied_by_user');
    assert.equal(run.asked.length, 1);
    assert.equal(everything(world), before);
    assert.equal(world.ops.length, 0);
  }
});

test('the dialog says the monthly limit that is set; a default voice and no card voice ask the same way', async () => {
  const world = await open(null, 'fish', 'fish-spent'), run = surface(world);
  world.state.fishBudget = { month: '2026-11', bytes: 0, spentMicroUsd: 0 };
  const done = await run.call({ voiceId: 'drama-one', userWords: WORDS });
  assert.ok(done.ok, JSON.stringify(done.error));
  assert.equal(run.asked.length, 1);
  assert.match(run.asked[0].detail, /每月上限：10 美元/u);
});

test('already reading with a paid voice, only another id: no dialog, no words needed', async () => {
  const world = await open({ provider: 'fish', voiceId: 'mine' }, 'instrument'), run = surface(world);
  const said = await run.call({ voiceId: 'other' });
  assert.ok(said.ok, JSON.stringify(said.error));
  assert.equal(run.asked.length, 0);
  assert.equal(world.reads().fishVoiceId, 'other');
  assert.ok(run.undo(), 'and it can be undone as before');
});

test('nothing that stays free asks: no key, a pace, an acting style', async () => {
  for (const [voice, tweak, args] of [
    [{ provider: 'fish', voiceId: '' }, 'senses-on', { voiceId: 'drama-one' }],
    [{ provider: 'instrument', voiceId: '' }, 'paid-fish', { voiceId: 'drama-one' }],
    [{ provider: 'fish', voiceId: '' }, 'paid-fish', { actingStyle: 'soft' }],
    [{ provider: 'fish', voiceId: '' }, 'paid-fish', { rate: 1.2 }],
  ] as const) {
    const world = await open(voice, 'instrument', tweak), run = surface(world);
    const said = await run.call({ ...args });
    assert.ok(said.ok, `${JSON.stringify(args)}: ${JSON.stringify(said.error)}`);
    assert.equal(run.asked.length, 0, JSON.stringify(args));
  }
});

test('taking the id off a paid voice is not undone back into paying', async () => {
  const world = await open({ provider: 'fish', voiceId: 'mine' }, 'instrument'), run = surface(world);
  const said = await run.call({ voiceId: '' });
  assert.ok(said.ok, JSON.stringify(said.error));
  assert.equal(world.reads().provider, 'instrument');
  assert.equal(run.undo(), undefined);
  assert.match(said.result.note, /不能撤回/u);
});

test('an undo offered while free does not start paying once the key was filled in meanwhile', async () => {
  const world = await open({ provider: 'fish', voiceId: 'mine' }, 'instrument', 'senses-on'), run = surface(world);
  assert.ok((await run.call({ voiceId: '' })).ok);
  const offer = run.undo();
  assert.ok(offer, 'no key: taking the id off changes nothing about money, so it can be undone');
  world.state.settings.tts = { ...world.state.settings.tts!, fishApiKey: '••••' };
  await assert.rejects(Promise.resolve().then(() => offer.run(() => {})), /花钱/u);
  assert.equal(world.reads().provider, 'instrument');
});

test('what the dialog asked about no longer holds after it: nothing is written', async () => {
  const world = await open({ provider: 'fish', voiceId: '' }, 'instrument');
  const run = surface(world, { during: () => { world.state.cards.activeId = world.state.cards.cards[1]!.id; } });
  const said = await run.call({ voiceId: 'drama-one', userWords: WORDS });
  assert.equal(said.error?.code, 'unavailable');
  assert.equal(world.ops.length, 0);
});

test('this month is already at the limit: the dialog says the billing starts later, not with the next line', async () => {
  const world = await open({ provider: 'fish', voiceId: '' }, 'instrument', 'fish-spent'), run = surface(world);
  const said = await run.call({ voiceId: 'drama-one', userWords: WORDS });
  assert.ok(said.ok, JSON.stringify(said.error));
  assert.equal(run.asked.length, 1);
  assert.match(run.asked[0].detail, /已经到上限/u);
  assert.match(run.asked[0].detail, /下个月或调高上限后[^\n]*每读一句都会计费/u);
  assert.doesNotMatch(run.asked[0].detail, /改完用Drama 3[^\n]*读，每读一句都会计费/u);
});

test('asked again while the dialog is open: the second one is refused and writes nothing', async () => {
  const world = await open({ provider: 'fish', voiceId: '' }, 'instrument');
  let second: Promise<{ ok: boolean; error?: { code: string } }> | undefined;
  const run = surface(world, { during: () => { second ??= run.call({ voiceId: 'drama-two', userWords: WORDS }); } });
  assert.ok((await run.call({ voiceId: 'drama-one', userWords: WORDS })).ok);
  assert.equal((await second!).error?.code, 'confirm_busy');
  assert.equal(world.card(A).voice?.voiceId, 'drama-one');
});

test('the manual list: the tool is one that can ask, and lists provider and userWords', () => {
  assert.ok(AGENT_ALWAYS_DIALOG_TOOLS.includes('set_voice_style'));
  const tool = AGENT_TOOLS.find(item => item.name === 'set_voice_style')!;
  const properties = tool.inputSchema.properties as Record<string, { enum?: string[] }>;
  assert.deepEqual(properties.provider?.enum, ['follow', 'instrument', 'system']);
  assert.ok(properties.userWords);
});
