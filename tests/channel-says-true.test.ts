// "已完成" from the internal channel has to be true (docs/claude/2026-12-25-readings-channel.md): for every tool that can change something, the
// change is read back, the undo is read back, and a call that changes nothing leaves the way back of the change before it. One table: a tool that
// is in the channel but not in the table fails here, and so does a new setting whose value cannot be read back.
// The real AgentChannelHost, registry and tools over invented data (tests/helpers/app-tools-truth.ts); no Electron, no Claude, nothing is spent.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENT_SETTINGS, AGENT_TOOLS, settingValueNeedsConsent, type AgentSettingId, type AgentSettingSpec, type AgentSettingValue } from '../shared/safety/agent-channel';
import { createConversionTools } from '../electron/cards/character-convert/tools';
import { voiceKeepChannelTool } from '../electron/voice/voice-keep/channel-tool';
import type { AgentToolDefinition } from '../electron/safety/agent-channel/registry';
import type { DeformSettings } from '../shared/stage/deform-settings';
import { A, B, ENTRY, NEW_CARD, type Tweak } from './helpers/app-tools-world';
import { truthWorld, type TruthWorld } from './helpers/app-tools-truth';

const root = mkdtempSync(path.join(os.tmpdir(), 'shn-channel-true-'));
const hosts: TruthWorld[] = [];
after(async () => { for (const world of hosts) await world.host.dispose(); rmSync(root, { recursive: true, force: true }); });

/** The two tool sets that live outside electron/safety, on a fake job and a fake recorder. */
function otherTools(): AgentToolDefinition<any, any>[] {
  let job: { state: string } | null = null, on = false;
  const view = () => job && { id: 'job', sourceId: A, sourceName: '阿棠', target: 'en', state: job.state, steps: [], startedAt: 0, cancellable: true };
  const service = { get running() { return job?.state === 'running'; }, view,
    preview: async () => ({ source: { id: A, name: '阿棠', language: 'zh-CN' }, target: 'en', names: [{ id: 'her-name', label: '她的名字', text: '阿棠' }], counts: {}, copied: [], notCopied: [], voice: '', settings: { carried: [], off: [] }, calls: 1, cost: '', persona: '' }),
    checkExtra: async () => [], start: async () => { job = { state: 'running' }; return view(); }, cancel: () => { job!.state = 'cancelled'; return true; } };
  const keep = { available: true, view: () => ({ on, days: 7, sentences: 0, bytes: 0, capped: false, capBytes: 1 }), setOn: async (value: boolean) => { on = value; return keep.view(); } };
  return [...createConversionTools(() => service as never), voiceKeepChannelTool(() => keep as never).tool];
}
let made = 0;
const open = async (tweak?: Tweak) => { const world = await truthWorld(path.join(root, String(made++)), tweak, otherTools); hosts.push(world); return world; };

/** What there is to read, all of it: a call that changes nothing leaves this as it was. */
const everything = (world: TruthWorld) => JSON.stringify({ ...world.state, interconnect: undefined });
const voices = (world: TruthWorld) => world.state.cards.cards.map(card => (card as { voice?: unknown }).voice ?? null);

interface Changes {
  args: Record<string, unknown>; tweak?: Tweak; first?: (world: TruthWorld) => unknown;
  /** Read back, never taken from the answer of the call. */
  read(world: TruthWorld): unknown;
  to: unknown;
  /** 'back': an undo is offered and reads as before. Anything else: why there is none (it must really offer none). */
  undo: 'back' | { none: string };
  /** The same call again changes nothing, so the way back stays; or why a second one is a new act. */
  again?: { act: string };
}
/** Only looks, shows or plays: nothing readable changes and the undo of the change before it stays. */
interface Looks { looks: true; args: Record<string, unknown>; tweak?: Tweak; first?: (world: TruthWorld) => unknown }
const cards = (world: TruthWorld) => world.state.cards.cards.map(card => card.id);
const linked = (id: string) => (world: TruthWorld) => world.card(id)?.modelName ?? null;
const CONVERSION = { characterId: A, language: 'en', names: [{ id: 'her-name', to: 'Tang' }] };

