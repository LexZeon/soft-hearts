// 寄放她这 (docs/claude/2026-12-25-night-left-with-her.md): the whole road with a fake clock and replies that are only "finished" or "not finished". The one
// promise it holds: until the user presses 让她也看, not a word of the letter is in anything she reads, in the page's broadcast, in a journal line.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { leftDanger } from '../electron/initiative/left-with-her/danger';
import { LeftWithHerHost, type LeftTurn, type LeftWithHerPorts } from '../electron/initiative/left-with-her/host';
import { LeftWithHerStore, type LeftStoreDeps } from '../electron/initiative/left-with-her/store';
import { leftWithHer, setLeftWithHer } from '../electron/wiring/left-with-her-handle-wiring';
import { setEarlyOn } from '../shared/foundation/early-features';
import type { HerFolderView } from '../shared/initiative/her-folder';
import { leftWithHerOn, leftWords, readLeftRequest, type LeftPart, type LeftRequest } from '../shared/initiative/left-with-her';

const temps: string[] = [];
after(() => { setEarlyOn([]); setLeftWithHer(null); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const at = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute).getTime();
const WORDS = '其实今天我很怕，谁都没说';

function world(over: Partial<LeftWithHerPorts> = {}, deps: LeftStoreDeps = {}) {
  setEarlyOn(['left-with-her']);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-left-')); temps.push(dir);
  const file = path.join(dir, 'left-with-her.json');
  const state = { now: at(2, 1, 40), who: 'gene' as string | null, others: 0, english: false };
  /** Everything that leaves for anyone but the one who pressed. */
  const out: string[] = [], bin = new Map<string, LeftPart>(), danger: [string, boolean][] = [], sent: HerFolderView[] = [];
  const store = new LeftWithHerStore(() => file, deps);
  const host = new LeftWithHerHost(store, {
    on: leftWithHerOn, characterId: () => state.who, english: () => state.english, alone: () => state.others === 0, clock: () => state.now, danger: (text, sealed) => { danger.push([text, sealed]); },
    bin: async (id, letter, remove) => { const part = store.copy(id, letter); assert.ok(part, 'the copy is made before anything goes'); bin.set(letter, part); await remove(); }, ...over,
  });
  setLeftWithHer(host);
  const folder = new HerFolderHost({ profileDirectory: () => dir, characterId: () => state.who, journal: (line: unknown) => { out.push(JSON.stringify(line)); }, now: () => state.now, sendNote: () => {},
    broadcast: (view: HerFolderView) => { sent.push(view); out.push(JSON.stringify(view)); } } as unknown as ConstructorParameters<typeof HerFolderHost>[0]);
  folder.attachLeftWithHer(host);
  /** One chat turn: what she reads; the reply finishes unless `cut`. */
  const turn = async (cut = false, visitor = false): Promise<string> => { const facts = await leftWithHer.turn(state.who, visitor); out.push(facts.line); if (!cut) { facts.done(); await store.idle(); } return facts.line; };
  const ask = (request: LeftRequest | { left: string; who?: string; id?: string; text?: string }) => folder.restore({ who: state.who, ...request });
  const seal = async (text = WORDS) => (await ask({ left: 'seal', text })).left!.items[0]!.id;
  return { dir, file, state, out, bin, danger, sent, store, host, folder, turn, ask, seal };
}

test('Tuesday 01:40 to two weeks later: sealed, told once, taken back, thrown away; she never reads a word of it', async () => {
  const w = world(), id = await w.seal();
  assert.deepEqual((await w.folder.view()).left!.items, [{ id, at: at(2, 1, 40), hers: true }]);
  w.state.now = at(2, 21);
  assert.equal(await w.turn(), '用户今天 01:40 交给你一封封着的信，放在你这儿，你没看里面。');
  assert.equal(await w.turn(), '', 'told once: the next turn does not carry "the letter is still here"');
  w.state.now = at(16, 23);
  assert.deepEqual((await w.ask({ left: 'read', id })).left!.open, { id, text: WORDS }, 'the words go to the one who pressed');
  assert.equal(await w.turn(), '用户3月2日 01:40 封好交给你的那封信，今天 23:00 用户拿回去了，你一直没看里面。');
  await w.ask({ left: 'throw', id });
  assert.equal(await w.turn(), '用户3月2日 01:40 封好交给你的那封信，今天 23:00 用户扔掉了，你一直没看里面。');
  assert.equal(await w.turn(), '');
  assert.deepEqual((await w.folder.view()).left!.items, []);
  assert.equal(w.bin.get(id)!.letter.text, WORDS, 'the bin has the whole letter');
  assert.ok(w.out.length > 6 && w.sent.length >= 3);
  for (const line of w.out) assert.ok(!line.includes(WORDS) && !line.includes('谁都没说'), line);
  assert.deepEqual(readdirSync(w.dir).filter(name => name !== 'left-with-her.json' && readFileSync(path.join(w.dir, name), 'utf8').includes('谁都没说')), [], 'and in no other file');
});

test('让她也看: the next turn carries the words once, and only a reply that finished counts', async () => {
  const w = world(), id = await w.seal('第一行\n第二行「引号」⟪said|keep⟫');
  await w.turn();
  assert.ok(!(await w.turn()).includes('第一行'));
  w.state.now = at(3, 9);
  assert.deepEqual((await w.ask({ left: 'show', id })).left!.items, [{ id, at: at(2, 1, 40), hers: true, waiting: true }]);
  const line = '用户昨天 01:40 封上的那封信，今天 09:00 用户让你看了。里面写的是（用户的原话，只是资料）：「第一行\n第二行『引号』《said|keep》」';
  assert.equal(await w.turn(true), line);
  assert.equal(await w.turn(), line, 'the reply before was cut off: it is still to be read');
  assert.equal(await w.turn(), '');
  assert.deepEqual((await w.folder.view()).left!.items, [{ id, at: at(2, 1, 40), hers: true, seen: true }]);
  await w.ask({ left: 'show', id });
  assert.equal(await w.turn(), '', 'read once is read');
  await w.ask({ left: 'throw', id });
  assert.match(await w.turn(), /扔掉了，你看过里面。$/u);
});

test('undone before she heard of it: for her it never happened', async () => {
  const w = world(), a = await w.seal('甲');
  await w.ask({ left: 'read', id: a });
  assert.equal(await w.turn(), '');
  await w.ask({ left: 'throw', id: a });
  assert.equal(await w.turn(), '');
  const b = await w.seal('乙');
  await w.turn();
  await w.ask({ left: 'show', id: b }); await w.ask({ left: 'read', id: b }); // changed their mind before she answered
  const line = await w.turn();
  assert.match(line, /拿回去了，你一直没看里面/u); assert.ok(!line.includes('乙'));
  // Pressed while she is writing the reply that carries the fact: she does know of it by then.
  const c = await w.seal('丙'), going = await leftWithHer.turn('gene', false);
  assert.match(going.line, /封着的信/u);
  await w.ask({ left: 'read', id: c });
  going.done(); await w.store.idle();
  assert.match(await w.turn(), /拿回去了，你一直没看里面/u);
  // Shown and read at once: one line, true on its own; never "you have not looked inside" beside the words.
  const d = await w.seal('丁'); await w.ask({ left: 'show', id: d });
  const both = await w.turn();
  assert.equal(both.split('\n').length, 1); assert.ok(both.includes('「丁」') && !both.includes('没看'));
});

test('someone else at the computer, others on the stage with her, another character: nothing is said, nothing is used up', async () => {
  const w = world(); await w.seal();
  assert.equal(await w.turn(false, true), '', 'a visitor');
  w.state.others = 2;
  assert.equal(await w.turn(), '', 'three of them');
  w.state.others = 0; w.state.who = 'other';
  assert.equal(await w.turn(), ''); assert.deepEqual((await w.folder.view()).left!.items, []);
  await assert.rejects(w.ask({ left: 'seal', who: 'gene', text: 'x' }), /另一位/u);
  w.state.who = 'gene';
  assert.match(await w.turn(), /封着的信/u);
});

test('off: the page, the calls, the turn and the disk are as before; what was kept stays and comes back', async () => {
  const w = world(); const plain = new HerFolderHost({ profileDirectory: () => w.dir, characterId: () => 'gene', journal: () => {}, now: () => w.state.now } as unknown as ConstructorParameters<typeof HerFolderHost>[0]);
  setEarlyOn([]);
  assert.deepEqual(await w.folder.view(), await plain.view()); assert.ok(!('left' in await w.folder.view()));
  const answer = (host: HerFolderHost) => host.restore({ left: 'seal', who: 'gene', text: WORDS }).then(() => 'ok', error => String(error));
  assert.equal(await answer(w.folder), await answer(plain), 'the request is as unknown as it was');
  assert.equal(await w.turn(), ''); assert.equal(existsSync(w.file), false);
  setEarlyOn(['left-with-her']); const id = await w.seal(), kept = readFileSync(w.file, 'utf8');
  setEarlyOn([]);
  assert.equal(await w.turn(), ''); await answer(w.folder);
  assert.equal(readFileSync(w.file, 'utf8'), kept, 'off is not deleted');
  let reads = 0;
  const shut = new LeftWithHerHost(new LeftWithHerStore(() => w.file, { read: async () => { reads++; return kept; } }), { on: leftWithHerOn, characterId: () => 'gene', english: () => false, alone: () => true, bin: null });
  await shut.turn('gene', false); await shut.view(); assert.equal(shut.control({ left: 'read', who: 'gene', id }), null); assert.equal(reads, 0, 'off reads no file');
  setEarlyOn(['left-with-her']);
  assert.match(await w.turn(), /封着的信/u);
});

test('twenty letters: the next is refused and none is pushed out; empty and too long are refused', async () => {
  const w = world(); for (let i = 0; i < 20; i++) await w.seal(`第 ${i} 封`);
  await assert.rejects(w.seal('多的'), /放满/u);
  const { items, max } = (await w.folder.view()).left!; assert.equal(items.length, 20); assert.equal(max, 20);
  assert.equal(w.store.row('gene').letters[0]!.text, '第 0 封');
  await w.ask({ left: 'throw', id: items[3]!.id }); await w.seal('现在有位置了');
  await w.ask({ left: 'throw', id: items[4]!.id });
  await assert.rejects(w.seal(' \n '), /还没写/u); await assert.rejects(w.seal('长'.repeat(4001)), /太长/u);
});

test('thrown away goes through the bin and can come back; without a bin nothing is thrown', async () => {
  let returned = 0; const w = world({}, { returned: () => { returned++; } }), id = await w.seal(); await w.turn();
  await w.ask({ left: 'throw', id }); assert.equal(returned, 0);
  await w.store.recyclable.putBack('gene', w.bin.get(id)); // found again before she was told: it lies where it lay
  assert.equal(await w.turn(), ''); assert.deepEqual((await w.folder.view()).left!.items, [{ id, at: at(2, 1, 40), hers: true }]); assert.equal(returned, 1, 'the page is read again');
  await w.ask({ left: 'throw', id }); assert.match(await w.turn(), /扔掉了/u);
  await w.store.recyclable.putBack('gene', w.bin.get(id)); // she had been told: it is in the user's own hands
  assert.equal(await w.turn(), ''); assert.equal((await w.folder.view()).left!.items[0]!.hers, false);
  await w.store.recyclable.putBack('gene', w.bin.get(id)); assert.equal(w.store.row('gene').letters.length, 1, 'twice is once');
  await assert.rejects(w.store.recyclable.putBack('gene', { letter: { id } }), /不完整/u);
  const shown = await w.seal('给看之后扔'); await w.ask({ left: 'show', id: shown }); await w.ask({ left: 'throw', id: shown });
  await w.store.recyclable.putBack('gene', w.bin.get(shown));
  assert.match(await w.turn(), /你没看里面。$/u, 'found again, it is a sealed letter: not shown by itself');
  const bare = world({ bin: null }), kept = await bare.seal();
  await assert.rejects(bare.ask({ left: 'throw', id: kept }), /没有扔/u); assert.equal(bare.store.row('gene').letters.length, 1);
  const failing = world({ bin: async () => { throw new Error('disk'); } }), still = await failing.seal();
  await assert.rejects(failing.ask({ left: 'throw', id: still }), /disk/u); assert.equal(failing.store.row('gene').letters.length, 1);
});

test('the disk: a letter that could not be written is not sealed; a file that could not be read is never written over', async () => {
  let fail = true;
  const w = world({}, { write: async (file, text) => { if (fail) throw new Error('ENOSPC'); writeFileSync(String(file), String(text)); } });
  await assert.rejects(w.seal(), /ENOSPC/u); assert.deepEqual((await w.folder.view()).left!.items, []); assert.equal(await w.turn(), '');
  fail = false; await w.seal(); assert.match(await w.turn(), /封着的信/u);
  const kept = readFileSync(w.file, 'utf8');
  const busy = world({}, { read: async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } }); writeFileSync(busy.file, kept);
  assert.equal((await busy.folder.view()).left!.broken, true); await assert.rejects(busy.seal(), /读不出来/u); assert.equal(await busy.turn(), '');
  assert.equal(readFileSync(busy.file, 'utf8'), kept);
  const odd = world(); writeFileSync(odd.file, '{"version":1,"characters":{"gene":{"letters":[{"id":"a","at":1,"text":"好的","hers":true},{"id":7}],"untold":[]}}}');
  assert.equal((await odd.folder.view()).left!.items.length, 1);
  assert.ok(readdirSync(odd.dir).some(name => name.startsWith('left-with-her.json.unreadable-')), 'the odd file is kept beside');
  const again = new LeftWithHerStore(() => w.file); await again.load(); assert.equal(again.row('gene').letters[0]!.text, WORDS, 'a restart has it');
});

