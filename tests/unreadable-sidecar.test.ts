// c638-15, 16, 17 (docs/claude/2026-12-24-audit-c637-638-settings.md): a small settings file this version cannot use is never written over
// without a copy; when no copy can be made the save is refused. Every store with such a file goes through the same questions here.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UnreadableSidecar, UNREADABLE_SIDECAR_SAVE_REFUSED, fieldsOf, losesFields } from '../electron/foundation/unreadable-sidecar';
import { AssistantStore } from '../electron/safety/assistant/store';
import { MusicSettingsStore } from '../electron/senses/music-settings';
import { UiLanguageStore } from '../electron/settings/ui-language';
import { DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { ModelPhysicsSettingsStore } from '../electron/stage/model-physics-settings';
import { PhysicsTuningStore } from '../electron/stage/physics-tuning-store';
import { EmojiSettingsStore } from '../electron/stage/single-emoji-settings';
import { UnboundCameraStore } from '../electron/unbound/camera-view/store';
import { UnboundEntryStore } from '../electron/unbound/entry-store';
import { ChannelGatesStore } from '../electron/wiring/channel-gates-store-wiring';
import { DEFAULT_EMOJI_SETTINGS } from '../shared/stage/single-emoji';
import { NEUTRAL_SETUP } from '../shared/unbound/camera-view';

const KEY = 'a'.repeat(64), TUNING = { version: 1, rig: '1/2/3', substepHz: 65, collisions: { chestArms: false, hairBody: true }, groups: {} };
const LINE = { id: 'a', role: 'user' as const, at: 1, parts: [{ kind: 'text' as const, text: 'hello' }], status: 'done' as const };
interface Row { file: string; movedAside?: true; open(directory: string): Promise<{ save(second?: boolean): Promise<unknown> }>;
  /** A usable file of this version, and the same with fields a newer version added (null: this store takes no unknown field). */
  good: unknown; added: Record<string, unknown> | null;
  /** A change that cannot be kept is not thrown at the caller (it holds for this run). */
  quiet?: true }
const ROWS: readonly Row[] = [
  { file: 'physics-tuning.json', good: { version: 1, models: [] }, added: null,
    async open(dir) { const s = new PhysicsTuningStore(dir); await s.load(); return { save: second => s.set(second ? 'b'.repeat(64) : KEY, TUNING) }; } },
  { file: 'deform-settings.json', good: { version: 1, enabled: true }, added: { version: 1, enabled: true, later: { a: 1 }, tools: { grab: { enabled: true, later: 2 }, laterTool: {} } },
    async open(dir) { const s = new DeformSettingsStore(dir); await s.load(); return { save: second => s.persist({ enabled: !second }) }; } },
  { file: 'physics-settings.json', good: { version: 1, settings: { hair: { enabled: true } } }, added: { version: 1, later: 1, settings: { hair: { enabled: true, later: 2 }, laterPart: {} } },
    async open(dir) { const s = new ModelPhysicsSettingsStore(path.join(dir, 'physics-settings.json')); await s.load(); return { save: second => s.persist({ hair: { enabled: !second } }) }; } },
  { file: 'single-emoji-settings.json', good: DEFAULT_EMOJI_SETTINGS, added: null,
    async open(dir) { const s = new EmojiSettingsStore(dir); await s.load().catch(() => {}); return { save: second => s.save({ ...structuredClone(DEFAULT_EMOJI_SETTINGS), enabled: !second }) }; } },
  { file: 'ui-language-settings.json', good: { version: 1, preference: 'en' }, added: { version: 1, preference: 'en', later: { a: 1 } },
    async open(dir) { const s = new UiLanguageStore(path.join(dir, 'ui-language-settings.json'), 'zh-CN'); await s.load(); return { save: second => s.persist(second ? 'en' : 'zh-CN') }; } },
  { file: 'music-settings.json', good: { version: 1, settings: { strength: 0.4 } }, added: { version: 1, settings: { strength: 0.4, later: 2 }, later: 1 },
    async open(dir) { const s = new MusicSettingsStore(path.join(dir, 'music-settings.json')); await s.load(); return { save: second => s.persist({ strength: second ? 0.2 : 0.3 }) }; } },
  { file: 'channel-gates.json', good: { version: 1, touchSoft: true }, added: { version: 1, touchSoft: true, laterGate: false },
    async open(dir) { const s = new ChannelGatesStore(dir, 'stable'); return { save: second => s.set('chimeIn', !second) }; } },
  { file: 'unbound-entry.json', quiet: true, good: { version: 1, skipAsk: 'camera', session: null }, added: { version: 1, skipAsk: 'camera', session: null, later: { a: 1 } },
    async open(dir) { const s = new UnboundEntryStore(dir); await s.ready; return { save: second => s.setOff(second ? ['camera'] : []) }; } },
  { file: 'unbound-camera.json', quiet: true, good: { version: 1, ...NEUTRAL_SETUP, zoom: 1.2 }, added: { version: 1, ...NEUTRAL_SETUP, zoom: 1.2, later: 1 },
    async open(dir) { const s = new UnboundCameraStore(() => dir); await s.load(); return { save: second => { s.set({ ...NEUTRAL_SETUP, zoom: second ? 1.5 : 1.3 }, null); return s.settled(); } }; } },
  { file: 'assistant/prefs.json', good: { model: 'opus', effort: 'low' }, added: { model: 'opus', effort: 'low', later: { a: 1 } },
    async open(dir) { const s = new AssistantStore(dir); await s.loadPrefs(); return { save: second => s.savePrefs({ model: 'haiku', effort: second ? 'low' : 'high' }) }; } },
  { file: 'assistant/history.json', movedAside: true, good: { version: 1, messages: [LINE] }, added: null,
    async open(dir) { const s = new AssistantStore(dir), kept = await s.loadHistory(); return { save: second => s.saveHistory([...kept, { ...LINE, id: second ? 'b' : 'c' }]) }; } },
];

async function folder(t: TestContext, file = ''): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-sidecar-'));
  await mkdir(path.dirname(path.join(directory, file || 'x')), { recursive: true });
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const beside = async (directory: string, file: string) => (await readdir(path.dirname(path.join(directory, file)))).filter(name => name !== path.basename(file)).map(name => path.join(path.dirname(file), name).replaceAll('\\', '/'));

for (const row of ROWS) {
  // `movedAside`: a file of the wrong kind is the other helper's there (electron/foundation/unreadable-file.ts, tests/unreadable-stores.test.ts).
  if (!row.movedAside) for (const [what, text] of [['damaged', '{"version":1,"half'], ['a newer version', JSON.stringify({ version: 99, kept: 'as it is' })], ['not an object', '[]']] as const)
    test(`${row.file}, ${what}: untouched by reading, copied once before the first save`, async t => {
      const directory = await folder(t, row.file), file = path.join(directory, row.file);
      await writeFile(file, text);
      const store = await row.open(directory);
      assert.deepEqual([await beside(directory, row.file), await readFile(file, 'utf8')], [[], text], 'nothing is moved or written by reading');
      await store.save(); await store.save(true);
      const copies = await beside(directory, row.file);
      assert.equal(copies.length, 1, 'one copy, not one per save');
      assert.ok(copies[0]!.startsWith(`${row.file}.unreadable-`), copies[0]);
      assert.equal(await readFile(path.join(directory, copies[0]!), 'utf8'), text);
      assert.notEqual(await readFile(file, 'utf8'), text, 'the change is saved');
    });
  if (!row.movedAside) test(`${row.file}: there but not readable as a file, and not to be copied: the save is refused`, async t => {
    const directory = await folder(t, row.file);
    await mkdir(path.join(directory, row.file));
    const store = await row.open(directory);
    if (row.quiet) await store.save(); else await assert.rejects(store.save(), new RegExp(UNREADABLE_SIDECAR_SAVE_REFUSED.slice(0, 12), 'u'));
    assert.ok((await stat(path.join(directory, row.file))).isDirectory(), 'it stays as it was');
    assert.deepEqual(await beside(directory, row.file), []);
  });
  test(`${row.file}: a new profile and a usable file make no copy${row.added ? ', and what a newer version added stays in it' : ''}`, async t => {
    for (const good of [undefined, row.good, ...(row.added ? [row.added] : [])]) {
      const directory = await folder(t, row.file), file = path.join(directory, row.file);
      if (good !== undefined) await writeFile(file, JSON.stringify(good));
      const store = await row.open(directory);
      await store.save(); await store.save(true);
      assert.deepEqual(await beside(directory, row.file), []);
      if (good === row.added) assert.equal(losesFields(row.added, JSON.parse(await readFile(file, 'utf8'))), false, 'its fields are written back');
    }
  });
}

test('physics-tuning.json: a row or a field this version drops makes a copy first', async t => {
  const usable = { modelKey: KEY, tuning: TUNING };
  for (const [what, models, copies] of [['usable', [usable], 0], ['a row of another shape', [usable, { modelKey: 'x', tuning: {} }], 1], ['a new field', [{ ...usable, tuning: { ...usable.tuning, later: 1 } }], 1]] as const) {
    const directory = await folder(t);
    // written by this store first, so that "usable" is exactly what it writes
    const first = new PhysicsTuningStore(directory); await first.load(); await first.set(KEY, usable.tuning);
    const file = path.join(directory, 'physics-tuning.json');
    if (what !== 'usable') await writeFile(file, JSON.stringify({ version: 1, models }));
    const store = new PhysicsTuningStore(directory); await store.load();
    await store.set('b'.repeat(64), usable.tuning);
    assert.equal((await beside(directory, 'physics-tuning.json')).length, copies, what);
  }
});

test('a copy that fails refuses the save and is tried again; a file gone meanwhile needs none', async () => {
  let mode: 'refuse' | 'gone' | 'ok' = 'refuse'; const copied: string[] = [], lines: string[] = [];
  const sidecar = new UnreadableSidecar(path.join('D:\\homes\\one', 'x.json'), { now: () => Date.UTC(2027, 0, 2, 3, 4, 5, 6), log: line => lines.push(line),
    copy: async (_from, to) => { if (mode === 'refuse') throw Object.assign(new Error('D:\\homes\\one\\x.json is busy'), { code: 'EBUSY' }); if (mode === 'gone') throw Object.assign(new Error('x'), { code: 'ENOENT' }); copied.push(path.basename(String(to))); } });
  await sidecar.keep(); assert.deepEqual(copied, [], 'nothing owed');
  sidecar.owe();
  await assert.rejects(sidecar.keep(), { message: UNREADABLE_SIDECAR_SAVE_REFUSED });
  mode = 'ok'; await sidecar.keep(); await sidecar.keep();
  assert.deepEqual(copied, ['x.json.unreadable-2027-01-02T03-04-05-006Z']); assert.equal(lines.length, 1);
  sidecar.owe(); mode = 'gone'; await sidecar.keep(); assert.deepEqual([copied.length, lines.length], [1, 1], 'nothing kept, nothing said');
  sidecar.owe(); sidecar.clear(); mode = 'refuse'; await sidecar.keep();
});

test('fieldsOf and losesFields', () => {
  assert.deepEqual(fieldsOf({ a: 1, b: { c: false }, d: [1] }, { old: true }), { a: true, b: { c: true }, d: true, old: true });
  assert.equal(losesFields({ a: { b: 1 } }, { a: { b: 2 }, c: 1 }), false, 'another value is no loss');
  for (const [raw, used] of [[{ a: { b: 1, x: 1 } }, { a: { b: 1 } }], [{ a: [1, 2] }, { a: [1] }], [{ a: {} }, { a: 1 }], [[{ x: 1 }], [{}]]]) assert.equal(losesFields(raw, used), true);
});

test('the assistant\'s conversation: what this version writes comes back whole and makes no copy; a kind of line it does not know is kept aside; 「清空」 leaves no copy behind', async t => {
  const directory = await folder(t, 'assistant/x'), at = (name: string) => path.join(directory, 'assistant', name), names = () => readdir(path.join(directory, 'assistant'));
  const written = [LINE, { ...LINE, id: 'b', role: 'assistant' as const, status: 'streaming' as const, refusedTools: ['Bash'], error: 'x', parts: [
    { kind: 'action' as const, action: { tool: 'set_setting', title: 't', tier: 'reversible' as const, outcome: 'done' as const, detail: 'd', message: 'm', undoId: 'u', undone: true } },
    { kind: 'choices' as const, choices: { id: 'c', question: 'q', options: ['1', '2'] } }, { kind: 'notice' as const, text: 'n' }, { kind: 'text' as const, text: 'z' }] }];
  const first = new AssistantStore(directory); await first.loadHistory(); await first.saveHistory(written as never);
  const again = new AssistantStore(directory), kept = await again.loadHistory(); await again.saveHistory(kept);
  assert.deepEqual([kept.length, await names()], [2, ['history.json']]);
  const newer = JSON.stringify({ version: 1, messages: [{ ...LINE, parts: [...LINE.parts, { kind: 'later', text: 'only a newer version shows this' }] }] });
  await writeFile(at('history.json'), newer);
  const old = new AssistantStore(directory); assert.equal((await old.loadHistory()).length, 1, 'what it knows is shown'); await old.saveHistory(kept);
  const copy = (await names()).find(name => name !== 'history.json'); assert.ok(copy);
  assert.equal(await readFile(at(copy), 'utf8'), newer);
  await old.savePrefs({ model: 'haiku', effort: 'low' }); await old.clearHistory();
  assert.deepEqual(await names(), ['prefs.json'], 'the conversation is gone with every copy of it');
});

test('physics-settings.json: the three switches are all that is read from it; what belongs to other files stays in it, untouched', async t => {
  const directory = await folder(t), file = path.join(directory, 'physics-settings.json');
  const others = { touchSoft: { enabled: true, strength: 1 }, deform: { version: 1, enabled: true }, tuning: TUNING }, switches = { hair: { enabled: true, strength: 0.65 }, chest: { enabled: false, strength: 0.35 }, quality: 'standard' };
  await writeFile(file, JSON.stringify({ version: 1, settings: { ...switches, ...others } }));
  const store = new ModelPhysicsSettingsStore(file);
  assert.deepEqual(await store.load(), switches);
  assert.deepEqual(await store.persist({ hair: { enabled: false }, ...others, touchSoft: { enabled: false, strength: 0.2 } }), { ...switches, hair: { enabled: false, strength: 0.65 } });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).settings, { ...switches, hair: { enabled: false, strength: 0.65 }, ...others });
  assert.deepEqual(await beside(directory, 'physics-settings.json'), []);
  assert.deepEqual(await new ModelPhysicsSettingsStore(path.join(directory, 'none.json')).load({ ...switches, ...others }), switches, 'nor from the settings they moved out of');
});