const TABLE: Record<string, readonly (Changes | Looks)[]> = {
  activate_character: [{ args: { id: B }, read: world => world.state.cards.activeId, to: B, undo: 'back' }, { looks: true, args: { id: A } }],
  set_read_aloud: [{ args: { state: 'off' }, read: world => world.state.settings.voice.enabled, to: false, undo: 'back' }],
  set_setting: [], // every setting has its own rows below
  play_preview: [{ looks: true, args: { kind: 'shy' } }],
  try_model_capability: [{ looks: true, args: { id: 'blush' } }],
  play_her_action: [{ looks: true, args: { action: 'wave' } }],
  open_control_page: [{ looks: true, args: { page: 'fish-key' } }, { looks: true, args: { item: 'character_delete', character: B } }],
  voice_preview: [{ looks: true, args: {} }, { looks: true, args: {}, tweak: 'paid-bailian' }],
  set_model_capability: [{ args: { id: 'blush', value: 'off' }, read: world => world.state.capabilityChoices.blush ?? null, to: 'off', undo: 'back' }],
  set_reaction_dispositions: [
    { args: { shy: 30, lively: 80 }, read: world => world.bridge.reactionDispositions!(), to: (now: any) => now.stored && now.values.shy === 30 && now.values.lively === 80, undo: 'back' },
    { looks: true, args: { reset: true } }],
  show_pet: [{ args: {}, first: world => { world.state.settings.pet.visible = false; }, read: world => world.state.settings.pet.visible, to: true, undo: 'back' }, { looks: true, args: {}, first: world => world.bridge.setPetVisible(true, () => {}) }], // no-pet-ok: the tool, the setting and the bridge call by their own names
  set_voice_style: [
    { args: { provider: 'system' }, first: world => { world.card(A).voice = { provider: 'instrument', voiceId: '' }; }, read: world => [world.reads(), voices(world)], to: ([reads]: any) => reads.provider === 'system', undo: 'back' },
    { args: { voice: 'longxiaochun_v2' }, tweak: 'paid-bailian', first: world => { world.card(A).voice = { provider: 'bailian', voiceId: 'longanlingxin_v3.1' }; }, read: world => [world.reads(), voices(world)], to: ([reads]: any) => reads.provider === 'bailian' && reads.voice === 'longxiaochun_v2', undo: 'back' },
    { args: { rate: 1.3 }, tweak: 'paid-fish', first: world => { world.card(A).voice = { provider: 'fish', voiceId: 'mine' }; }, read: world => [world.reads(), voices(world)], to: ([reads]: any) => reads.rate === 1.3 && reads.fishVoiceId === 'mine', undo: 'back' },
    { args: { voiceId: 'other', actingStyle: '轻一点', rate: 1.1 }, tweak: 'paid-fish', first: world => { world.card(A).voice = { provider: 'fish', voiceId: 'mine' }; }, read: world => [world.reads(), voices(world), world.state.settings.tts!.styleBindings], to: ([reads]: any) => reads.fishVoiceId === 'other' && reads.rate === 1.1, undo: 'back' },
    { args: { provider: 'system' }, tweak: 'paid-fish', first: world => { world.card(A).voice = { provider: 'fish', voiceId: 'mine' }; }, read: world => world.reads().provider, to: 'system', undo: { none: 'back to a paid voice is the user’s own click' } }],
  set_character_voice: [
    { args: { id: B, provider: 'system' }, first: world => { world.card(B).voice = { provider: 'instrument', voiceId: '', instrument: 'hum' }; }, read: world => [world.reads(B), world.card(B).voice?.provider], to: ([reads]: any) => reads.provider === 'system', undo: 'back' },
    { args: { id: A, provider: 'fish', voiceId: 'mine' }, tweak: 'paid-fish', first: world => { world.card(A).voice = { provider: 'system', voiceId: '' }; }, read: world => [world.reads().provider, world.reads().fishVoiceId], to: ['fish', 'mine'], undo: 'back' },
    { args: { id: A, provider: 'instrument' }, tweak: 'paid-fish', first: world => { world.card(A).voice = { provider: 'fish', voiceId: 'mine' }; }, read: world => world.reads().provider, to: 'instrument', undo: { none: 'back to a paid voice is the user’s own click' } }],
  set_perception: [
    ...(['camera', 'camera_images', 'camera_pose', 'face_check', 'screen', 'microphone', 'system_audio'] as const).map((kind): Changes => ({ args: { kind, state: 'on' }, tweak: 'asr-installed', read: world => world.state.perception,
      to: (now: any) => ({ camera: now.camera, camera_images: now.cameraImages, camera_pose: now.cameraPose, face_check: now.faceCheck, screen: now.screen, microphone: now.microphone, system_audio: now.systemAudio.music })[kind] === true, undo: 'back' })),
    { args: { kind: 'camera', state: 'off' }, tweak: 'senses-on', read: world => world.state.perception.camera, to: false, undo: { none: 'opening a sense again takes the user’s words' } }],
  import_character_card: [{ args: { path: 'C:\\cards\\new.json' }, read: cards, to: [A, B, NEW_CARD], undo: { none: 'a new card is taken away with delete_character' }, again: { act: 'imports it again' } }],
  update_character_card: [{ args: { id: A, path: 'C:\\cards\\renamed.json' }, read: world => world.card(A).name, to: '阿棠二号', undo: { none: 'the old text is not kept by the channel' }, again: { act: 'the file is written again' } }],
  load_model: [{ args: { path: 'C:\\models\\other\\other.pmx' }, read: world => world.state.settings.model?.path, to: 'C:\\models\\other\\other.pmx', undo: 'back' }],
  use_bundled_model: [{ args: {}, read: world => world.state.settings.model?.path, to: 'C:\\app\\gene\\gene.pmx', undo: 'back' }],
  bind_current_model_to_character: [{ args: { id: B }, first: world => { delete world.card(B).modelName; }, read: linked(B), to: (now: unknown) => !!now, undo: { none: 'unbind_character_model takes it off' }, again: { act: 'written again' } }],
  unbind_character_model: [{ args: { id: A }, first: world => { world.card(A).modelName = world.state.settings.model!.name; }, read: linked(A), to: null, undo: 'back', again: { act: 'refused: nothing is linked' } }],
  create_character_for_current_model: [{ args: {}, first: world => { for (const id of [A, B]) delete world.card(id).modelName; }, read: cards, to: [A, B, NEW_CARD], undo: { none: 'a new card is taken away with delete_character' }, again: { act: 'another card' } }],
  delete_memories: [{ args: { id: A, parts: ['chat'] }, read: world => world.state.recycle.length, to: 2, undo: 'back', again: { act: 'what is there by then' } }],
  restore_memories: [{ args: { entryId: ENTRY }, read: world => world.state.recycle.length, to: 0, undo: { none: 'delete_memories, with the user’s words' }, again: { act: 'refused: it is no longer in the bin' } }],
  delete_character: [{ args: { id: B }, read: cards, to: [A], undo: 'back', again: { act: 'refused: she is gone' } }],
  clear_song_memory: [{ args: {}, read: world => world.state.songs, to: 0, undo: 'back' }],
  recover_pet: [{ args: {}, read: world => world.ops.filter(op => (op as { op: string }).op === 'recoverPet').length, to: 1, undo: { none: 'it only brings her back into view' }, again: { act: 'recovers again' } }], // no-pet-ok: the tool and the bridge call by their own names
  convert_character_language: [{ args: CONVERSION, read: async world => (await world.call('get_character_conversion')).result.state, to: 'running', undo: { none: 'cancel_character_conversion stops it' }, again: { act: 'refused: one is running' } }],
  cancel_character_conversion: [{ args: {}, first: world => world.call('convert_character_language', CONVERSION), read: async world => (await world.call('get_character_conversion')).result.state, to: 'cancelled', undo: { none: 'it is started again with the user’s words' } }, { looks: true, args: {} }],
  voice_keep: [{ args: { on: true }, read: async world => (await world.call('voice_keep')).result.on, to: true, undo: { none: 'keeping her voice is closed with on:false' } }, { looks: true, args: {} }],
  undo_last_action: [{ args: {}, first: world => world.call('set_read_aloud', { state: 'off' }), read: world => world.state.settings.voice.enabled, to: true, undo: { none: 'it is the undo' }, again: { act: 'refused: nothing is left' } }],
  set_interconnect: [{ looks: true, args: { state: 'on' } }], // off closes the channel itself: tests/three-way-interconnect.test.ts reads that back
};

