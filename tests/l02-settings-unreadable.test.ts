// L-02 #2 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): a settings.json that is there but
// cannot be read is not "no settings". Before, the store quietly used the defaults and the next save wrote them over the only copy:
// the model path, the persona, where her memory is filed and the encrypted keys were gone. Now the bytes are set aside under a new
// name, or, when that is impossible, left in place with every save refused this run; the user is told once (unreadableSettingsNotice).
// Real SettingsStore, a real temporary folder, made-up settings.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { AssetRegistry } from '../electron/foundation/assets';
import { SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { tellUnreadableSettings, unreadableSettingsName, unreadableSettingsNotice, UNREADABLE_SETTINGS_SAVE_REFUSED } from '../electron/settings/unreadable-settings';

const PREFIX = 'soft-l02-settings-';
async function folder(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), PREFIX));
  t.after(async () => { assert.ok(path.basename(directory).startsWith(PREFIX)); await rm(directory, { recursive: true, force: true }); });
  return directory;
}
const secrets: SecretStorage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from(`encrypted:${value}`),
  decryptString: bytes => bytes.toString().slice('encrypted:'.length),
};
const store = (directory: string) => new SettingsStore(directory, secrets, new AssetRegistry());

/** A complete settings.json the way this version writes it, with things the user would not want to lose. */
async function savedSettings(directory: string): Promise<Buffer> {
  const first = store(directory), file = path.join(directory, 'settings.json'); await first.load();
  await first.save({ ...structuredClone(DEFAULT_SETTINGS), persona: 'a persona only this user wrote', voice: { ...DEFAULT_SETTINGS.voice, rate: 1.25 } });
  const raw = JSON.parse(await readFile(file, 'utf8'));
  raw.provider.memoryModel = 'fixture-memory-model'; // where her memory is filed (I-222)
  raw.ttsApiKeyEncrypted = secrets.encryptString('fixture-key').toString('base64');
  await writeFile(file, JSON.stringify(raw, null, 2));
  const bytes = await readFile(file);
  assert.ok(bytes.includes('fixture-memory-model') && bytes.includes('ttsApiKeyEncrypted'), 'sanity: the fixture holds the pin and a key');
  return bytes;
}
const asideFiles = async (directory: string) => (await readdir(directory)).filter(name => name.startsWith('settings.json.unreadable-'));

for (const [label, damage] of [
  ['half written (a power cut in the middle of a write)', (bytes: Buffer) => bytes.subarray(0, Math.floor(bytes.length * 0.6))],
  ['zero filled (NTFS after a cut: the size was journaled, the data was not)', (bytes: Buffer) => Buffer.alloc(bytes.length)],
  ['empty', () => Buffer.alloc(0)],
  ['valid JSON that is not an object (null)', () => Buffer.from('null')],
] as const) {
  test(`L-02 · settings.json ${label}: set aside, the defaults this run, and a later save never touches the kept bytes`, async t => {
    const directory = await folder(t), file = path.join(directory, 'settings.json');
    const damaged = damage(await savedSettings(directory));
    await writeFile(file, damaged);
    const settings = store(directory); await settings.load();
    assert.deepEqual(settings.current.provider.memoryModel, DEFAULT_SETTINGS.provider.memoryModel);
    const problem = settings.unreadable;
    assert.equal(problem?.kind, 'set-aside');
    const aside = await asideFiles(directory);
    assert.deepEqual(aside, [problem!.kind === 'set-aside' ? problem!.keptAs : '']);
    assert.ok((await readFile(path.join(directory, aside[0]!))).equals(damaged), 'the unreadable bytes are kept exactly');
    await settings.save({ ...settings.current, innerLoop: !settings.current.innerLoop });
    assert.ok((await readFile(path.join(directory, aside[0]!))).equals(damaged), 'saving writes a new settings.json beside it');
    assert.ok(JSON.parse(await readFile(file, 'utf8')));
    const again = store(directory); await again.load();
    assert.equal(again.unreadable, null, 'the next start reads the new file and says nothing more');
    assert.deepEqual(await asideFiles(directory), aside);
  });
}

test('L-02 · a parsed settings.json this version cannot use (an invalid service address) is set aside too, not overwritten', async t => {
  const directory = await folder(t), file = path.join(directory, 'settings.json');
  const raw = JSON.parse((await savedSettings(directory)).toString('utf8'));
  raw.voiceInput = { ...raw.voiceInput, baseUrl: 'https://user:password@example.invalid/asr' };
  const text = JSON.stringify(raw, null, 2); await writeFile(file, text);
  const settings = store(directory); await settings.load();
  assert.equal(settings.unreadable?.kind, 'set-aside');
  assert.equal(settings.current.persona, DEFAULT_SETTINGS.persona);
  const [aside] = await asideFiles(directory);
  assert.equal(await readFile(path.join(directory, aside!), 'utf8'), text);
  await settings.save(settings.current);
  assert.equal(await readFile(path.join(directory, aside!), 'utf8'), text);
});

