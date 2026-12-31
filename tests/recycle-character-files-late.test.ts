// A save asked for while her part is being taken out of a shared file (a timer, another character's change), and lines that were only
// scheduled when she was deleted: none of it writes her back (docs/claude/2026-12-24-delete-her-files.md, 复查). Real stores, made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { OutageLineBank } from '../electron/brain/outage-lines';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import type { CharacterFileStores } from '../electron/memory/recycle/character-files';
import type { HeldFile } from '../electron/foundation/held-file';
import { HerNeedsHost } from '../electron/mood/her-needs/host';
import { MoodWordNotes } from '../electron/mood/mood-word-notes';
import { SecretSignalHost } from '../electron/initiative/secret-signal/host';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
import { ReactionStore } from '../electron/mood/reactions/store';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { SharedPlaceBook } from '../electron/unbound/company/place-share';
import { CallFillerStore, callFillerVoiceKey } from '../electron/voice/voice-call/fillers';
import { OUTAGE_LINE_KINDS } from '../shared/brain/chat-availability';
import { compileCharacterPersona } from '../shared/cards';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { DISPOSITION_IDS } from '../shared/behaviors/reactions/dispositions';
import { MOOD_WAYS } from '../electron/mood/mood-words';
import { fillerFolderOf, moodKeyOf, outageKeyOf } from './helpers/i144-shared-files';
import { withDirectory, world, type World } from './helpers/i144-world';
import { until } from './helpers/until';

const run = <T>(body: (w: World) => Promise<T>) => withDirectory(async directory => { const w = await world(directory); try { return await body(w); } finally { await w.dispose(); } });
const json = async (w: World, rel: string) => JSON.parse(await readFile(path.join(w.directory, rel), 'utf8'));
/** The store's own queue, with `during` happening once her part is being taken out (the step has started, nothing is written yet). */
function meanwhile(held: HeldFile, during: () => unknown): HeldFile {
  let step = 0;
  return { hold: run => held.hold(() => { const running = run(); if (++step === 2) void during(); return running; }), held: (k, v) => held.held(k, v), leaving: k => held.leaving?.(k) };
}
/** Step 1 of `hold` is the capture before the entry is written; step 2 is the removal. */
async function deleted(w: World, stores: CharacterFileStores): Promise<string> {
  w.stores.inStep = stores;
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  return entry.id;
}

