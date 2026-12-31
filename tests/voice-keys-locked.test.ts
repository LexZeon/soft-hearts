// c638-5 (docs/claude/2026-12-24-audit-c637-638-settings.md): a voice key the system's secret storage cannot open in this run stays in
// settings.json byte for byte, whatever else is saved. Every key here is made up; a failing comparison says which field, never its value.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SettingsStore, publicSettings, type SecretStorage } from '../electron/settings/settings';
import { AssetRegistry } from '../electron/foundation/assets';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';

const FIELDS = ['voiceInputApiKeyEncrypted', 'ttsApiKeyEncrypted', 'ttsFishApiKeyEncrypted'] as const;
const works: SecretStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(`sealed:${value}`), decryptString: bytes => bytes.toString().slice(7) };
const refused = (): never => { throw new Error('not now'); };
const away: SecretStorage = { isEncryptionAvailable: () => false, encryptString: refused, decryptString: refused };
const otherComputer: SecretStorage = { ...works, decryptString: refused };

type File = Record<string, any>;
/** Which key fields are the same as before; a value is never printed. */
const same = (left: File, right: File): boolean[] => FIELDS.map(field => typeof left[field] === 'string' && left[field] === right[field]);

async function profile(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-locked-keys-')), file = path.join(directory, 'settings.json');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const open = async (secret: SecretStorage, log?: (line: string) => void) => { const store = new SettingsStore(directory, secret, new AssetRegistry(), undefined, log); await store.load(); return store; };
  const read = async (): Promise<File> => JSON.parse(await readFile(file, 'utf8'));
  const writer = await open(works);
  await writer.save({ ...structuredClone(DEFAULT_SETTINGS), voiceInput: { ...DEFAULT_SETTINGS.voiceInput!, apiKey: 'made-up-1' },
    tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', apiKey: 'made-up-2', fishApiKey: 'made-up-3', fishVoiceId: 'voice-1' } });
  return { file, open, read, before: await read() };
}
/** What an open settings page sends: the whole form as it was shown, one thing changed. */
const formOf = (store: SettingsStore) => structuredClone(publicSettings(store.current));

for (const [name, secret] of [['is away', away], ['refuses these bytes', otherComputer]] as const)
  test(`the secret storage ${name}: saving other settings keeps the three ciphertexts, and they open again later`, async t => {
    const p = await profile(t), lines: string[] = [];
    const store = await p.open(secret, line => lines.push(line));
    assert.equal(publicSettings(store.current).voiceInput!.apiKey, '', 'no key is claimed while it cannot be read');
    for (const fps of [24, 30]) { const form = formOf(store); form.pet.fps = fps; await store.save(form); } // no-pet-ok: the settings field
    await store.update(current => ({ ...current, proactiveTalk: 'less' }));
    assert.deepEqual(same(await p.read(), p.before), [true, true, true]);
    assert.equal(FIELDS.some(field => lines.join('\n').includes(p.before[field])), false, 'the log has no ciphertext');
    const later = await p.open(works);
    assert.equal(later.current.voiceInput!.apiKey === 'made-up-1' && later.current.tts!.apiKey === 'made-up-2' && later.current.tts!.fishApiKey === 'made-up-3', true);
    assert.equal(later.current.pet.fps, 30); // no-pet-ok: the settings field
  });

test('a key that cannot be read does not follow its service to another address', async t => {
  const p = await profile(t), store = await p.open(away), form = formOf(store);
  form.voiceInput!.baseUrl = 'https://asr.example/v1'; form.tts!.region = form.tts!.region === 'cn' ? 'intl' : 'cn';
  await store.save(form);
  assert.deepEqual(same(await p.read(), p.before), [false, false, true]);
  const back = formOf(store); back.voiceInput!.baseUrl = DEFAULT_SETTINGS.voiceInput!.baseUrl; await store.save(back);
  assert.equal((await p.read()).voiceInputApiKeyEncrypted, undefined, 'and it does not come back with the old address');
});

test('a key typed over one that cannot be read replaces it, and clearing that leaves none', async t => {
  const p = await profile(t), store = await p.open(otherComputer), form = formOf(store);
  form.tts!.fishApiKey = 'made-up-4'; await store.save(form);
  assert.deepEqual(same(await p.read(), p.before), [true, true, false]);
  const cleared = formOf(store); cleared.tts!.fishApiKey = ''; await store.save(cleared);
  const after = await p.read();
  assert.equal(after.ttsFishApiKeyEncrypted, undefined, 'the older one never returns');
  assert.deepEqual(same(after, p.before), [true, true, false]);
});

test('clearing a key that can be read still removes it; 恢复默认设置 removes also one that cannot', async t => {
  const p = await profile(t), store = await p.open(works), form = formOf(store);
  form.tts!.apiKey = ''; await store.save(form);
  assert.deepEqual(FIELDS.map(field => field in { ...p.before, ...{} }), [true, true, true]);
  assert.equal((await p.read()).ttsApiKeyEncrypted, undefined);
  await writeFile(p.file, JSON.stringify(p.before));
  const locked = await p.open(away);
  await locked.update(() => structuredClone(DEFAULT_SETTINGS), { forgetsLockedKeys: true });
  assert.deepEqual(FIELDS.filter(field => field in locked.current), []);
  const after = await p.read();
  assert.deepEqual(FIELDS.filter(field => field in after), []);
  await locked.update(current => ({ ...current, proactiveTalk: 'less' }));
  const later = await p.read();
  assert.deepEqual(FIELDS.filter(field => field in later), []);
});

test('a save that fails keeps holding the ciphertext', async t => {
  const p = await profile(t);
  let fail = true;
  const store = new SettingsStore(path.dirname(p.file), away, new AssetRegistry(), async (file, data) => { if (fail) throw new Error('disk'); await writeFile(file, data as string); });
  await store.load();
  await assert.rejects(store.update(() => structuredClone(DEFAULT_SETTINGS), { forgetsLockedKeys: true }), /disk/);
  fail = false;
  const form = formOf(store); form.pet.fps = 24; await store.save(form); // no-pet-ok: the settings field
  assert.deepEqual(same(await p.read(), p.before), [true, true, true]);
});