test('the assistant\'s two choices are read beside a field a newer version added; a model this version does not have is kept aside', async t => {
  const directory = await folder(t, 'assistant/x'), file = path.join(directory, 'assistant', 'prefs.json');
  await writeFile(file, JSON.stringify({ model: 'opus', effort: 'low', later: 1 }));
  assert.deepEqual(await new AssistantStore(directory).loadPrefs(), { model: 'opus', effort: 'low' });
  await writeFile(file, JSON.stringify({ model: 'a-later-model', effort: 'low' }));
  const store = new AssistantStore(directory), prefs = await store.loadPrefs(); await store.savePrefs(prefs);
  assert.equal((await beside(directory, 'assistant/prefs.json')).length, 1);
});

test('unbound-camera.json: changed or put back before it was ever read, a file it cannot use is still kept aside', async t => {
  for (const zoom of [1.3, NEUTRAL_SETUP.zoom]) {
    const directory = await folder(t), file = path.join(directory, 'unbound-camera.json');
    await writeFile(file, '{"version":1,"half');
    const store = new UnboundCameraStore(() => directory);
    store.set({ ...NEUTRAL_SETUP, zoom }, null); await store.settled();
    const copies = await beside(directory, 'unbound-camera.json');
    assert.equal(copies.length, 1, 'one copy of the file it cannot use');
    assert.equal(await readFile(path.join(directory, copies[0]!), 'utf8'), '{"version":1,"half');
    assert.equal((await store.load()).zoom, zoom);
  }
});

test('unbound-entry.json: a value this version drops (an item a newer one added to what the user turned off) is kept aside before the first write', async t => {
  const newer = { version: 1, skipAsk: null, session: null, off: ['camera', 'a-later-sense'] };
  const directory = await folder(t), file = path.join(directory, 'unbound-entry.json');
  await writeFile(file, JSON.stringify(newer));
  const store = new UnboundEntryStore(directory);
  await store.setSkipAsk('camera');
  const kept = (await readdir(directory)).filter(name => name.startsWith('unbound-entry.json.unreadable-'));
  assert.equal(kept.length, 1);
  assert.deepEqual(JSON.parse(await readFile(path.join(directory, kept[0]!), 'utf8')), newer);
});
