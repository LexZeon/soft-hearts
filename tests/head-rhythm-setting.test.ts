/**
 * I-269 「待着时头动得多少」: what the host stores and hands out (docs/claude/2026-11-30-i269-head-rhythm-plan.md): four values, checked; nothing
 * chosen is off on the stable channel and the middle everywhere else; a saved choice wins; a window that sends its whole form back never
 * turns "not chosen" into a choice. And how absorbed the user is, which the rhythm reads, as a tenth and nothing else.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { HEAD_RHYTHM_LEVELS, headRhythmLevel, type AppSettings } from '../shared/foundation/settings';
import { headRhythmDefault } from '../shared/foundation/channel-defaults';
import { headRhythmOf, savedHeadRhythm, setHeadRhythmChannel } from '../electron/foundation/head-rhythm';
import { SettingsStore, publicSettings, validateSettings, validateSettingsSave } from '../electron/settings';
import { unboundSource } from '../electron/unbound/source';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { AGENT_SETTINGS } from '../shared/safety/agent-channel';
import { capability } from '../shared/settings/capabilities';
import { WindowHeadRhythm } from '../src/unbound/window-mode/window-head-rhythm';

const base = (): AppSettings => structuredClone(DEFAULT_SETTINGS);
const onChannel = <T>(channel: 'stable' | 'development' | '', run: () => T): T => { setHeadRhythmChannel(channel); try { return run(); } finally { setHeadRhythmChannel(''); } };

test('nothing chosen: off on the stable channel, the middle in development and source runs; a saved choice wins everywhere', () => {
  assert.deepEqual([headRhythmDefault('stable'), headRhythmDefault('development'), headRhythmDefault(''), headRhythmDefault(null)], ['off', 'mid', 'mid', 'mid']);
  for (const channel of ['stable', 'development', ''] as const) onChannel(channel, () => {
    assert.equal(headRhythmOf(base()), headRhythmDefault(channel));
    assert.equal(publicSettings(base()).headRhythm, headRhythmDefault(channel), 'the windows are handed what is in force');
    for (const level of HEAD_RHYTHM_LEVELS) assert.equal(publicSettings({ ...base(), headRhythm: level }).headRhythm, level);
    for (const junk of ['loud', 1, null, {}, '']) assert.equal(headRhythmOf({ headRhythm: junk as never }), headRhythmDefault(channel));
  });
});

test('the host checks it: only the four values; anything else from a file is "not chosen"', () => {
  for (const level of HEAD_RHYTHM_LEVELS) assert.equal(validateSettings({ ...base(), headRhythm: level }, base()).headRhythm, level);
  for (const junk of ['loud', 2, true, null, { mid: 1 }, undefined, 'MID']) assert.equal('headRhythm' in validateSettings({ ...base(), headRhythm: junk }, base()), false, String(junk));
  assert.equal(headRhythmLevel('mid'), 'mid'); assert.equal(headRhythmLevel(['mid']), null);
});

test('a save: the default the window was shown stays "not chosen"; a real choice is kept; a malformed one keeps the stored one', () => {
  for (const channel of ['stable', 'development'] as const) onChannel(channel, () => {
    const stored = base(), shown = publicSettings(stored);
    assert.equal(validateSettingsSave(shown, stored).headRhythm, undefined, 'the whole form sent back with nothing touched');
    const chosen = channel === 'stable' ? 'high' : 'low';
    const after = validateSettingsSave({ ...shown, headRhythm: chosen }, stored);
    assert.equal(after.headRhythm, chosen);
    // Once chosen, going back to what happens to be the default is a choice too.
    assert.equal(validateSettingsSave({ ...shown, headRhythm: headRhythmDefault(channel) }, after).headRhythm, headRhythmDefault(channel));
    for (const junk of ['loud', 7, null, undefined]) assert.equal(validateSettingsSave({ ...shown, headRhythm: junk }, after).headRhythm, chosen);
  });
  assert.equal(savedHeadRhythm('mid', { headRhythm: 'off' }), 'mid');
});

test('on disk only once chosen, read back, and kept through other saves', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-head-rhythm-'));
  const secret = { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' };
  try {
    const store = new SettingsStore(dir, secret, { register: async () => null } as never), file = path.join(dir, 'settings.json');
    await store.load();
    const shown = await store.save({ ...publicSettings(store.current), pet: { ...store.current.pet, breath: 0.3 } }); // no-pet-ok: the settings field is named pet
    assert.equal(shown.headRhythm, 'mid'); assert.equal('headRhythm' in JSON.parse(await readFile(file, 'utf8')), false);
    await store.save({ ...shown, headRhythm: 'off' });
    assert.equal(JSON.parse(await readFile(file, 'utf8')).headRhythm, 'off');
    const again = new SettingsStore(dir, secret, { register: async () => null } as never);
    await again.load();
    assert.equal(again.current.headRhythm, 'off');
    assert.equal((await again.save({ ...publicSettings(again.current), persona: 'x' })).headRhythm, 'off');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('both modes are handed it: full-screen\'s source, and the layer takes only the four values', () => {
  onChannel('stable', () => { assert.equal(unboundSource(base(), null).headRhythm, 'off'); assert.equal(unboundSource({ ...base(), headRhythm: 'high' }, null).headRhythm, 'high'); });
  onChannel('development', () => assert.equal(unboundSource(base(), null).headRhythm, 'mid'));
  const rhythm = new WindowHeadRhythm();
  assert.equal(rhythm.setting, 'off');
  for (const level of HEAD_RHYTHM_LEVELS) { rhythm.set(level); assert.equal(rhythm.setting, level); }
  for (const junk of [undefined, null, 'loud', 3]) { rhythm.set('high'); rhythm.set(junk); assert.equal(rhythm.setting, 'off'); }
});

test('the internal channel may change it directly (no words, no dialog), and the control it points at is on the page', () => {
  const spec = AGENT_SETTINGS.find(item => item.id === 'head_rhythm')!;
  assert.equal(spec.kind, 'enum'); assert.equal(spec.tier, 'reversible'); assert.equal(spec.confirmWhen, undefined); assert.equal(spec.consent, undefined);
  assert.deepEqual(spec.choices.map(choice => choice.value), [...HEAD_RHYTHM_LEVELS]);
  assert.deepEqual(capability('head_rhythm')?.controls, ['#head-rhythm']);
  assert.ok(spec.chatWords!.some(words => new RegExp(words, 'iu').test('你的头少动一点')) && spec.chatWords!.every(words => !new RegExp(words, 'iu').test('今天头有点疼')));
});

test('how absorbed the user is reaches the stage as a tenth in her own-life view (0 is absent), and only a change is published', () => {
  const changed: string[] = [];
  const host = new HerLifeHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: id => changed.push(id), clock: () => 1_000, random: () => 0.5 });
  const tick = (focus: number | null) => host.tick('c', { now: 1_000, expressions: true, canExpress: true, phase: 'idle', lastInteractionAt: 900, fatigue: 'awake', parameters: DEFAULT_MOOD_PARAMETERS, mood: 'calm',
    localMinute: 700, ...(focus === null ? {} : { busy: { focus, longer: 1 } }) });
  tick(null); assert.equal(host.view('c')!.userFocus, undefined);
  const before = changed.length;
  tick(0.62); assert.equal(host.view('c')!.userFocus, 0.6); assert.equal(changed.length, before + 1);
  tick(0.64); assert.equal(changed.length, before + 1, 'the same tenth: nothing new');
  tick(7); assert.equal(host.view('c')!.userFocus, 1);
  tick(NaN); assert.equal(host.view('c')!.userFocus, undefined);
});
