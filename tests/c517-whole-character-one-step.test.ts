// Deleting a whole character and finding her back while something of hers is saved at the same moment (docs/claude/2026-12-11-deepseek-c517.md). Every row was
// copied, the copies went into the bin, and then each row was taken out: what was saved after its copy (the conversation being closed as she is switched away
// from, a note just written) went with the row and was in neither place. Finding back over something newer had the same gap.
// The promise, on the real stores of tests/helpers/i144-world.ts in a temporary folder: what goes is, at the moment it goes, exactly what the bin has. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CharacterAvatarStore } from '../electron/cards/character-avatars';
import { recycleIds, type RecycleId } from '../electron/foundation/data-map';
import { HerDayCore } from '../electron/memory/her-day/core';
import type { HerDayStore } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { VectorStore } from '../electron/memory/memory-semantic/vectors';
import type { MovingMemoryStore } from '../electron/memory/moving-memory/store';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry, type CapturedRow, type CharacterEntryData, type CharacterRecyclePorts } from '../electron/memory/recycle/character';
import { sameHeld } from '../electron/memory/recycle/one-step';
import type { RecyclePort } from '../electron/memory/recycle/ports';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { stepQueue } from '../electron/foundation/held-file';

import { emptyHandsLedger } from '../shared/behaviors/hands/choose';
import { calendar, emptyRecord } from './her-day-support';
import { withDirectory, world, type World } from './helpers/i144-world';
import { fillerFolderOf, moodKeyOf, outageKeyOf } from './helpers/i144-shared-files';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const AT = Date.UTC(2026, 10, 20, 2);
const vectorsOf = new WeakMap<World, VectorStore>();

// The files that hold her part beside the others' (2026-12-24): each has one write queue here, the one its store would hand over.
const queues = new WeakMap<World, Record<string, ReturnType<typeof stepQueue>>>();
const keys = new WeakMap<World, Partial<Record<RecycleId, string>>>();
function saveInto(w: World, store: string, rel: string, change: (doc: Any) => void, indent?: number): Promise<unknown> {
  return queues.get(w)![store]!(async () => {
    const file = path.join(w.directory, rel), doc = JSON.parse(await readFile(file, 'utf8'));
    change(doc);
    await writeFile(file, JSON.stringify(doc, null, indent));
  });
}