test('her life and her needs: a save asked for during the removal does not write her back', () => run(async w => {
  const record = { activity: 'company', since: 1, until: 2, source: 'start' };
  const saved = { day: '2026-12-24', used: [], lastStartAt: null };
  await writeFile(path.join(w.directory, 'her-life.json'), JSON.stringify({ version: 1, characters: { [w.kept]: { record, log: [] }, [w.doomed]: { record, log: [] } } }));
  await writeFile(path.join(w.directory, 'her-needs.json'), JSON.stringify({ version: 1, characters: { [w.kept]: saved, [w.doomed]: saved } }));
  const herLife = new HerLifeHost({ file: () => path.join(w.directory, 'her-life.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {} });
  const herNeeds = new HerNeedsHost({ file: () => path.join(w.directory, 'her-needs.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, lift: () => {} });
  await herLife.load(); await herNeeds.load();
  await deleted(w, { herLife: meanwhile(herLife.recyclable, () => herLife.flush()), herNeeds: meanwhile(herNeeds.recyclable, () => herNeeds.flush()) });
  await herLife.settle(); await herNeeds.settle();
  assert.deepEqual(Object.keys((await json(w, 'her-life.json')).characters), [w.kept]);
  assert.deepEqual(Object.keys((await json(w, 'her-needs.json')).characters), [w.kept]);
  herLife.dispose(); herNeeds.dispose();
}));

test('reaction dispositions: another character changed during the removal does not write her back', () => run(async w => {
  const six = Object.fromEntries(DISPOSITION_IDS.map(id => [id, 60]));
  await writeFile(path.join(w.directory, 'reaction-dispositions.json'), JSON.stringify({ version: 1, characters: { [w.kept]: six, [w.doomed]: six } }));
  const reactions = new ReactionStore({ directory: () => w.directory, defaultEnabled: false });
  await reactions.load();
  await deleted(w, { reactions: meanwhile(reactions.recyclable, () => reactions.setDispositions(w.kept, six, six as never)) });
  await reactions.flush();
  assert.deepEqual(Object.keys((await json(w, 'reaction-dispositions.json')).characters), [w.kept]);
}));

test('your signals: agreed with someone else during the removal does not write hers back; found again, a running store has them', () => run(async w => {
  const file = path.join(w.directory, 'secret-signals.json');
  const store = new SecretSignalStore(() => file), spec = { input: 'tap3', act: 'nod', feel: 'happy', means: '开心', say: '好呀' } as const;
  const host = new SecretSignalHost({ on: () => true, store, characterId: () => w.doomed, now: () => null, free: () => false, play: async () => false, answered: () => {}, mood: () => {}, clock: () => 10 });
  await host.knocks(2); assert.match(host.chatTurn(), /对了你们的暗号/u);
  const entry = await deleted(w, { secretSignals: meanwhile(host.recyclable, () => store.add(w.kept, spec, 7)) });
  await store.flush();
  const rows = (await json(w, 'secret-signals.json')).characters;
  assert.deepEqual(Object.keys(rows), [w.kept]); assert.equal(rows[w.kept].length, 2);
  assert.doesNotMatch(host.chatTurn(), /对了你们的暗号|收到/u, 'nor is it told once more');
  assert.deepEqual((await restoreCharacterEntry(entry, w.ports())).failed, []);
  assert.equal(store.list(w.doomed)[0]!.used, 3); assert.match(host.chatTurn(), /收到/u);
}));

test('your signals: deleted with the switch off (nothing had read the file), and a file that does not read stops the deletion as a whole', () => run(async w => {
  const file = path.join(w.directory, 'secret-signals.json'), whole = await readFile(file, 'utf8'), store = new SecretSignalStore(() => file);
  w.stores.inStep = { secretSignals: store.recyclable };
  await writeFile(file, whole.slice(0, whole.indexOf(w.doomed) + w.doomed.length + 8));
  await assert.rejects(recycleCharacter(w.doomed, w.doomedName, true, w.ports()), /什么都没删/u);
  await writeFile(file, whole);
  await deleted(w, { secretSignals: store.recyclable });
  assert.deepEqual(Object.keys((await json(w, 'secret-signals.json')).characters), [w.kept]);
}));

test('outage lines: lines made for another card during the removal do not write hers back', () => run(async w => {
  const card = w.stores.cards!.getCard(w.doomed), key = outageKeyOf(card), file = path.join(w.directory, 'outage-lines.json');
  const answer = JSON.stringify(Object.fromEntries(OUTAGE_LINE_KINDS.map(kind => [kind, [`甲${kind}`, `乙${kind}`]])));
  await rm(file);
  let time = 1e12;
  let down = false;
  const bank = new OutageLineBank({ file, generate: async () => { if (down) throw new Error("offline"); return answer; }, now: () => time });
  await bank.ensure(compileCharacterPersona(card));
  time += 48 * 3_600_000;
  down = true;
  let other: Promise<unknown> = Promise.resolve();
  await deleted(w, { outageLines: meanwhile(bank, () => { other = bank.ensure(compileCharacterPersona(w.stores.cards!.getCard(w.kept))); }) });
  await other; await bank.flush();
  assert.equal((await json(w, 'outage-lines.json')).cards[key], undefined);
}));

test('mood notes still waiting to be written when she is deleted are not written; the same card imported again gets them', () => run(async w => {
  const persona = compileCharacterPersona(w.stores.cards!.getCard(w.doomed)), key = moodKeyOf(w.stores.cards!.getCard(w.doomed));
  await rm(path.join(w.directory, 'mood-word-notes.json'));
  const waiting: (() => void)[] = [];
  let asked = 0, time = 1e12;
  const notes = new MoodWordNotes({ directory: () => w.directory, busy: () => false, now: () => time, later: run => { waiting.push(run); },
    ask: async () => { asked++; return JSON.stringify(Object.fromEntries(MOOD_WAYS.map(way => [way, '这种时候说话会慢一点、轻一点。']))); } });
  assert.equal(notes.want(persona), null);
  await deleted(w, { moodNotes: notes });
  // The notes' own "a try is under way" flag, not a fixed wait (a busy machine needs more than 100 ms) and not the file itself (reading it over
  // and over can stop the rename that writes it on Windows).
  const idle = () => !(notes as unknown as { waiting: boolean }).waiting;
  waiting.shift()!(); await until(idle);
  assert.equal(asked, 0, 'her card is still sent out after she was deleted');
  time += 48 * 3_600_000;
  assert.equal(notes.want(persona), null); // the same card again
  waiting.shift()!(); await until(idle);
  assert.equal(asked, 1);
  assert.ok((await json(w, 'mood-word-notes.json')).cards[key]);
}));

test('her place: the other one finishing a walk during the removal does not write her back', () => run(async w => {
  const file = path.join(w.directory, 'unbound-place.json');
  const place = { version: 2, across: 0.5, size: 0.5 };
  await writeFile(file, JSON.stringify({ version: 2, places: { [w.kept]: place, [w.doomed]: place } }));
  let queue: Promise<unknown> = Promise.resolve();
  const port = {
    load: async () => JSON.parse(await readFile(file, 'utf8')),
    save: (value: unknown) => { const text = JSON.stringify(value); const next = queue.then(async () => { await new Promise(resolve => setTimeout(resolve, 30)); await writeFile(file, text); }); queue = next; return next; },
  };
  const book = new SharedPlaceBook(port as never, () => w.kept);
  await book.portFor(() => w.kept, true).load();
  await deleted(w, { places: meanwhile(book.recyclable, () => book.portFor(() => w.kept, true).save({ version: 2, places: { [w.kept]: { version: 2, across: 0.2, size: 0.5 } } } as never)) });
  await queue; await book.recyclable.hold(async () => {}); await queue;
  assert.deepEqual(Object.keys((await json(w, 'unbound-place.json')).places), [w.kept]);
  assert.equal((await json(w, 'unbound-place.json')).places[w.kept].across, 0.2, 'the other one lost her new place');
}));

test('a call filler still going to disk when she is deleted is not left behind', () => run(async w => {
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian' as const, apiHost: 'https://dashscope.aliyuncs.com', model: 'qwen3-tts-flash', voice: 'Cherry', apiKey: 'made-up' };
  const root = path.join(w.directory, 'voice-call-fillers', fillerFolderOf(w.doomed));
  let started!: () => void, release!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  const fillers = new CallFillerStore({ directory: () => w.directory, exists: id => w.stores.cards!.publicState().cards.some(card => card.id === id),
    synthesize: async (_config, _text, _signal, emit) => { emit({ type: 'audio', format: 'pcm_s16le', sampleRate: 24000, channels: 1, data: Buffer.alloc(8).toString('base64') } as never); },
    fs: { readFile: file => readFile(file), mkdir: (dir, options) => mkdir(dir, options), readdir: dir => readdir(dir), rm: (target, options) => rm(target, options), exists: file => existsSync(file),
      writeFile: async (file, data) => { started(); await gate; await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, data); } } });
  const making = fillers.generate(w.doomed, config, callFillerVoiceKey(config));
  await Promise.race([writing, making.then(result => assert.fail(`no clip was written: ${JSON.stringify(result)}`))]);
  const releasing = setTimeout(release, 300);
  await deleted(w, { callFillers: fillers });
  clearTimeout(releasing); release();
  await making;
  assert.deepEqual(existsSync(root) ? await readdir(root, { recursive: true }).then(names => names.filter(name => String(name).endsWith('.pcm'))) : [], []);
}));

test('a character nothing was written down for yet: the running stores still let her go', () => run(async w => {
  await writeFile(path.join(w.directory, 'her-life.json'), JSON.stringify({ version: 1, characters: {} }));
  await rm(path.join(w.directory, 'her-needs.json'));
  const herLife = new HerLifeHost({ file: () => path.join(w.directory, 'her-life.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {} });
  const herNeeds = new HerNeedsHost({ file: () => path.join(w.directory, 'her-needs.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, lift: () => {} });
  await herLife.load(); await herNeeds.load();
  herLife.interact(w.doomed); herNeeds.interact(w.doomed, 'touch', 0.5); // in memory only
  await deleted(w, { herLife: herLife.recyclable, herNeeds: herNeeds.recyclable });
  await herLife.flush(); await herNeeds.flush();
  assert.ok(!(await readFile(path.join(w.directory, 'her-life.json'), 'utf8')).includes(w.doomed));
  assert.ok(!(await readFile(path.join(w.directory, 'her-needs.json'), 'utf8')).includes(w.doomed));
  herLife.dispose(); herNeeds.dispose();
}));

test('a call filler still being made when she is deleted, with nothing of hers on disk yet, is not written', () => run(async w => {
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian' as const, apiHost: 'https://dashscope.aliyuncs.com', model: 'qwen3-tts-flash', voice: 'Cherry', apiKey: 'made-up' };
  const root = path.join(w.directory, 'voice-call-fillers', fillerFolderOf(w.doomed));
  await rm(root, { recursive: true, force: true });
  let started!: () => void, release!: () => void;
  const making = new Promise<void>(resolve => { started = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  const fillers = new CallFillerStore({ directory: () => w.directory, exists: id => w.stores.cards!.publicState().cards.some(card => card.id === id),
    synthesize: async (_config, _text, _signal, emit) => { started(); await gate; emit({ type: 'audio', format: 'pcm_s16le', sampleRate: 24000, channels: 1, data: Buffer.alloc(8).toString('base64') } as never); } });
  const running = fillers.generate(w.doomed, config, callFillerVoiceKey(config));
  await making;
  await deleted(w, { callFillers: fillers });
  release();
  assert.deepEqual(await running, { generated: 0, failed: 0 });
  assert.deepEqual(existsSync(root) ? (await readdir(root, { recursive: true })).filter(name => String(name).endsWith('.pcm')) : [], []);
}));