test('L-02 · a settings.json that cannot even be opened stays where it is and every save is refused this run', async t => {
  const directory = await folder(t), file = path.join(directory, 'settings.json');
  await mkdir(file); await writeFile(path.join(file, 'inside.txt'), 'untouched'); // readFile: EISDIR
  const settings = store(directory); await settings.load();
  assert.deepEqual(settings.unreadable, { kind: 'kept-in-place' });
  await assert.rejects(settings.save(settings.current), new RegExp(UNREADABLE_SETTINGS_SAVE_REFUSED.slice(0, 12)));
  await assert.rejects(settings.update(() => settings.current), new RegExp(UNREADABLE_SETTINGS_SAVE_REFUSED.slice(0, 12)));
  assert.equal(await readFile(path.join(file, 'inside.txt'), 'utf8'), 'untouched');
  assert.deepEqual(await asideFiles(directory), []);
});

test('L-02 · an unreadable settings.json that cannot be set aside is kept in place, and saves are refused', async t => {
  const directory = await folder(t), file = path.join(directory, 'settings.json');
  const damaged = (await savedSettings(directory)).subarray(0, 40);
  await writeFile(file, damaged);
  const now = new Date(2026, 10, 27, 1, 2, 3, 4);
  t.mock.timers.enable({ apis: ['Date'], now });
  const blocked = path.join(directory, unreadableSettingsName(now));
  await mkdir(blocked); await writeFile(path.join(blocked, 'occupied.txt'), 'x'); // the rename target is taken: rename fails
  const settings = store(directory); await settings.load();
  t.mock.timers.reset();
  assert.deepEqual(settings.unreadable, { kind: 'kept-in-place' });
  await assert.rejects(settings.save(settings.current));
  assert.ok((await readFile(file)).equals(damaged), 'nothing was written over it');
});

test('L-02 · a readable settings.json loads as before: nothing set aside, nothing to tell', async t => {
  const directory = await folder(t);
  const bytes = await savedSettings(directory);
  const settings = store(directory); await settings.load();
  assert.equal(settings.unreadable, null);
  assert.equal(settings.current.provider.memoryModel, 'fixture-memory-model');
  assert.equal(settings.current.persona, 'a persona only this user wrote');
  assert.deepEqual(await asideFiles(directory), []);
  assert.ok((await readFile(path.join(directory, 'settings.json'))).equals(bytes));
});

test('L-02 · the start notice names the kept file and says nothing was deleted', () => {
  const name = unreadableSettingsName(new Date(2026, 10, 27, 1, 2, 3, 4));
  assert.equal(name, 'settings.json.unreadable-20261127-010203-004');
  const aside = unreadableSettingsNotice({ kind: 'set-aside', keptAs: name }, (source, params = {}) => source.replace(/\{(\w+)\}/g, (_, key) => params[key] ?? _), 'made-up-profile-folder');
  assert.equal(aside.title, '设置文件读不出来');
  assert.ok(aside.detail.includes(name) && aside.detail.includes('没有删') && aside.detail.includes('聊天记忆'));
  const kept = unreadableSettingsNotice({ kind: 'kept-in-place' }, source => source, 'made-up-profile-folder');
  assert.ok(kept.detail.includes('不保存设置') && kept.detail.includes('原文件没有动'));
});

test('L-02 · the user is told at start exactly when load() met an unreadable settings.json', async t => {
  const shown: string[] = [];
  const tr = (source: string, params: Readonly<Record<string, string>> = {}) => source.replace(/\{(\w+)\}/g, (marker, key: string) => params[key] ?? marker);
  assert.equal(tellUnreadableSettings({ unreadable: null, directory: 'made-up-profile-folder' }, tr, notice => shown.push(notice.title)), false);
  assert.equal(shown.length, 0);
  const directory = await folder(t);
  await writeFile(path.join(directory, 'settings.json'), '{"version":1,"voice":{"ra');
  const settings = store(directory); await settings.load();
  assert.equal(tellUnreadableSettings(settings, tr, notice => shown.push(notice.detail)), true);
  assert.equal(shown.length, 1); assert.ok(shown[0]!.includes(String((settings.unreadable as { keptAs: string }).keptAs)));
});