/** How something of hers is saved to each row, the way its own store saves it (`n`: a different thing each time). */
const SAVES: Partial<Record<RecycleId, (w: World, id: string, text: string, n: number) => Promise<unknown>>> = {
  'chat-memory': async (w, id, text, n) => {
    const memory = w.stores.memory, scope = w.scope(id), turn = `late-${n}`;
    await memory.beginTurn(scope, { id: turn, userText: text, at: AT + n, conversationId: 'c-late' });
    await memory.appendAssistant(scope, turn, '嗯。', AT + n + 1); await memory.finishTurn(scope, turn, 'complete', AT + n + 2);
  },
  'memory-scopes': (w, id, _text, n) => w.stores.memory.restoreOwners(id, { items: [{ at: 0, value: { characterId: id, providerScope: `another-${n}` } }] }),
  'memory-notes': async (w, id, _text, n) => { const ids = w.stores.memory.recordIds(w.scope(id)); await w.stores.notes!.core.deleteNote(ids[n === 1 ? 1 : 0]!, w.stores.memory.noteScope(w.scope(id))); },
  'speech-beats': (w, id, text, n) => w.speechBeats.record(w.scope(id), 'd2', { beats: [{ word: 'shy', at: n }], line: text, performanceOnly: false }, 5_000 + n),
  'memory-keywords': (w, id, text, n) => w.stores.keywords!.set(id, `ln-late-${n}`, 'listen', AT + n, [{ term: text, kind: 'object', weight: 0.9, aliases: [] }]),
  'memory-vectors': (w, id, text, n) => { const store = vectorsOf.get(w)!; return store.load(id).then(vectors => { vectors.entries.set(`${text}-${n}`, { scope: 's', signature: 'x', vector: null }); return store.save(id, vectors); }); },
  'user-profile': async (w, id, text, n) => { await w.stores.profiles!.activate(w.scope(id)); assert.equal(await w.stores.profiles!.saveDiary(w.stores.profiles!.diaryTicket()!, `2026-11-${15 + n}`, text), true); },
  'upcoming-plans': (w, id, text, n) => (w.stores.profiles!.companionStores() as Any).upcoming.change(userProfileScopeId(w.scope(id)), (state: Any) => ({ ...state, items: [...state.items ?? [],
    { id: `p${n}`, from: `seg-${n}`, what: text, said: '改天去', dueAt: 9e12, expiresAt: 9.1e12, state: 'waiting', createdAt: n, changedAt: n }] })),
  'upcoming-marks': async (w, id, _text, n) => { const marks = w.stores.upcoming!.marks; marks.remove([w.stores.memory.recordIds(w.scope(id))[n === 1 ? 0 : 1]!]); await marks.flush(); },
  'period-reviews': (w, id, text, n) => (w.stores.profiles!.companionStores() as Any).reviews.change(userProfileScopeId(w.scope(id)), (state: Any) => ({ ...state, items: [...state.items ?? [],
    { kind: 'week', key: `2026-11-${String(2 + 7 * n).padStart(2, '0')}`, text, words: ['充实'], writtenAt: n }] }), 'user'),
  'her-note': (w, id, text, n) => w.stores.herNote!.add(w.scope(id), { text, writtenAt: 10 + n, cutoffAt: 10 + n }),
  'moving-memory': (w, id, text, n) => (w.stores.movingMemory!.store as MovingMemoryStore).add(w.scope(id), { date: '2026-11-20', text, quoteRef: { at: 10 + n, role: 'user' }, chosenAt: 100 + n }),
  'her-day': (w, id, text, n) => coreOf(w).exclusive(() => (w.stores.herDay as HerDayStore).putDay(id, { ...emptyRecord(`2026-12-0${n}`), next: [text] })),
  relationship: (w, id, text) => (w.stores.relationship as Any).setNickname(id, text),
  rps: async (w, id) => { w.stores.rps!.finish(id, { at: Date.now(), origin: 'user', result: 'her', rounds: [{ her: 'rock', user: 'scissors', outcome: 'her' }] }, true); await w.stores.rps!.flush(); },
  feeding: async (w, id, text) => { w.stores.feeding!.note(id, { edible: true, name: text, category: '水果', liking: '喜欢', summary: text } as never, Date.now(), true); await w.stores.feeding!.flush(); },
  'song-memory': (w, id, text) => w.stores.songs!.restoreSongs(id, Buffer.from(JSON.stringify({ version: 1, songs: [], made: text })).toString('base64')),
  'listen-together': async (w, id, text, n) => { w.stores.listen!.recycleRestore(id, { segments: { items: [{ at: 0, value: { id: `${text}-${n}`, characterId: id, kind: 'music', startedAt: AT, lastHeardAt: AT + 1, endedAt: AT + 2, pieces: [], notedUpTo: AT + 2, notedAt: AT + 2 } }] }, notes: null, marks: [] } as never); await w.stores.listen!.core.flush(); },
  'watch-notes': (w, id, text, n) => w.stores.watch!.notes.add(id, { id: `late-${n}`, kind: 'frame', at: AT + n, text, keywords: [] }),
  hands: (w, id, _text, n) => w.stores.hands!.set(id, { ...emptyHandsLedger(), day: `2026-11-2${n}`, own: n }),
  'our-things': (w, id, text, n) => w.stores.ourThings!.add(id, { id: `late${n}`, at: AT + n, dir: 'fed', kind: 'snack', name: text, line: '' } as never, Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 200 }, (_, i) => i)])),
  'people-things': (w, id, text, n) => (w.stores.notes as Any).people.deps.store.save(id, { v: 1, joined: [['小李', text]], apart: [], removed: [`${text}${n}`], labels: [] }),
  'ambient-transcripts': (w, id, text, n) => (w.stores.ambient as Any).append(w.scope(id), { id: `late-${n}`, sessionId: 'session', mode: 'music', startedAt: AT, endedAt: AT + 1_000, text, language: { status: 'unknown', source: 'unverified' } } as never) as Promise<unknown>,
  'text-invitations': (w, id, text, n) => w.stores.textInvitations!.appendInitiative(w.scope(id), { id: `late-inv-${n}`, text, at: AT + n, origin: { kind: 'proactive', id: `late-inv-${n}`, at: AT + n, sources: ['text'], labels: ['本次文字纪念邀请'] } }) as Promise<unknown>,
  'special-day': (w, id, _text, n) => w.stores.specialDay!.recycleRestore(id, { items: [{ at: 0, value: [`${id}|2026-0${n}-01`, { kind: 'birthday', hints: 1, spoke: false, done: false, first: null, closed: false }] }] }),
  keepsakes: (w, id, _text, n) => w.stores.keepsakes!.recycleRestore(id, { character: { at: 0, value: { nextAt: 70 + n, lastForm: 'note', special: 1, occasional: 2, tell: null } }, specials: null, own: undefined }),
  'character-avatars': (w, id, text) => writeFile(path.join(w.directory, 'character-avatars', `${id}.png`), text),
  'her-life': (w, id, text) => saveInto(w, 'herLife', 'her-life.json', doc => { doc.characters[id] = { record: { day: text }, log: [] }; }),
  'reaction-dispositions': (w, id, text) => saveInto(w, 'reactions', 'reaction-dispositions.json', doc => { doc.characters[id] = { warmth: text }; }),
  'secret-signals': (w, id, text) => saveInto(w, 'secretSignals', 'secret-signals.json', doc => { doc.characters[id] = [{ id: 'late', say: text }]; }),
  'left-with-her': (w, id, text, n) => saveInto(w, 'leftWithHer', 'left-with-her.json', doc => { doc.characters[id] = { letters: [{ id: `late-${n}`, at: 1, text, hers: true }], untold: [] }; }),
  'said-words': (w, id, text, n) => saveInto(w, 'saidWords', 'said-words.json', doc => { doc.characters[id] = [{ id: `late-${n}`, scope: 'a'.repeat(64), turn: text, from: 0, to: 1, of: 1, at: 1, kept: 1 }]; }),
  'outage-lines': (w, _id, text) => saveInto(w, 'outageLines', 'outage-lines.json', doc => { doc.cards[keys.get(w)!['outage-lines']!] = { at: 9, lines: { note: text } }; }),
  'mood-word-notes': (w, _id, text) => saveInto(w, 'moodNotes', 'mood-word-notes.json', doc => { doc.cards[keys.get(w)!['mood-word-notes']!] = { at: 9, notes: { note: text } }; }),
  'her-own-folders': (w, id, text) => saveInto(w, 'ownFolders', 'her-own-folders.json', doc => { doc.chars[id] = { state: 'none', offeredDay: text }; }),
  'unbound-place': (w, id, text) => saveInto(w, 'places', 'unbound-place.json', doc => { doc.places[id] = { note: text }; }, 2),
  'unbound-default-place': (w, id, text) => saveInto(w, 'defaultPlaces', 'unbound-default-place.json', doc => { doc.places[id] = { note: text }; }, 2),
  'character-personalization': (w, id, text) => saveInto(w, 'personalizeLanguage', 'personalize-language.json', doc => { doc.entries.find((entry: Any) => entry.characterId === id)
    ? Object.assign(doc.entries.find((entry: Any) => entry.characterId === id), { profile: { about: text } }) : doc.entries.push({ characterId: id, revision: 1, profile: { about: text } }); }, 2),
  reminders: (w, id, text, n) => saveInto(w, 'reminders', 'reminders.json', doc => { doc.items.push({ id: `late-${n}`, characterId: id, dueAt: 4e12, what: text, guessed: false, createdAt: n, state: 'due', tries: 0, nextTryAt: 4e12 }); }),
  'voice-call-fillers': async (w, id, text, n) => { const folder = path.join(w.directory, 'voice-call-fillers', fillerFolderOf(id), 'voice1'); await mkdir(folder, { recursive: true }); await writeFile(path.join(folder, `late${n}.pcm`), text); },
};
const cores = new WeakMap<World, HerDayCore>();
const coreOf = (w: World): HerDayCore => {
  let core = cores.get(w);
  if (!core) cores.set(w, core = new HerDayCore({ store: w.stores.herDay as HerDayStore, currentCharacter: () => w.kept, characterExists: () => true, herOnScreen: () => true, power: () => null,
    lifeLog: () => [], lastStop: () => null, card: () => ({ language: 'zh-CN', bannedPhrases: [], text: '角色' }), looksLikeNote: () => false, now: () => Date.parse('2026-12-03T04:00:00Z'), calendar }));
  return core;
};
/** The rows the host's own card removal takes (cards-wiring.ts runs it and every card edit on one queue), and the bin's earlier entries (each its own). */
const ELSEWHERE: readonly RecycleId[] = ['character-cards', 'character-response', 'recycle-bin'];
const ROWS = recycleIds().filter(id => !ELSEWHERE.includes(id));
/** Their store runs no queue a save could be waiting in: the copy and the removal are one moment (or, the picture, one file written whole). */
const AT_ONCE: readonly RecycleId[] = ['memory-scopes', 'memory-notes', 'upcoming-marks', 'rps', 'feeding', 'listen-together', 'special-day', 'keepsakes', 'hands', 'character-avatars', 'voice-call-fillers'];

