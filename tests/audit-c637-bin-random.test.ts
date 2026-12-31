// Writing, deleting, finding back, letting time pass, being deleted and found back as a whole, and a disk that refuses now and then, in any order, against a plain
// list of everything ever written ("never deleted"). docs/claude/2026-12-24-audit-c637-638-bin.md. After every step: a thing is with her or in the bin (or its time
// there ran out); what was told as back is back, and in the file; what was told as failed still has its entry. At the end everything still in the bin is found
// back and the stores, read again from the disk, hold exactly the list. Real stores (tests/helpers/i144-world.ts), made-up data.
// By hand: C637_SEEDS=200 C637_STEPS=400 node scripts/dev/heavy.mjs --label c637-random -- node node_modules/tsx/dist/cli.mjs --test tests/audit-c637-bin-random.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { RpsStore } from '../electron/initiative/rps/store';
import { KeywordIndexStore, characterKey } from '../electron/memory/memory-keywords/store';
import { createRecycleHost } from '../electron/memory/recycle-wiring';
import { takeChatRecord, takeHerNickname, takeObjectNote } from '../electron/memory/recycle/items-wiring';
import { RelationshipHost } from '../electron/memory/relationship/host';
import { MemoryNotesStore } from '../electron/memory/memory-notes/store';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { fakeNoteBody } from '../shared/memory/memory-notes/fake';
import { withDirectory, world } from './helpers/i144-world';

const DAY = 86_400_000, SEEDS = Number(process.env.C637_SEEDS ?? 2), STEPS = Number(process.env.C637_STEPS ?? 120), FIRST = Number(process.env.C637_FIRST ?? 1), LIMIT = 3 * 1024 ** 3;
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
type Kind = 'margin' | 'name' | 'listen' | 'chat' | 'note' | 'game';
type Row = 'relationship' | 'rps' | 'listen' | 'notes' | 'keywords' | 'bin';

