// c638-7 and c638-14 (docs/claude/2026-12-24-audit-c637-638-settings.md): a whole-settings save changes what its sender changed, and nothing
// else; a field a sender does not send keeps the stored value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { publicSettings, KEY_SENTINEL, SETTINGS_KNOWN_FIELDS, SettingsStore } from '../electron/settings/settings';
import { validateSettingsSave } from '../electron/settings/save-form';
import { AssetRegistry } from '../electron/foundation/assets';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { mergeSettings } from '../src/settings/settings-merge';
import { equalValue, mergeChanges } from '../shared/settings/merge-changes';
import { callHangUpValues } from '../shared/foundation/call-hang-up';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import type { AppSettings, AssetRef } from '../shared/foundation/settings';
import { wiringRegistration } from './helpers/wiring-source';

const asset = (name: string): AssetRef => ({ path: `D:\\homes\\one\\${name}`, name, url: `mmd-asset://${'a'.repeat(32)}/${name}` });
/** Every user-owned top-level field with a value that is not its default. */
function chosen(): AppSettings {
  return { ...structuredClone(DEFAULT_SETTINGS), model: asset('a.pmx'), motion: asset('a.vmd'), motionLayers: { gesture: asset('g.vmd'), expression: null },
    camera: { ...DEFAULT_SETTINGS.camera, yaw: 33 }, provider: { ...DEFAULT_SETTINGS.provider, memoryModel: 'haiku' }, persona: 'a made-up persona',
    pet: { ...DEFAULT_SETTINGS.pet, clickThrough: false, followMouse: !DEFAULT_SETTINGS.pet.followMouse, breath: 0.4, fps: 24 }, // no-pet-ok: the settings field is named pet
    voice: { ...DEFAULT_SETTINGS.voice, volume: 0.3 }, voiceInput: { ...DEFAULT_SETTINGS.voiceInput!, apiKey: 'made-up-1' },
    tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', apiKey: 'made-up-2', fishApiKey: 'made-up-3', fishVoiceId: 'voice-1' },
    agent: { ...DEFAULT_SETTINGS.agent, workingDirectory: 'D:\\homes\\one\\work' },
    innerLoop: !DEFAULT_SETTINGS.innerLoop, selfLook: !DEFAULT_SETTINGS.selfLook, smileEyesOnReturn: true, easyStand: false, waitForAnswer: true,
    experienceJournal: !DEFAULT_SETTINGS.experienceJournal, callHangUpMin: callHangUpValues().at(-1)!, callEarlyThink: true, proactiveTalk: 'less', crisisRegion: 'TW', appearance: 'dark', headRhythm: 'high' };
}

test('an older form changes only its own edit, whatever moved meanwhile', () => {
  const start = chosen(), seen = publicSettings(start), form = structuredClone(seen);
  form.camera.yaw = 12; form.voice.rate = 1.2;
  const latest = structuredClone(start);
  latest.pet.clickThrough = true; latest.pet.breath = 0.6; latest.voice.volume = 0.9; latest.appearance = 'light'; latest.motion = asset('new.vmd'); latest.crisisRegion = 'US'; // no-pet-ok: the settings field
  const next = validateSettingsSave(form, latest, seen);
  const expected = publicSettings({ ...latest, camera: { ...latest.camera, yaw: 12 }, voice: { ...latest.voice, rate: 1.2 } }) as unknown as Record<string, unknown>;
  const got = next as unknown as Record<string, unknown>; // its keys are still the redacted value: the save steps resolve them
  assert.deepEqual(Object.keys({ ...expected, ...got }).filter(field => !equalValue(got[field], expected[field])), []);
});

test('what the sender did change counts, also back to a default, to nothing, and in the keys', () => {
  const start = chosen(), seen = publicSettings(start), form = structuredClone(seen);
  form.motion = null; form.voice.volume = 1; form.voiceInput!.apiKey = ''; form.tts!.apiKey = 'made-up-9'; form.crisisRegion = 'auto'; form.appearance = 'system';
  const next = validateSettingsSave(form, start, seen);
  assert.equal(next.motion, null); assert.equal(next.voice.volume, 1); assert.equal(next.crisisRegion, undefined); assert.equal(next.appearance, 'system');
  assert.deepEqual([next.voiceInput!.apiKey === '', next.tts!.apiKey === 'made-up-9', next.tts!.fishApiKey === KEY_SENTINEL], [true, true, true]);
});

test('without the settings it was made from (an older sender) the whole form counts, as before', () => {
  const start = chosen(), form = publicSettings({ ...start, voice: { ...start.voice, volume: 0.5 } });
  for (const seen of [undefined, null, 'x', []]) assert.equal(validateSettingsSave(form, start, seen).voice.volume, 0.5);
});

