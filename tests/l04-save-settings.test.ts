// L-04 (docs/claude/2026-11-27-l04-save-settings.md): what a settings save does with a value that is not what it should be.
// Two meanings stay apart on the save path:
// - the user pressed 「清除已存 Key」 (the window sends exactly ""): the key is removed, as before;
// - the page sent something that is not a valid value (a wrong type, a missing field or section): the stored value stays.
// A real settings window always sends the whole form, so a complete form must save exactly as it did before.
// Real modules: SettingsStore with a temporary folder and a made-up secret storage, validateSettingsSave (the save handler's reader),
// validateSettings and the two key resolvers the save steps call. Every key here is made up.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AppSettings } from '../shared/foundation/settings';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { AssetRegistry } from '../electron/foundation/assets';
import { KEY_SENTINEL, publicSettings, resolveVoiceInputKey, SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { validateSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings';
import { resolveTtsKey } from '../electron/voice';

const VOICE_KEY = 'made-up-voice-input-key', BAILIAN_KEY = 'made-up-bailian-key', FISH_KEY = 'made-up-fish-key';
const secrets: SecretStorage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from(`encrypted:${value}`),
  decryptString: bytes => {
    if (!bytes.toString().startsWith('encrypted:')) throw new Error('invalid ciphertext');
    return bytes.toString().slice('encrypted:'.length);
  },
};

type Save = (store: SettingsStore, value: unknown) => Promise<unknown>;
/** The saveSettings handler's own order (electron/wiring/settings-wiring.ts): read the form, the key steps (saveTtsKey, saveVoiceInputKey), persist. */
const handlerSave: Save = async (store, value) => {
  const next = validateSettingsSave(value, store.current);
  if (next.tts) next.tts = resolveTtsKey(next.tts, store.current.tts);
  next.voiceInput = resolveVoiceInputKey(next.voiceInput!, store.current.voiceInput!);
  return store.update(() => next);
};
const storeSave: Save = (store, value) => store.save(value);
const PATHS: [string, Save][] = [['the save handler', handlerSave], ['SettingsStore.save', storeSave]];

/** The user's own settings: everything away from the defaults, all three keys stored. */
function userForm(): AppSettings {
  const form = structuredClone(DEFAULT_SETTINGS);
  form.camera = { ...form.camera, yaw: 12, distance: 42, fov: 40 };
  form.provider = { ...form.provider, model: 'sonnet' };
  form.pet = { ...form.pet, clickThrough: false, followMouse: false, fps: 30, breath: 0.2 }; // no-pet-ok: the settings field is named pet
  form.voice = { ...form.voice, voiceURI: 'user-voice', rate: 1.3, volume: 0.5, pauseTalk: true };
  form.voiceInput = { baseUrl: 'https://user-asr.example/v1', model: 'whisper-large', language: 'en', apiKey: VOICE_KEY, engine: 'compatible' };
  form.tts = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'fish', apiHost: 'https://user-console-host.example', region: 'beijing',
    apiKey: BAILIAN_KEY, fishApiKey: FISH_KEY, fishVoiceId: 'made-up-voice-id' };
  form.agent = { ...form.agent, model: 'sonnet', writable: true };
  form.innerLoop = false;
  form.proactiveTalk = 'less';
  form.selfLook = false;
  return form;
}

async function fixture(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-l04-save-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('soft-hearts-l04-save-'));
    await rm(directory, { recursive: true, force: true });
  });
  const store = new SettingsStore(directory, secrets, new AssetRegistry());
  await store.load();
  await store.save(userForm());
  const file = path.join(directory, 'settings.json');
  assert.deepEqual(keys(store), { voiceInput: VOICE_KEY, bailian: BAILIAN_KEY, fish: FISH_KEY });
  return { store, file, disk: async () => JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown> };
}
const keys = (store: SettingsStore) => ({ voiceInput: store.current.voiceInput?.apiKey, bailian: store.current.tts?.apiKey, fish: store.current.tts?.fishApiKey });
const KEPT = { voiceInput: VOICE_KEY, bailian: BAILIAN_KEY, fish: FISH_KEY };
async function assertCiphertexts(disk: () => Promise<Record<string, unknown>>, present: boolean) {
  const data = await disk();
  for (const field of ['voiceInputApiKeyEncrypted', 'ttsApiKeyEncrypted', 'ttsFishApiKeyEncrypted'])
    assert.equal(typeof data[field] === 'string', present, field);
}
/** The window's view of the stored settings (keys redacted), as the settings page holds it. */
const windowForm = (store: SettingsStore) => publicSettings(store.current) as unknown as Record<string, any>;
const BAD_VALUES: unknown[] = [12345, {}, null, true, ['x']];