async function run(seed: number, directory: string): Promise<{ done: Record<string, number> }> {
  const w = await world(directory), r = random(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const log: string[] = [], done: Record<string, number> = {}, count = (what: string) => { done[what] = (done[what] ?? 0) + 1; };
  const ids = [w.kept, w.doomed] as const, bin = w.stores.bin;
  // ---- the disk ----
  const refuses = new Set<Row>(), or = (row: Row) => { if (refuses.has(row)) throw new Error('disk full (made up)'); };
  const relationship = new RelationshipHost({ directory, developerMode: () => false, write: async (file, data) => { or('relationship'); await atomicWriteFile(file, data); } });
  w.stores.relationship = relationship;
  type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
  (w.stores.rps as Any).options.write = async (file: string, data: string) => { or('rps'); await atomicWriteFile(file, data); };
  { const store = (w.stores.listen as Any).store, save = store.save.bind(store); store.save = async (file: unknown) => { or('listen'); await save(file); }; }
  { const store = (w.stores.notes as Any).store, save = store.save.bind(store); store.save = async (file: unknown) => { or('notes'); await save(file); }; }
  { const store = (w.stores.keywords as Any).store, write = store.write; store.write = async (file: string, data: string) => { or('keywords'); await write(file, data); }; }
  { const put = bin.put.bind(bin); bin.put = async (...args) => { or('bin'); return put(...args); }; }
  let t = Date.now();
  (bin as Any).now = () => t;
  const host = createRecycleHost({ bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '某人', providerScopes: id => w.ports().providerScopes(id),
    cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not here')), change: (_k: RecycleEntryKind | 'delete-character', _i: string, go: () => Promise<never>) => go() });

  // ---- the list ----
  const list = new Map<string, { kind: Kind; owner: string; id: string }>(), key = (kind: Kind, owner: string, id: string) => `${kind}|${owner}|${id}`;
  const add = (kind: Kind, owner: string, id: string) => { list.set(key(kind, owner, id), { kind, owner, id }); };
  /** What each entry of the bin that this run made holds. */
  const holds = new Map<string, { owner: string; keys: string[] }>();
  let whole: { entry: string; keys: string[] } | null = null, nested: string[] = []; // she as a whole is in the bin, with these entries of hers
  const read = async (relationshipNow: RelationshipHost, rps: RpsStore, notes: Any, listen: Any, words: (id: string) => Promise<{ has(id: string): boolean }>): Promise<Set<string>> => {
    const out = new Set<string>();
    for (const id of ids) {
      await relationshipNow.ensure(id);
      for (const note of await relationshipNow.objectNotes(id)) out.add(key('margin', id, note.id));
      for (const name of relationshipNow.herNicknames(id)) out.add(key('name', id, name));
      for (const game of rps.games(id)) out.add(key('game', id, String(game.at)));
      const index = await words(id);
      for (const record of w.stores.memory.recordIds(w.scope(id))) { out.add(key('chat', id, record)); if (notes.has(record) && index.has(record)) out.add(key('note', id, record)); }
    }
    for (const note of listen as { id: string; characterId: string }[]) out.add(key('listen', note.characterId, note.id));
    return out;
  };
  const notesNow = () => new Set(w.stores.notes!.core.written().filter(note => w.stores.notes!.core.traits(note.recordId)).map(note => note.recordId));
  const live = async () => read(relationship, w.stores.rps!, notesNow(), (w.stores.listen as Any).core.file.notes, async id => { await w.stores.keywords!.ensure(id); return w.stores.keywords!.index(id)!; });

  for (const item of await live()) { const [kind, owner, id] = item.split('|') as [Kind, string, string]; add(kind, owner, id); }
  let made = 0, chats = 0;
  const later = Date.UTC(2026, 10, 10, 19), now = Date.now();
  const write: Record<Exclude<Kind, 'note'>, (owner: string) => Promise<void>> = {
    margin: async owner => { const before = new Set((await relationship.objectNotes(owner)).map(note => note.id)); await relationship.addObjectNotes(owner, [`note|${1 + made % 40}|写在页边的第 ${++made} 条`]);
      for (const note of await relationship.objectNotes(owner)) if (!before.has(note.id)) add('margin', owner, note.id); },
    // Ten names in all, so the table is never full here (a full one has its own test) and a deleted one may be said again.
    name: async owner => { const name = `名${Math.floor(r() * 9)}`; await relationship.addHerNickname(owner, name); add('name', owner, name); },
    game: async owner => { const at = now + ++made; w.stores.rps!.finish(owner, { at, origin: 'user', result: 'her', rounds: [{ her: 'rock', user: 'scissors', outcome: 'her' }] }, true);
      for (const old of [...list.values()].filter(item => item.kind === 'game' && item.owner === owner).slice(0, -59)) list.delete(key('game', owner, old.id)); add('game', owner, String(at)); },
    listen: async owner => { const n = ++made, id = `ln-r${n}`; w.stores.listen!.recycleRestore(owner, { segments: null, marks: [], notes: { items: [{ at: n, value: { id, characterId: owner, segmentId: `r${n}`, kind: 'music', startedAt: n, endedAt: n + 2,
      local: true, languages: [], createdAt: n, updatedAt: n, rolls: 0, talkedAt: null, what: '一首歌', gist: '安静的钢琴', mood: '平静', points: [], mention: '', hook: '' } }] } } as never); add('listen', owner, id); },
    chat: async owner => { // a chat, its note and the note's keywords
      const scope = w.scope(owner), before = new Set(w.stores.memory.recordIds(scope)), turn = `r-${++chats}`, at = later + chats * 20_000;
      await w.stores.memory.beginTurn(scope, { id: turn, userText: `第 ${chats} 回聊天，去吃拉面`, at, conversationId: `c-${turn}` });
      await w.stores.memory.appendAssistant(scope, turn, '嗯，我记着呢。', at + 1_000); await w.stores.memory.finishTurn(scope, turn, 'complete', at + 2_000); await w.stores.memory.seal(scope);
      const id = w.stores.memory.recordIds(scope).find(item => !before.has(item))!;
      add('chat', owner, id);
      await w.stores.notes!.recycleRestore({ notes: { items: [{ at: 999, value: { recordId: id, source: 's', segmentAt: at, writtenAt: at, body: fakeNoteBody({ title: `第 ${chats} 回` }) } as never }] }, deleted: null, parked: null, failed: null });
      if (await w.stores.keywords!.set(owner, id, 'chat', at, [{ term: `词${chats}`, kind: 'object', weight: 1, aliases: [] }])) add('note', owner, id); },
  };
  const remove: Record<Exclude<Kind, 'game'>, (owner: string, id: string) => Promise<unknown>> = {
    margin: (owner, id) => host.recycled(() => takeObjectNote(w.stores, owner, id), () => relationship.removeObjectNote(owner, id)),
    name: (owner, id) => host.recycled(() => takeHerNickname(w.stores, owner, id), () => relationship.removeHerNickname(owner, id)),
    listen: (_owner, id) => host.deleteListenNote(id),
    note: (_owner, id) => host.deleteMemoryNote(id),
    chat: (owner, id) => host.recycled(() => takeChatRecord(w.stores, w.scope(owner), id, 'conversation'), () => w.stores.memory.delete(w.scope(owner), id), gone => gone),
  };
  const offered = () => new Set(bin.summaries().map(entry => entry.id));
  const fail = (why: string): never => { throw new Error(`seed ${seed}: ${why}\n${log.slice(-Number(process.env.C637_LOG ?? 14)).join('\n')}`); };
  /** Their time ran out: what they held is over, unless it is with her (a deletion that failed half-way leaves its entry) or another entry has it. */
  const sweep = async () => { const there = offered(), here = await live();
    const over = (entry: string) => { const keys = holds.get(entry)?.keys ?? []; holds.delete(entry); for (const item of keys) if (!here.has(item) && ![...holds.values()].some(held => held.keys.includes(item))) list.delete(item); };
    for (const [entry, held] of [...holds]) if (!there.has(entry) && !(whole && held.owner === w.doomed)) over(entry);
    if (whole && !there.has(whole.entry)) { for (const item of whole.keys) list.delete(item); for (const entry of nested) over(entry); whole = null; nested = []; for (const [item, one] of [...list]) if (one.owner === w.doomed) list.delete(item); lost = true; } };
  let lost = false; // her own entry ran out: she is gone for good
  const check = async () => {
    const here = await live(), held = new Set([...holds.values()].flatMap(entry => entry.keys));
    for (const item of whole?.keys ?? []) held.add(item);
    for (const item of list.keys()) if (!here.has(item) && !held.has(item)) fail(`${item} is neither with her nor in the bin`);
    for (const item of here) if (!list.has(item) && !(lost && item.includes(w.doomed))) fail(`${item} is there although it was over`);
  };
  const back = async (entry: string): Promise<boolean> => {
    if (whole?.entry === entry) {
      const outcome = await host.restore(entry).catch(error => ({ failed: [String(error)] }));
      if (outcome.failed.length) { if (!offered().has(entry)) fail(`she did not come back whole (${outcome.failed}) and her entry is gone`); log.push(`  not whole: ${outcome.failed}`); count('she not whole'); return false; }
      const keys = whole.keys; whole = null; nested = []; await sweep();
      const here = await live();
      for (const item of keys) if (list.has(item) && !here.has(item) && ![...holds.values()].some(held => held.keys.includes(item))) fail(`${item} did not come back with her`);
      count('she back'); return true;
    }
    const held = holds.get(entry)!;
    try { await host.restore(entry); }
    catch (error) { if (!offered().has(entry)) fail(`found back failed (${error}) and the entry is gone`); log.push(`  refused: ${error instanceof Error ? error.message : error}`); count('refused'); return false; }
    if (offered().has(entry)) fail('told as back and still in the bin');
    holds.delete(entry);
    const here = await live();
    for (const item of held.keys) if (list.has(item) && !here.has(item) && ![...holds.values()].some(other => other.keys.includes(item))) fail(`${item} was told as back and is not there`);
    count('back'); return true;
  };

  try {
    await check();
    for (let step = 0; step < STEPS; step++) {
      if (process.memoryUsage().rss > LIMIT) { console.error(`stopped at seed ${seed}, step ${step}: over 3 GB`); process.exit(3); }
      refuses.clear();
      if (r() < 0.25) for (const row of ['relationship', 'rps', 'listen', 'notes', 'keywords', 'bin'] as const) if (r() < 0.4) refuses.add(row);
      const herself = whole === null && !lost, owner = herself && r() < 0.5 ? w.doomed : w.kept, dice = r();
      if (dice < 0.3) { // writing: a refusing disk is the stores' own matter here (tried again with the next write), so it is let be
        refuses.clear(); const kind = pick(['margin', 'name', 'game', 'listen', 'chat'] as const);
        log.push(`${step} write ${kind} ${owner === w.kept ? 'kept' : 'her'}`); await write[kind](owner); await w.stores.rps!.flush(); await w.stores.listen!.core.flush(); count('write'); // written while the disk is well: a match saved after its answer would meet the next step's refusal
      } else if (dice < 0.58) {
        const here = await live(), some = [...here].map(item => item.split('|') as [Kind, string, string]).filter(([kind, whose]) => kind !== 'game' && whose === (kind === 'listen' || kind === 'note' ? w.kept : owner));
        if (!some.length) continue;
        const [kind, whose, id] = pick(some), before = offered();
        log.push(`${step} delete ${kind} ${id} ${[...refuses]}`);
        // A chat goes with its note when it has one.
        const keys = [key(kind, whose, id), ...(kind === 'chat' && here.has(key('note', whose, id)) ? [key('note', whose, id)] : [])];
        let failed = false; try { await remove[kind as 'margin'](whose, id); } catch (error) { failed = true; log.push(`  failed: ${error instanceof Error ? error.message : error}`); count('delete failed'); }
        await w.stores.keywords!.entry(whose, 'nothing'); // the keywords' own queue
        for (const entry of offered()) if (!before.has(entry)) holds.set(entry, { owner: whose, keys });
        if (!failed && (await live()).has(keys[0]!)) fail(`${keys[0]} was told as deleted and is still there`);
        if (failed && !(await live()).has(keys[0]!)) fail(`${keys[0]} was told as not deleted and is gone`);
        count('delete');
      } else if (dice < 0.86) {
        const some = [...holds].filter(([, held]) => !(whole && held.owner === w.doomed)).map(([entry]) => entry); if (whole) some.push(whole.entry, whole.entry);
        if (!some.length) continue;
        const entry = pick(some); log.push(`${step} back ${whole?.entry === entry ? 'her' : holds.get(entry)!.keys} ${[...refuses]}`); await back(entry);
      } else if (dice < 0.94) {
        const days = r() * 2.5; log.push(`${step} ${days.toFixed(1)} days`); t += days * DAY; await bin.purge(); await sweep(); count('days');
      } else if (herself) {
        const here = await live(), before = offered(), mine = [...holds].filter(([, held]) => held.owner === w.doomed).map(([entry]) => entry);
        refuses.delete('notes'); log.push(`${step} delete her ${[...refuses]}`);
        const keys = [...here].filter(item => item.split('|')[1] === w.doomed);
        try { await host.deleteCharacter(w.doomed, true, async () => { await w.ports().removeCard(w.doomed); }); }
        catch (error) { log.push(`  failed: ${error}`); if ([...offered()].some(entry => !before.has(entry))) fail('nothing was deleted and an entry is left'); count('she not deleted'); await check(); continue; }
        const entry = [...offered()].find(item => !before.has(item))!;
        whole = { entry, keys }; nested = mine; count('she deleted');
      }
      refuses.clear();
      await check();
    }
    // ---- the end: everything that can come back does, and the disk says the same ----
    refuses.clear(); log.push('the end');
    for (let more = true; more;) { more = false; if (whole && await back(whole.entry)) more = true; for (const entry of [...holds.keys()]) if (holds.has(entry) && await back(entry)) more = true; }
    for (const [entry, held] of holds) if (!held.keys.every(item => item.startsWith('note|') && !list.has(item.replace('note|', 'chat|')))) fail(`${held.keys} can no longer be found back (${entry})`);
    for (const held of holds.values()) for (const item of held.keys) list.delete(item); // a note whose chat is over: refused, and said so
    await check(); await w.flush();
    const rps = new RpsStore({ file: () => path.join(directory, 'rps.json') }); await rps.load();
    const words = new KeywordIndexStore(directory), saved = await new MemoryNotesStore(directory).load();
    const gone = new Set([...saved.deleted, ...(saved.parked ?? []).map(item => item.recordId)]), listen = JSON.parse(await readFile(path.join(directory, 'listen-together.json'), 'utf8')) as { notes: unknown };
    const again = await read(new RelationshipHost({ directory, developerMode: () => false }), rps, new Set(saved.notes.map(note => note.recordId).filter(id => !gone.has(id))), listen.notes, id => words.load(id));
    assert.deepEqual([...again].filter(item => !(lost && item.includes(w.doomed))).sort(), [...list.keys()].sort(), `seed ${seed}: the disk and the list`);
    assert.ok(characterKey(w.kept));
    return { done };
  } finally { refuses.clear(); await w.dispose(); }
}

test(`c637 · written, deleted, found back, out of time, deleted whole and a refusing disk, in any order: ${SEEDS} × ${STEPS} steps against the list that never lost anything`, async () => {
  const total: Record<string, number> = {};
  for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
    const { done } = await withDirectory(directory => run(seed, directory));
    for (const [what, n] of Object.entries(done)) total[what] = (total[what] ?? 0) + n;
    if (SEEDS > 5) console.log(`seed ${seed} ok, ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
  }
  if (SEEDS > 5) console.log(JSON.stringify(total));
  for (const what of ['write', 'delete', 'back', 'days', 'she deleted', 'she back']) assert.ok(total[what], `the run did ${what}`);
});