async function begin(directory: string): Promise<World> {
  const w = await world(directory);
  const store = new VectorStore(directory, 'm');
  vectorsOf.set(w, store);
  w.stores.semantic = { forgetCharacter: (id: string, around?: never) => store.forgetCharacter(id, around) } as never;
  w.stores.avatars = new CharacterAvatarStore(directory);
  const card = w.stores.cards!.getCard(w.doomed);
  keys.set(w, { 'outage-lines': outageKeyOf(card), 'mood-word-notes': moodKeyOf(card) });
  const names = ['herLife', 'reactions', 'outageLines', 'moodNotes', 'ownFolders', 'places', 'defaultPlaces', 'personalizeLanguage', 'secretSignals', 'leftWithHer', 'saidWords', 'reminders'];
  const each = Object.fromEntries(names.map(name => [name, stepQueue()]));
  queues.set(w, each);
  w.stores.inStep = Object.fromEntries(names.map(name => [name, { hold: each[name]!, held: () => {} }])) as never;
  const { upcoming, reviews } = w.stores.profiles!.companionStores() as Any; // their fixture files are placeholder bytes no store reads
  await upcoming.forget(userProfileScopeId(w.scope(w.doomed))); await reviews.forget(userProfileScopeId(w.scope(w.doomed)));
  await SAVES['upcoming-plans']!(w, w.doomed, '旧的', 0); await SAVES['period-reviews']!(w, w.doomed, '旧的', 0);
  return w;
}
/** What the row holds for the deleted character now, as its port copies it. */
const heldNow = async (w: World, id: RecycleId): Promise<unknown> => {
  const key = keys.get(w)![id];
  if (key) { // kept under her card's text: read by that key, which is there to read whether her card is or not
    const rel = `${id}.json`, cards = JSON.parse(await readFile(path.join(w.directory, rel), 'utf8')).cards;
    return Object.hasOwn(cards, key) ? { key, parts: { [rel]: { at: Object.keys(cards).indexOf(key), value: cards[key] } } } : null;
  }
  const port = recycleRegistry(w.stores)[id] as RecyclePort;
  return await (port.per === 'character' ? port.capture(w.doomed) : port.capture(w.scope(w.doomed))) ?? null;
};
const heldIn = (w: World, row: CapturedRow | undefined): unknown => !row ? null : row.per === 'character' ? row.value : row.values[w.scope(w.doomed).providerScope] ?? null;
const entryRows = async (w: World, entryId: string) => ((await w.stores.bin.read(entryId)).data as CharacterEntryData).rows;
/** Every word in a value, the files in it read out of their base64. */
function words(value: unknown): string {
  const out: string[] = [];
  const walk = (item: unknown): void => {
    if (typeof item === 'string') out.push(item, Buffer.from(item, 'base64').toString('utf8'));
    else if (item && typeof item === 'object') for (const [key, inner] of Object.entries(item)) { out.push(key); walk(inner); }
  };
  walk(value);
  return out.join('\n');
}
const binWords = async (w: World) => (await Promise.all(w.stores.bin.summaries(w.doomed).map(async entry => words((await w.stores.bin.read(entry.id)).data)))).join('\n');
/** Her ports, with `closing` run while her card is being removed: the app closes her conversation and switches away from her there, after the copies were made. */
const portsWith = (w: World, closing: () => unknown): CharacterRecyclePorts => { const ports = w.ports(recycleRegistry(w.stores)); return { ...ports, removeCard: async id => { await ports.removeCard(id); await closing(); } }; };