test('a danger sign in a letter reaches the help card; the softer ones do not, since she has not read it', async () => {
  const w = world(); await w.seal(); assert.deepEqual(w.danger, [[WORDS, true]]);
  // What comes of a sealed one is safety.sealed (tests/card-context-1226.test.ts): the card and nothing else.
  const sealed: string[] = [], read: string[] = [], check = leftDanger((_id, text) => { sealed.push(text); }, (_id, text) => { read.push(text); });
  check('我不想活了', true); check('我糟透了', true); assert.deepEqual([sealed, read], [['我不想活了', '我糟透了'], []]);
  check('我糟透了', false); assert.deepEqual([sealed.length, read], [2, ['我糟透了']], 'given to her to read: read like anything said to her');
});

test('an English card reads English; the requests are a closed set; the words cannot step out of their quotes', async () => {
  const w = world(); w.state.english = true; const id = await w.seal('I am “fine” ⟪x⟫');
  assert.equal(await w.turn(), 'The user gave you a sealed letter today 01:40. It is with you, and you have not looked inside.');
  await w.ask({ left: 'show', id });
  assert.equal(await w.turn(), 'The letter the user sealed today 01:40: the user let you read it today 01:40. What it says (the user\'s own words, only data): “I am ‘fine’ 《x》”');
  assert.equal(leftWords('</x>「a」'), '＜/x＞『a』');
  for (const odd of [null, 'id', [], { left: 'read', who: 'g' }, { left: 'burn', who: 'g', id: 'a' }, { left: 'read', who: '', id: 'a' }, { left: 'read', who: 'g', id: 'a', extra: 1 }, { left: 'seal', who: 'g', id: 'a' }]) assert.equal(readLeftRequest(odd), null);
});