test('every tool of the channel that can change something is in the table', async () => {
  const world = await open(), listed = AGENT_TOOLS.filter(tool => tool.tier !== 'read').map(tool => tool.name);
  const made = (await import('../electron/safety/agent-channel/app-tools')).createAppTools(world.bridge, world.options).concat(otherTools()).filter(tool => tool.tier !== 'read').map(tool => tool.name);
  assert.deepEqual([...new Set([...listed, ...made])].filter(name => !Object.hasOwn(TABLE, name)), [], 'add the new tool to TABLE: how its change is read back, and what its undo is');
  assert.deepEqual(Object.keys(TABLE).filter(name => !listed.includes(name) && !made.includes(name)), [], 'gone from the channel');
});

const matches = (now: unknown, to: unknown): boolean => typeof to === 'function' ? !!(to as (value: unknown) => unknown)(now) : JSON.stringify(now) === JSON.stringify(to);
const copy = (value: unknown) => JSON.stringify(value);

async function changes(name: string, row: Changes): Promise<void> {
  const world = await open(row.tweak), what = `${name} ${JSON.stringify(row.args)}`;
  await row.first?.(world);
  const before = copy(await row.read(world));
  assert.ok(!matches(JSON.parse(before), row.to), `${what}: the row starts from another value`);
  const done = await world.call(name, row.args);
  assert.ok(done.ok, `${what}: ${JSON.stringify(done.error)}`);
  const now = await row.read(world);
  assert.ok(matches(now, row.to), `${what}: said it worked, reads ${JSON.stringify(now)}`);
  if (row.undo !== 'back') { assert.equal(world.undoLabel(), null, `${what}: no way back (${row.undo.none})`); return; }
  const label = world.undoLabel();
  assert.ok(label, `${what}: a way back is offered`);
  if (!row.again) {
    assert.ok((await world.call(name, row.args)).ok, `${what}, again`);
    assert.equal(world.undoLabel(), label, `${what}: the same again changes nothing and keeps the way back`);
  }
  const undone = await world.call('undo_last_action');
  assert.ok(undone.ok, `${what}: ${JSON.stringify(undone.error)}`);
  assert.equal(copy(await row.read(world)), before, `${what}: said it was undone`);
}
async function looks(name: string, row: Looks): Promise<void> {
  const world = await open(row.tweak), what = `${name} ${JSON.stringify(row.args)}`, before = world.state.settings.voice.enabled;
  await row.first?.(world);
  assert.ok((await world.call('set_read_aloud', { state: before ? 'off' : 'on' })).ok);
  const label = world.undoLabel(), was = everything(world);
  assert.ok(label);
  const done = await world.call(name, row.args);
  assert.ok(done.ok, `${what}: ${JSON.stringify(done.error)}`);
  assert.equal(everything(world), was, `${what}: changed something after all`);
  assert.equal(world.undoLabel(), label, `${what}: the way back of the change before it is gone`);
  assert.ok((await world.call('undo_last_action')).ok);
  assert.equal(world.state.settings.voice.enabled, before);
}
for (const [name, rows] of Object.entries(TABLE)) if (rows.length) test(`${name}: what it says happened can be read back, and so can the undo`, async () => {
  for (const row of rows) await ('looks' in row ? looks(name, row) : changes(name, row));
});