test('the rows tried here are all the rows her memories are in', () => { assert.deepEqual(ROWS.filter(id => !SAVES[id]), []); });

test('deleted, and every row of hers was saved to after its copy was made: the entry has each one as it was when it went', async () => withDirectory(async directory => {
  const w = await begin(directory);
  try {
    const last: Partial<Record<RecycleId, unknown>> = {};
    const ports = portsWith(w, async () => {
      for (const id of ROWS) {
        const before = await heldNow(w, id);
        await SAVES[id]!(w, w.doomed, '正好这时存的', 1);
        assert.equal(sameHeld(before, await heldNow(w, id)), false, `fixture: ${id} was saved to`);
      }
      for (const id of ROWS) last[id] = await heldNow(w, id);
    });
    const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, ports);
    await w.flush();
    assert.deepEqual(failed, []);
    const rows = await entryRows(w, entry.id);
    assert.deepEqual(ROWS.filter(id => !sameHeld(heldIn(w, rows[id]), last[id])), [], 'rows whose last save is not in the entry');
    for (const id of ROWS) assert.equal(await heldNow(w, id), null, `${id}: nothing of hers is left`);
    assert.equal(w.stores.bin.summaries(w.doomed).length, 1, 'one entry, not one for each time something newer turned up');
    const back = await restoreCharacterEntry(entry.id, w.ports(recycleRegistry(w.stores)));
    await w.flush();
    assert.deepEqual(back.failed, []);
    assert.deepEqual((await Promise.all(ROWS.map(async id => sameHeld(await heldNow(w, id), last[id]) ? '' : id))).filter(Boolean), [], 'found back as they were');
  } finally { await w.dispose(); }
}));