for (const [name, save] of PATHS) {
  test(`L-04 F1 (${name}): a wrong-typed key field keeps the stored key`, async t => {
    for (const bad of BAD_VALUES) {
      const { store, disk } = await fixture(t);
      const form = windowForm(store);
      form.voiceInput.apiKey = bad; form.tts.apiKey = bad; form.tts.fishApiKey = bad;
      await save(store, form);
      assert.deepEqual(keys(store), KEPT, `apiKey: ${JSON.stringify(bad)}`);
      await assertCiphertexts(disk, true);
    }
  });

  test(`L-04 F1 (${name}): a missing key field keeps the stored key`, async t => {
    const { store, disk } = await fixture(t);
    const form = windowForm(store);
    delete form.voiceInput.apiKey; delete form.tts.apiKey; delete form.tts.fishApiKey;
    await save(store, form);
    assert.deepEqual(keys(store), KEPT);
    await assertCiphertexts(disk, true);
  });

  test(`L-04 F1 (${name}): a voice input or voice section that is not an object keeps the section and its keys`, async t => {
    for (const bad of [5, 'x', null, [], undefined]) {
      const { store, disk } = await fixture(t);
      const before = structuredClone(store.current);
      const form = windowForm(store);
      form.voiceInput = bad; form.tts = bad;
      await save(store, form);
      assert.deepEqual(keys(store), KEPT, `section: ${JSON.stringify(bad)}`);
      assert.deepEqual(store.current.voiceInput, before.voiceInput);
      assert.deepEqual(store.current.tts, before.tts);
      await assertCiphertexts(disk, true);
    }
  });

  test(`L-04 control (${name}): the clear button's "" still clears, a typed key replaces, the redacted value keeps`, async t => {
    {
      const { store, disk } = await fixture(t);
      const form = windowForm(store);
      form.voiceInput.apiKey = ''; form.tts.apiKey = ''; form.tts.fishApiKey = '';
      await save(store, form);
      assert.deepEqual(keys(store), { voiceInput: '', bailian: '', fish: '' });
      await assertCiphertexts(disk, false);
    }
    {
      const { store } = await fixture(t);
      const form = windowForm(store);
      form.voiceInput.apiKey = 'made-up-new-voice'; form.tts.apiKey = 'made-up-new-bailian'; form.tts.fishApiKey = 'made-up-new-fish';
      await save(store, form);
      assert.deepEqual(keys(store), { voiceInput: 'made-up-new-voice', bailian: 'made-up-new-bailian', fish: 'made-up-new-fish' });
    }
    {
      const { store } = await fixture(t);
      const form = windowForm(store);
      assert.equal(form.voiceInput.apiKey, KEY_SENTINEL);
      await save(store, form);
      assert.deepEqual(keys(store), KEPT);
    }
    {
      // Unchanged rules: a key does not follow its service to another address (the redacted value then means "none").
      const { store } = await fixture(t);
      const form = windowForm(store);
      form.voiceInput.baseUrl = 'https://other-asr.example/v1'; form.tts.apiHost = 'https://other-console-host.example';
      await save(store, form);
      assert.deepEqual(keys(store), { voiceInput: '', bailian: '', fish: FISH_KEY });
    }
    {
      // The same rule holds for a malformed key sent with another address: it never carries the old key there.
      const { store } = await fixture(t);
      const form = windowForm(store);
      form.voiceInput.baseUrl = 'https://other-asr.example/v1'; form.voiceInput.apiKey = 7;
      form.tts.apiHost = 'https://other-console-host.example'; form.tts.apiKey = 7;
      await save(store, form);
      assert.deepEqual(keys(store), { voiceInput: '', bailian: '', fish: FISH_KEY });
    }
  });

  test(`L-04 F2 (${name}): an empty form changes nothing`, async t => {
    const { store, file } = await fixture(t);
    const before = structuredClone(store.current), bytes = await readFile(file, 'utf8');
    await save(store, {});
    assert.deepEqual(store.current, before);
    assert.equal(await readFile(file, 'utf8'), bytes);
  });

  test(`L-04 F2 (${name}): a missing or wrong-typed section or switch keeps the stored one; the rest of the form still applies`, async t => {
    const cases: [string, unknown][] = [];
    for (const field of ['camera', 'provider', 'pet', 'voice', 'agent']) for (const bad of [undefined, 5, null, [], 'x']) cases.push([field, bad]); // no-pet-ok: the settings field is named pet
    for (const field of ['innerLoop', 'selfLook']) for (const bad of [undefined, 'false', 0, null]) cases.push([field, bad]);
    for (const bad of [undefined, 'LESS', 3, null]) cases.push(['proactiveTalk', bad]);
    for (const bad of [undefined, 5, null]) cases.push(['persona', bad]);
    for (const [field, bad] of cases) {
      const { store } = await fixture(t);
      const before = structuredClone(store.current) as unknown as Record<string, unknown>;
      const form = windowForm(store);
      if (bad === undefined) delete form[field]; else form[field] = bad;
      form.camera = field === 'camera' ? form.camera : { ...form.camera, yaw: -20 };
      await save(store, form);
      const after = store.current as unknown as Record<string, unknown>;
      assert.deepEqual(after[field], before[field], `${field}: ${JSON.stringify(bad)}`);
      if (field !== 'camera') assert.equal(store.current.camera.yaw, -20, `${field}: the rest of the form applies`);
      assert.deepEqual(keys(store), KEPT);
    }
  });

  test(`L-04 (${name}): a form that is not an object is refused as before and nothing is written`, async t => {
    for (const bad of [null, 5, 'x', []]) {
      const { store, file } = await fixture(t);
      const before = structuredClone(store.current), bytes = await readFile(file, 'utf8');
      await assert.rejects(save(store, bad), /设置格式不正确/);
      assert.deepEqual(store.current, before);
      assert.equal(await readFile(file, 'utf8'), bytes);
    }
  });

  test(`L-04 (${name}): the full form a settings window sends saves exactly as before, twice in a row`, async t => {
    const { store, file } = await fixture(t);
    const form = windowForm(store);
    form.camera.yaw = 33; form.voice.voiceURI = 'another-voice'; form.pet.fps = 60; // no-pet-ok: the settings field is named pet
    await save(store, structuredClone(form));
    const first = structuredClone(store.current), bytes = await readFile(file, 'utf8');
    assert.equal(first.camera.yaw, 33); assert.equal(first.voice.voiceURI, 'another-voice'); assert.equal(first.pet.fps, 60); // no-pet-ok: the settings field is named pet
    await save(store, structuredClone(form));
    assert.deepEqual(store.current, first);
    assert.equal(await readFile(file, 'utf8'), bytes);
    assert.deepEqual(keys(store), KEPT);
  });
}