test('every field a form leaves out keeps the stored value (a field added later turns this red)', () => {
  // Where her keys live, what the host owns, and what is read once: no window sends them (tests/c517-settings-host-records.test.ts lists them).
  const notSent = new Set(['version', 'instrumentVoiceMigration', 'cardVoiceChoices', 'apiKeyEncrypted', 'voiceInputApiKeyEncrypted', 'ttsApiKeyEncrypted', 'ttsFishApiKeyEncrypted', 'systemPrompt']);
  const start = chosen(), whole = publicSettings(start) as unknown as Record<string, unknown>;
  const fields = Object.keys(SETTINGS_KNOWN_FIELDS).filter(field => !notSent.has(field));
  assert.deepEqual(fields.filter(field => whole[field] === undefined), [], 'give the new field a value in chosen()');
  const lost = fields.filter(field => {
    const form = { ...whole }; delete form[field];
    const next = publicSettings(validateSettingsSave(form, start)) as unknown as Record<string, unknown>;
    return !equalValue(next[field], whole[field]);
  });
  assert.deepEqual(lost, []);
});

test('the window keeps an edit the host does not know of yet, in a field the host leaves out too', () => {
  const seen = publicSettings({ ...chosen(), crisisRegion: undefined, voice: { ...DEFAULT_SETTINGS.voice } });
  const draft = structuredClone(seen); draft.crisisRegion = 'TW'; draft.voice.pauseTalk = true;
  const next = structuredClone(seen); next.pet.breath = 0.5; // no-pet-ok: the settings field
  const merged = mergeSettings(seen, draft, next);
  assert.deepEqual([merged.crisisRegion, merged.voice.pauseTalk, merged.pet.breath], ['TW', true, 0.5]); // no-pet-ok: the settings field
});

test('voices kept per character and model are merged one by one and stay a list; a picked file is one value', () => {
  const row = (characterId: string, voice: string) => ({ characterId, modelPath: 'D:\\homes\\one\\a.pmx', voice });
  const seen = [row('a', '1'), row('b', '1')], draft = [row('a', '2'), row('b', '1')], latest = [row('a', '1'), row('b', '3'), row('c', '1')];
  assert.deepEqual(mergeChanges(seen, draft, latest), [row('a', '2'), row('b', '3'), row('c', '1')]);
  assert.deepEqual(mergeChanges(seen, [row('b', '1')], latest), [row('b', '3'), row('c', '1')], 'one taken away');
  assert.deepEqual(mergeChanges([1, 2], [1], [1, 2, 3]), [1], 'any other list is one value');
  const same = { ...asset('a.pmx') }, moved = { ...same, url: `mmd-asset://${'b'.repeat(32)}/a.pmx` };
  const picked = asset('b.pmx');
  assert.deepEqual(mergeChanges(same, picked, moved), picked, 'the address belongs to the file picked');
  const before = structuredClone([seen, draft, latest]); mergeChanges(seen, draft, latest); assert.deepEqual([seen, draft, latest], before, 'nothing given is changed');
});