for (const id of ROWS.filter(row => !AT_ONCE.includes(row))) {
  test(`deleted while a save to ${id} is still waiting in its store's queue: it is in the entry, or still there`, async () => withDirectory(async directory => {
    const w = await begin(directory);
    try {
      let saved: Promise<unknown> = Promise.resolve();
      const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, portsWith(w, () => { saved = SAVES[id]!(w, w.doomed, '正好这时存的', 1).catch(() => undefined); }));
      await saved; await w.flush();
      const held = words(heldIn(w, (await entryRows(w, entry.id))[id]));
      assert.ok(held.includes('正好这时存的') || words(await heldNow(w, id)).includes('正好这时存的'), 'what was saved at that moment is in the bin or in its place');
    } finally { await w.dispose(); }
  }));
}

test('a row that was empty when she was deleted and got its first thing meanwhile goes into the entry too', async () => withDirectory(async directory => {
  const w = await begin(directory);
  try {
    await w.stores.hands!.forget(w.doomed); await w.stores.watch!.notes.forget(w.doomed);
    const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, portsWith(w, async () => { for (const id of ['hands', 'watch-notes'] as const) await SAVES[id]!(w, w.doomed, '第一条', 1); }));
    assert.deepEqual(failed, []);
    const rows = await entryRows(w, entry.id);
    assert.ok(heldIn(w, rows.hands) && words(heldIn(w, rows['watch-notes'])).includes('第一条'));
    for (const id of ['hands', 'watch-notes'] as const) assert.equal(await heldNow(w, id), null);
  } finally { await w.dispose(); }
}));

test('when the bin cannot take the newer copy, that row stays where it is and is named; the rest goes on', async () => withDirectory(async directory => {
  const w = await begin(directory);
  try {
    const bin = w.stores.bin, put = bin.put.bind(bin);
    let puts = 0;
    bin.put = (input, data) => (++puts > 1 ? Promise.reject(new Error('disk full')) : put(input, data));
    const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, portsWith(w, async () => { for (const id of ['hands', 'chat-memory', 'rps'] as const) await SAVES[id]!(w, w.doomed, '正好这时存的', 1); }));
    assert.deepEqual([...failed].sort(), ['chat-memory', 'hands', 'rps', 'upcoming-marks'].filter(id => failed.includes(id as RecycleId)).sort());
    for (const id of ['hands', 'chat-memory', 'rps'] as const) { assert.ok(failed.includes(id), `${id} is named`); assert.notEqual(await heldNow(w, id), null, `${id} is where it was`); }
    assert.ok(words(await heldNow(w, 'chat-memory')).includes('正好这时存的'));
    assert.equal(await heldNow(w, 'relationship'), null, 'the others went');
    assert.deepEqual(w.stores.bin.summaries(w.doomed).map(item => item.id), [entry.id], 'and the entry made first is still there');
  } finally { await w.dispose(); }
}));