// ---- set_setting: every setting the channel lists, to every value it takes

/** Settings whose value reads otherwise than what was asked for, or with no way back, and why. */
const STARTS: Partial<Record<AgentSettingId, unknown>> = { pose_sensing: 'downloading', local_asr: 'downloading' }; // a download goes on in the background
const NO_WAY_BACK: Partial<Record<AgentSettingId, string>> = {
  pose_sensing: 'a download is not undone, deleting it is its own request', local_asr: 'the same',
  early_feature: 'a list, not a value: the row is switched again',
};
const valuesOf = (spec: AgentSettingSpec): AgentSettingValue[] => spec.kind === 'number' ? [...new Set([spec.min, spec.max, ...spec.presets.map(preset => preset.value)])] : spec.choices.map(choice => choice.value);
const EARLY: AgentSettingValue = 'smile-eyes:on';

/** What of `was` does not read the same in `now`; a default written out where nothing stood is no difference. */
function notBack(was: unknown, now: unknown, at = ''): string[] {
  if (was && now && typeof was === 'object' && typeof now === 'object') return Object.keys(was).flatMap(key => notBack((was as any)[key], (now as any)[key], `${at}/${key}`));
  return was === now ? [] : [`${at}: ${String(was)} → ${String(now)}`];
}
/** The app a setting is tried in: with what it needs already there (a saved key, the recognizer). */
async function start(spec: AgentSettingSpec, value: AgentSettingValue): Promise<TruthWorld> {
  const world = await open(spec.id === 'local_asr' ? undefined : 'asr-installed'), tts = world.state.settings.tts!;
  if (spec.id === 'voice_provider') Object.assign(tts, value === 'bailian' ? { apiKey: '••••', apiHost: 'https://dashscope.example' } : { fishApiKey: '••••' });
  if (spec.id === 'character_voice_rate') { Object.assign(tts, { fishApiKey: '••••' }); (world.card(world.state.cards.activeId!) as { voice?: unknown }).voice = { provider: 'fish', voiceId: 'a'.repeat(32) }; } // a voice that has a pace of its own
  // Amounts of the user's own, not the ones a feel brings: an undo gives these back too.
  const tools = (world.state.host.physics as unknown as { deform: DeformSettings }).deform.tools as unknown as Record<string, { amount: number }>;
  tools.grab.amount = 0.13; tools.spot.amount = 0.07;
  return world;
}
async function settingRow(spec: AgentSettingSpec, value: AgentSettingValue): Promise<void> {
  const world = await start(spec, value), before = world.setting(spec.id), whole = everything(world), what = `${spec.id} → ${String(value)}`;
  assert.notEqual(before, null, `${what}: the fake app has this setting`);
  if (value === before) return;
  const done = await world.call('set_setting', { id: spec.id, value });
  assert.ok(done.ok, `${what}: ${JSON.stringify(done.error)}`);
  const now = world.setting(spec.id);
  assert.equal(now, spec.id === 'early_feature' ? 'smile-eyes' : STARTS[spec.id] ?? value, `${what}: read back`);
  const label = world.undoLabel(), costs = spec.id === 'recycle_bin_days' ? (value as number) > (before as number) : settingValueNeedsConsent(spec, before as AgentSettingValue);
  if (NO_WAY_BACK[spec.id] || costs) return assert.equal(label, null, `${what}: no way back`);
  assert.ok(label, `${what}: a way back is offered`);
  if (spec.id !== 'realer_emotions' && spec.id !== 'unbound_default_place') { // the same value is a new act for these two (a length of time, the place she stands at)
    assert.ok((await world.call('set_setting', { id: spec.id, value })).ok);
    assert.equal(world.undoLabel(), label, `${what}: again changes nothing`);
  }
  assert.ok((await world.call('undo_last_action')).ok, what);
  assert.equal(world.setting(spec.id), before, `${what}: undone`);
  assert.deepEqual(notBack(JSON.parse(whole), JSON.parse(everything(world))), [], `${what}: and everything it moved along with it`);
  assert.equal(world.undoLabel(), null, 'once');
  // And the other way: the setting is on by the user's own hand, the channel turns it back.
  const there = await start(spec, value);
  assert.ok((await there.call('set_setting', { id: spec.id, value })).ok);
  assert.ok((await there.call('set_setting', { id: spec.id, value: before })).ok, `${what} and back`);
  assert.equal(there.setting(spec.id), before);
  if (settingValueNeedsConsent(spec, value) && spec.id !== 'recycle_bin_days') assert.equal(there.undoLabel(), null, `${what}: turning it on again would take the user's words, so 撤回 does not`);
}
for (const spec of AGENT_SETTINGS) test(`set_setting ${spec.id}: read back after the change and after the undo`, async () => {
  for (const value of spec.id === 'early_feature' ? [EARLY] : valuesOf(spec)) await settingRow(spec, value);
});