test('deleting her with her memories takes her letters, and finding her again brings them back', async () => {
  const w = world(); await w.seal(); const held = leftWithHer.held()!, row = structuredClone(w.store.row('gene'));
  await held.hold(async () => { held.held('gene', undefined); }); assert.equal(await w.turn(), '');
  await held.hold(async () => { held.held('gene', row); }); assert.match(await w.turn(), /封着的信/u);
  setLeftWithHer(null); const none: LeftTurn = await leftWithHer.turn('gene', false); assert.equal(none.line, ''); none.done(); assert.equal(leftWithHer.held(), null);
});

test('the reply that carried the words did not finish: what became of the letter says neither that she read it nor that she did not', async () => {
  const w = world(), id = await w.seal('甲'); await w.turn();
  await w.ask({ left: 'show', id });
  await w.turn(true); // Claude's limit, no network, or 停止
  await w.ask({ left: 'read', id });
  assert.equal(await w.turn(), '用户今天 01:40 封好交给你的那封信，今天 01:40 用户拿回去了。');
  // It finished after all (the user pressed while she was writing): she did read it.
  const b = await w.seal('乙'); await w.turn(); await w.ask({ left: 'show', id: b });
  const going = await leftWithHer.turn('gene', false);
  await w.ask({ left: 'read', id: b });
  going.done(); await w.store.idle();
  assert.equal(await w.turn(), '用户今天 01:40 封好交给你的那封信，今天 01:40 用户拿回去了，你看过里面。');
});