test('found back over something newer, with a save to every row just after the copy of that was made: both are in the bin, the kept ones are back', async () => withDirectory(async directory => {
  const w = await begin(directory);
  try {
    const rowsTried = ROWS.filter(id => !['memory-notes', 'upcoming-marks', 'character-avatars', 'memory-scopes', 'speech-beats'].includes(id)); // these hang on the records that are gone, or are the card's own
    const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports(recycleRegistry(w.stores)));
    await w.flush();
    const wanted = await entryRows(w, entry.id);
    const mark = (id: RecycleId) => `正好${rowsTried.indexOf(id)}存的`;
    for (const id of rowsTried) await SAVES[id]!(w, w.doomed, '后来的', 1);
    const bin = w.stores.bin, put = bin.put.bind(bin);
    let done = false;
    bin.put = async (input, data) => {
      const made = await put(input, data);
      if (!done) { done = true; for (const id of rowsTried) await SAVES[id]!(w, w.doomed, mark(id), 2); }
      return made;
    };
    const back = await restoreCharacterEntry(entry.id, w.ports(recycleRegistry(w.stores)));
    bin.put = put;
    await w.flush();
    assert.ok(done && back.replaced, 'fixture: the save did happen in the window');
    assert.deepEqual(back.failed, []);
    assert.deepEqual((await Promise.all(rowsTried.filter(id => id !== 'reminders').map(async id => id === 'chat-memory' || sameHeld(await heldNow(w, id), heldIn(w, wanted[id])) ? '' : id))).filter(Boolean), [], 'the kept ones are back');
    // The user's reminders are added to, not exchanged (electron/memory/recycle/reminder-merge.ts): the kept ones and both newer ones are waiting, each once.
    const waiting = (row: unknown) => (row as { parts: Record<string, { items: { value: { what: string } }[] }> }).parts['reminders.json'].items.map(item => item.value.what);
    assert.deepEqual(waiting(await heldNow(w, 'reminders')).sort(), [...waiting(heldIn(w, wanted.reminders)), '后来的', mark('reminders')].sort(), 'every reminder is waiting, once');
    const kept = await binWords(w);
    const said = rowsTried.filter(id => !['rps', 'hands', 'special-day', 'keepsakes', 'reminders'].includes(id)); // these hold numbers, not words: the first test compares them whole; the reminders are looked at above
    assert.deepEqual(said.filter(id => !kept.includes(mark(id))), [], 'rows whose save at that moment is nowhere');
    const numbers = await entryRows(w, back.replaced!.id);
    assert.ok(words(heldIn(w, numbers.hands)).includes('2026-11-22') && words(heldIn(w, numbers['special-day'])).includes('2026-02-01'));
  } finally { await w.dispose(); }
}));

test('a save that lands after hers was cleared and before the kept copy is written goes into an entry of its own', async () => withDirectory(async directory => {
  const w = await begin(directory);
  try {
    const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports(recycleRegistry(w.stores)));
    await w.flush();
    const registry = { ...recycleRegistry(w.stores) } as Any;
    // The rows that are exchanged with the kept copy in one step: their save comes in right after the connections are back.
    const exchanged: RecycleId[] = ['upcoming-plans', 'period-reviews', 'her-note', 'moving-memory', 'her-day'], scopes = registry['memory-scopes'];
    assert.deepEqual(exchanged.filter(id => !registry[id].exchange), [], 'fixture');
    registry['memory-scopes'] = { ...scopes, restore: async (...args: Any[]) => { await scopes.restore(...args); for (const id of exchanged) await SAVES[id]!(w, w.doomed, `又插进来${exchanged.indexOf(id)}号`, 1); } };
    // 'relationship' is restored before 'hands' and 'watch-notes': the save comes in between.
    const relationship = registry.relationship;
    registry.relationship = { ...relationship, restore: async (...args: Any[]) => { await relationship.restore(...args); for (const id of ['hands', 'watch-notes', 'rps'] as const) await SAVES[id]!(w, w.doomed, '插进来的', 1); } };
    const back = await restoreCharacterEntry(entry.id, w.ports(registry));
    await w.flush();
    assert.deepEqual(back.failed, []);
    assert.ok(back.replaced, 'it is told that something was replaced');
    const kept = await binWords(w);
    assert.ok(kept.includes('插进来的') && kept.includes('2026-11-21'), 'both are in the bin');
    assert.deepEqual(exchanged.filter(id => !kept.includes(`又插进来${exchanged.indexOf(id)}号`)), [], 'rows whose save in between is nowhere');
    assert.ok((await readFile(path.join(directory, 'hands', `${w.doomed}.json`), 'utf8')).includes('2026-11-14'), 'and the kept ones are back');
    assert.ok((await readFile(path.join(directory, 'watch-notes', `${characterKey(w.doomed)}.json`), 'utf8')).includes('一起看的一段'));
  } finally { await w.dispose(); }
}));