test('L-04: for every complete form a window can send, the save reader gives what validateSettings gave', async t => {
  const { store } = await fixture(t);
  const base = windowForm(store);
  const variants: Record<string, any>[] = [base, structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, any>];
  const add = (change: (form: Record<string, any>) => void) => { const form = structuredClone(base); change(form); variants.push(form); };
  add(form => { delete form.tts; });
  add(form => { delete form.voice.pauseTalk; form.voice.firstChunk = 'comma'; });
  add(form => { form.crisisRegion = 'TW'; form.model = null; form.motion = null; });
  add(form => { form.voiceInput.apiKey = ''; form.tts.apiKey = ''; form.tts.fishApiKey = ''; });
  add(form => { form.voiceInput.apiKey = 'made-up-typed'; form.tts.apiKey = 'made-up-typed'; form.tts.fishApiKey = 'made-up-typed'; });
  add(form => { form.camera.yaw = 999; form.pet.breath = -1; form.voice.rate = 'fast'; }); // out-of-range inside a section: as before (clamped or default); no-pet-ok: the settings field is named pet
  add(form => { form.pet = { ...form.pet, scale: 1.5 }; delete form.pet.size; form.selfLook = true; form.proactiveTalk = 'more'; form.innerLoop = true; }); // no-pet-ok: the settings field is named pet
  for (const [index, form] of variants.entries())
    // I-269: 「待着时头动得多少」 is the one exception: the default a window was shown stays "not chosen" (tests/head-rhythm-setting.test.ts).
    assert.deepEqual(validateSettingsSave(structuredClone(form), store.current), validateSettings({ ...structuredClone(form), headRhythm: undefined }, store.current), `variant ${index}`);
});

test('L-04: the save reader leaves the form it was given as it was', async t => {
  const { store } = await fixture(t);
  const form = windowForm(store);
  delete form.camera; form.voiceInput.apiKey = 5;
  const copy = structuredClone(form);
  validateSettingsSave(form, store.current);
  assert.deepEqual(form, copy);
});