test('the actual saveSettings handler: what changed while the form waited its turn stays, next to the form\'s own edit', async () => {
  const store = { current: chosen(), update: async (change: (current: AppSettings) => AppSettings) => { store.current = change(store.current); return publicSettings(store.current); } };
  const heard = publicSettings(store.current), form = structuredClone(heard); form.camera.yaw = 12;
  let handler!: (...args: unknown[]) => Promise<unknown>, queue = Promise.resolve() as Promise<unknown>, release!: () => void;
  const mutate = (run: () => Promise<unknown>) => { const result = queue.then(run); queue = result.catch(() => {}); return result; };
  const js = ts.transpileModule(wiringRegistration('saveSettings'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  runInNewContext(js, { host: (_name: string, run: typeof handler) => { handler = run; }, mutate, store, validateSettingsSave, publicSettings, savePrepare: [], saveApplied: [], fitSettingsScale: (value: unknown) => value,
    saveWrites: { begin() {}, settle: async () => {} }, needs: { appJournal: {}, journalCharacterId: () => null }, noteClickThrough() {}, activateUserProfile: async () => {} });
  void mutate(() => new Promise<void>(resolve => { release = resolve; })); // another write is under way
  void mutate(async () => { const now = structuredClone(store.current); now.pet.clickThrough = true; now.pet.breath = 0.1; now.voice.volume = 0.9; store.current = now; }); // no-pet-ok: the settings field
  const saved = handler(form, undefined, heard);
  await Promise.resolve(); release(); await saved;
  const { camera, voice, pet: body } = store.current; // no-pet-ok: the settings field
  assert.deepEqual([camera.yaw, voice.volume, body.clickThrough, body.breath], [12, 0.9, true, 0.1]);
});

/** The saveSettings handler as it is written, on a real store whose first write waits until it is let go. */
async function onRealStore(t: test.TestContext, meanwhile: (store: SettingsStore) => Promise<unknown>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-save-order-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let release!: () => void, gate: Promise<void> | null = null;
  const store = new SettingsStore(directory, { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' }, new AssetRegistry(),
    async (file, data) => { const wait = gate; gate = null; await wait; await atomicWriteFile(file, data); });
  let handler!: (...args: unknown[]) => Promise<any>;
  const js = ts.transpileModule(wiringRegistration('saveSettings'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  runInNewContext(js, { host: (_name: string, run: typeof handler) => { handler = run; }, mutate: (run: () => unknown) => run(), store, validateSettingsSave, publicSettings, savePrepare: [], saveApplied: [],
    fitSettingsScale: (value: unknown) => value, saveWrites: { begin() {}, settle: async () => {} }, needs: { appJournal: {}, journalCharacterId: () => null }, noteClickThrough() {},
    activateUserProfile: () => meanwhile(store) });
  return { store, handler, hold: () => { gate = new Promise<void>(resolve => { release = resolve; }); }, release: () => release() };
}

test('a write still on its way when the form arrives (a window framed, a gesture saved) is not written over', async t => {
  const { store, handler, hold, release } = await onRealStore(t, async () => {});
  const heard = publicSettings(store.current), form = structuredClone(heard); form.voice.rate = 1.2;
  hold();
  const other = store.update(current => ({ ...current, camera: { ...current.camera, yaw: 25 } }));
  const saved = handler(form, undefined, heard);
  await new Promise(resolve => setImmediate(resolve)); release();
  await Promise.all([other, saved]);
  assert.deepEqual([store.current.camera.yaw, store.current.voice.rate], [25, 1.2]);
});

test('the reply of a save is what is stored when it goes out, never older than a change the window has already heard of', async t => {
  const { handler } = await onRealStore(t, store => store.update(current => ({ ...current, camera: { ...current.camera, yaw: 25 } })));
  const heard = publicSettings(structuredClone(DEFAULT_SETTINGS)), form = structuredClone(heard); form.voice.rate = 1.2;
  const reply = await handler(form, undefined, heard);
  assert.deepEqual([reply.camera.yaw, reply.voice.rate], [25, 1.2]);
});

test('the actual save of the settings window hands over what it had last heard from the host, and an edit made meanwhile stays', async () => {
  const text = readFileSync(new URL('../src/wiring/settings-wiring.ts', import.meta.url), 'utf8'), ast = ts.createSourceFile('w.ts', text, ts.ScriptTarget.ES2022, true);
  const save = ast.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'save');
  const send = ast.statements.find((node): node is ts.VariableStatement => ts.isVariableStatement(node) && node.declarationList.declarations[0]?.name.getText(ast) === 'send'); // what save() hands it over with
  assert.ok(save && send);
  let stored = chosen();
  const heard = publicSettings(stored), draft = structuredClone(heard); draft.camera.yaw = 12;
  stored = { ...stored, voice: { ...stored.voice, volume: 0.9 } }; // changed elsewhere; the window has not heard of it yet
  const nothing = () => {};
  const box: Record<string, any> = { structuredClone, settings: draft, hostSettings: heard, saveTimer: 0, saveQueue: Promise.resolve(), clearTimeout: nothing, isPet: false, // no-pet-ok: the window's existing flag
    window: { desktop: { saveSettings: async (form: unknown, _assets: unknown, seen: unknown) => {
      stored = validateSettingsSave(form, stored, seen); box.settings.voice.rate = 1.3; return publicSettings(stored); } } },
    motionAssetBaseline: () => ({}), mergeSettings, memoryConnectionMoved: () => false, memoryPanel: null, clearChat: nothing, projectPetVisibility: nothing, applyStage: nothing, syncForm: nothing, updateSummary: nothing, // no-pet-ok: an existing function name
    notify: (line: string) => { throw new Error(line); } };
  const js = ts.transpileModule(`${send.getText(ast)}\n${save.getText(ast).replace(/^export /u, '')}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  assert.equal(await runInNewContext(`${js}\nsave()`, box), true);
  assert.deepEqual([stored.camera.yaw, stored.voice.volume], [12, 0.9]);
  assert.deepEqual([box.settings.camera.yaw, box.settings.voice.volume, box.settings.voice.rate], [12, 0.9, 1.3], 'the page shows both, with the edit made while it was saving');
});