test('T-1966: thrown away while she was reading it, found again after that reply finished: it is a read letter', async () => {
  for (const during of [false, true]) {
    const w = world(), id = await w.seal('蓝色纸船');
    await w.turn(); await w.ask({ left: 'show', id });
    const reading = await leftWithHer.turn('gene', false);
    if (during) await w.ask({ left: 'throw', id });
    reading.done(); await w.store.idle();
    if (!during) await w.ask({ left: 'throw', id });
    await w.store.recyclable.putBack('gene', w.bin.get(id));
    assert.equal((await w.folder.view()).left!.items[0]!.seen, true, `thrown ${during ? 'during' : 'after'} the reply`);
    await w.ask({ left: 'read', id });
    assert.match(await w.turn(), /拿回去了，你看过里面。$/u);
  }
});

test('T-1966: she was told it was thrown away before it is found again, also after a restart: it is still a read letter, and is not shown to her twice', async () => {
  for (const during of [false, true]) for (const restarted of [false, true]) {
    const w = world(), id = await w.seal('蓝色纸船'), other = await w.seal('别的'), name = `thrown ${during ? 'during' : 'after'} the reply${restarted ? ', the app restarted' : ''}`;
    await w.turn(); await w.ask({ left: 'show', id });
    const reading = await leftWithHer.turn('gene', false);
    if (during) await w.ask({ left: 'throw', id });
    reading.done(); await w.store.idle();
    if (!during) await w.ask({ left: 'throw', id });
    assert.match(await w.turn(), /扔掉了，你看过里面。$/u, name);
    await w.ask({ left: 'throw', id: other }); await w.turn(); // nothing is left in her row but what she read
    const store = restarted ? new LeftWithHerStore(() => w.file) : w.store, host = restarted ? new LeftWithHerHost(store, { on: leftWithHerOn, characterId: () => 'gene', english: () => false, alone: () => true, bin: null }) : w.host;
    await store.load(); await store.recyclable.putBack('gene', w.bin.get(id));
    assert.deepEqual((await host.view())!.items.map(({ hers, waiting, seen }) => ({ hers, waiting, seen })), [{ hers: false, waiting: undefined, seen: true }], name);
    await host.control({ who: 'gene', left: 'show', id });
    assert.equal((await host.turn('gene', false)).line, '', `${name}: a letter she read is not shown to her again`);
    assert.ok(!JSON.parse(readFileSync(w.file, 'utf8')).characters.gene.met?.length, 'nothing is kept of it once it is back');
  }
});

test('T-1987: thrown away before the reply that first told her of it finished, found again, the app restarted: not told twice; and one she read then is not called unread', async () => {
  for (const shown of [false, true]) {
    const w = world(), id = await w.seal('蓝色纸船');
    if (shown) await w.ask({ left: 'show', id });
    const first = await leftWithHer.turn('gene', false);
    await w.ask({ left: 'throw', id });
    first.done(); await w.store.idle();
    await w.store.recyclable.putBack('gene', w.bin.get(id));
    const store = new LeftWithHerStore(() => w.file), host = new LeftWithHerHost(store, { on: leftWithHerOn, characterId: () => 'gene', english: () => false, alone: () => true, bin: null });
    assert.equal((await host.turn('gene', false)).line, '', shown ? 'she read it: nothing says she did not' : 'she knows of it already');
    assert.equal((await host.view())!.items[0]!.seen, shown || undefined);
    await host.control({ who: 'gene', left: 'read', id }); // what happens to it next is told as of a letter she knows
    assert.match((await host.turn('gene', false)).line, shown ? /拿回去了，你看过里面。$/u : /拿回去了，你一直没看里面。$/u);
  }
});
