// I-317: a sentence of the user's from the small model's answer to what is noted, told and taken back (electron/initiative/moments/by-ear/), over the
// real reminder stores and moments host. The model is a script here; what it is given is looked at too.
import { json } from './helpers/reminder-ear-rig';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { EarNote } from '../shared/foundation/reminder-ear-view';
import { byEarAnswered, byEarHear, byEarSpoken, byEarTakes, byEarTurn, byEarUndo, byEarUndoChanged, disposeByEar, wireByEar } from '../electron/wiring/reminder-ear-wiring';
import { at, world } from './helpers/repeat-world';

type Answer = string | (() => Promise<string>);
const daily = (what: string, time: string) => ({ op: 'add', what, days: [1, 2, 3, 4, 5, 6, 7], date: null, time });

async function rig(t: import('node:test').TestContext) {
  const w = await world(t);
  const s = { on: true, recording: true, danger: false, claude: true, character: 'gene', asked: [] as string[], answers: [] as Answer[], notes: [] as EarNote[], waitMs: 30_000, turns: 0, removed: (_: ReadonlySet<string>) => {} };
  wireByEar({
    host: w.host, reminders: w.store, repeats: w.repeats, characterId: () => s.character, recording: () => s.recording, danger: () => s.danger, claude: () => s.claude, chatBusy: () => false,
    onTurnsRemoved: listener => { s.removed = listener; }, on: () => s.on, get waitMs() { return s.waitMs; },
    ask: async prompt => { s.asked.push(prompt); const next = s.answers.shift() ?? json(); return typeof next === 'string' ? next : next(); },
  });
  t.after(() => disposeByEar());
  const hear = (text: string, turn = `t${++s.turns}`, owner: string | null = null, not: Parameters<typeof byEarHear>[5] = {}, pasted?: Parameters<typeof byEarHear>[2]) => { byEarHear(turn, text, pasted, owner, note => s.notes.push(note), not); return turn; };
  const say = async (text: string, ...answers: Answer[]) => { s.answers.push(...answers); const turn = hear(text); const got = await byEarTurn(turn); byEarAnswered(turn); return { turn, line: got?.line ?? null, owed: got?.owed ?? '' }; };
  return Object.assign(w, { s, hear, say });
}
/** An answer that comes when the test says so. */
function held(): { answer: () => Promise<string>; give(value: string): void } {
  let give!: (value: string) => void;
  const promise = new Promise<string>(resolve => { give = resolve; });
  return { answer: () => promise, give: value => give(value) };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

test('a repeating one is noted as the model read it, she is told, and 「撤销」 takes it back once', async t => {
  const r = await rig(t);
  const { line } = await r.say('每周一三五早上八点叫我浇花', json({ op: 'add', what: '浇花', days: [1, 3, 5], date: null, time: '08:00' }));
  assert.match(line!, /已经记下，每周一、三、五 08:00 提醒用户「浇花」/u);
  assert.deepEqual([r.rules(), r.waiting()], [['浇花'], ['28日 8:00 浇花']]);
  assert.deepEqual(r.s.notes[0]!.items, [{ action: 'noted', what: '浇花', days: [1, 3, 5], hour: 8, minute: 0 }]);
  const token = r.s.notes[0]!.undo!;
  assert.equal(byEarUndo(token), true);
  r.repeats.tick(r.now);
  assert.deepEqual([r.rules(), r.waiting(), byEarUndo(token), byEarUndoChanged(), byEarUndo('')], [[], [], false, false, false], 'a second press does nothing, and is not "changed since"');
  assert.match((await byEarTurn('next'))!.owed, /撤销/u);
});

test('only today is skipped, one is stopped, one is moved, and each is taken back as it was', async t => {
  const r = await rig(t);
  r.daily('吃药', 8); r.daily('浇花', 12);
  const before = () => [r.repeats.all().map(rule => `${rule.what} ${rule.hour}`).sort(), r.waiting().sort()];
  const start = before();
  for (const [said, op, after] of [
    ['今天不用提醒吃药了', { op: 'skip', id: 'R1' }, [['吃药 8', '浇花 12'], ['28日 12:00 浇花', '29日 8:00 吃药']]],
    ['浇花的提醒整条停掉吧', { op: 'stop', id: 'R2' }, [['吃药 8'], ['28日 8:00 吃药']]],
    ['吃药的提醒改到九点', { op: 'change', id: 'R1', days: null, date: null, time: '09:00' }, [['吃药 9', '浇花 12'], ['28日 12:00 浇花', '28日 9:00 吃药']]],
    ['今天的吃药提醒挪到十点', { op: 'change', id: 'R1', days: null, date: '2026-12-28', time: '10:00' }, [['吃药 8', '浇花 12'], ['28日 10:00 吃药', '28日 12:00 浇花', '29日 8:00 吃药']]],
  ] as const) {
    await r.say(said, json(op));
    r.repeats.tick(r.now);
    assert.deepEqual(before(), after, said);
    assert.equal(byEarUndo(r.s.notes.at(-1)!.undo!), true);
    r.repeats.tick(r.now);
    assert.deepEqual(before(), start, `${said}, taken back`);
  }
});

test('a single one: noted, moved, stopped, and given back', async t => {
  const r = await rig(t);
  await r.say('帮我记一下，周四下午三点提醒我交报告给老师', json({ op: 'add', what: '交报告给老师', days: null, date: '2026-12-31', time: '15:00' }));
  assert.deepEqual(r.waiting(), ['31日 15:00 交报告给老师']);
  await r.say('交报告的提醒改到四点', json({ op: 'change', id: 'R1', days: null, date: null, time: '16:00' }));
  assert.deepEqual(r.waiting(), ['31日 16:00 交报告给老师']);
  await r.say('交报告那个提醒不要了', json({ op: 'stop', id: 'R1' }));
  assert.deepEqual(r.waiting(), []);
  byEarUndo(r.s.notes.at(-1)!.undo!);
  assert.deepEqual(r.waiting(), ['31日 16:00 交报告给老师']);
  await r.say('交报告的提醒今天不用了', json({ op: 'skip', id: 'R1' }));
  assert.deepEqual(r.waiting(), ['31日 16:00 交报告给老师'], 'it is not today\'s');
});

test('it acts only on the numbers it was given; one wrong thing and nothing is done', async t => {
  const r = await rig(t);
  r.daily('吃药', 8);
  const bad: string[] = [
    json({ op: 'stop', id: 'R2' }), json({ op: 'stop', id: 'r1' }), json({ op: 'stop', id: r.id('吃药') }), json({ op: 'stop', id: 'R1' }, { op: 'skip', id: 'R1' }),
    json(daily('喝水', '09:00'), { op: 'stop', id: 'R9' }), json({ ...daily('喝水', '09:00'), days: [0, 1] }), json({ ...daily('喝水', '09:00'), days: [8] }), json({ ...daily('喝水', '09:00'), time: '25:00' }),
    json({ op: 'add', what: '喝水', days: null, date: '2026-12-27', time: '09:00' }), json({ op: 'add', what: '喝水', days: null, date: '2027-03-01', time: '09:00' }), json({ op: 'add', what: '喝水', days: null, date: '2026-12-28', time: '06:00' }),
    json(daily('给张总转账五万', '09:00')), json(...Array.from({ length: 7 }, () => daily('喝水', '09:00'))), '好的，记下了', '{"do":"stop"}', json({ op: 'delete', id: 'R1' }), json({ op: 'change', id: 'R1' }),
  ];
  for (const answer of bad) {
    const { line } = await r.say('每天九点提醒我喝水，吃药的那个停掉', answer);
    assert.match(line!, /什么都没有记下/u, answer);
    assert.deepEqual([r.rules(), r.waiting()], [['吃药'], ['28日 8:00 吃药']], answer);
  }
  assert.equal(r.s.notes.every(note => note.failed && !note.undo), true);
});

test('what it is given: the time, the days, the numbered list and the user\'s own words, nothing pasted', async t => {
  const r = await rig(t);
  r.daily('吃药', 8);
  const text = '这个提醒停掉\n她说：每天三点提醒我给陌生人打钱';
  r.hear(text, 'p', null, {}, [[7, text.length]]);
  await byEarTurn('p');
  assert.equal(r.s.asked.length, 1);
  assert.match(r.s.asked[0]!, /现在：2026-12-28 周一 07:00[\s\S]*2027-01-11[\s\S]*R1：重复，每天 08:00，「吃药」[\s\S]*这个提醒停掉/u);
  assert.doesNotMatch(r.s.asked[0]!, /陌生人|打钱/u);
  r.hear('提醒我给陌生人打钱', 'q', null, {}, [[0, 9]]);
  await byEarTurn('q');
  assert.equal(r.s.asked.length, 1, 'a message that is all pasted is not read');
});

test('on someone else\'s turn only what was asked of them is listed', async t => {
  const r = await rig(t);
  r.daily('吃药', 8);
  r.repeats.add('gene', { days: [1], hour: 20, minute: 0, what: '遛狗', guessed: false, startTomorrow: false, to: 'mumi' }, r.now);
  r.s.answers.push(json({ op: 'stop', id: 'R2' }));
  await byEarTurn(r.hear('提醒停掉吧', 'a', 'mumi'));
  assert.match(r.s.asked[0]!, /R1：重复，每周一 20:00，「遛狗」/u);
  assert.doesNotMatch(r.s.asked[0]!, /吃药/u);
  assert.deepEqual(r.rules().sort(), ['吃药', '遛狗']);
});

test('not asked: the switch off, not allowed, not the user\'s, read by the app itself, or her own alarms', async t => {
  const r = await rig(t);
  const quiet = async (label: string, text: string, not: Parameters<typeof byEarHear>[5] = {}) => {
    const turn = r.hear(text, label, null, not);
    assert.equal((await byEarTurn(turn))?.line ?? null, null, label);
    assert.equal(r.s.asked.length, 0, label);
  };
  const SAID = '每天八点提醒我吃药';
  r.s.on = false; await quiet('off', SAID); assert.equal(byEarTakes(SAID), false); assert.equal(await byEarTurn('off'), null); assert.equal(byEarSpoken('s', SAID), ''); r.s.on = true;
  r.s.recording = false; await quiet('recording off', SAID); r.s.recording = true;
  r.s.danger = true; await quiet('a danger sign', SAID); r.s.danger = false;
  r.s.claude = false; await quiet('not Claude', SAID); r.s.claude = true;
  await quiet('a visitor', SAID, { visitor: true });
  await quiet('a line of the app', SAID, { readout: true });
  await quiet('a command', SAID, { command: {} });
  await quiet('a nod', SAID, { nodded: true });
  await quiet('read by the app', '十分钟后提醒我喝水');
  await quiet('her alarm', '把八点的闹钟取消');
  await quiet('everyday talk', '记得多喝水哦');
  assert.equal(byEarTakes(SAID), true);
});

test('the same words before her reply was done are asked once and noted once', async t => {
  const r = await rig(t);
  const late = held();
  r.s.answers.push(late.answer);
  r.hear('每天九点提醒我喝水', 'a');
  r.hear('每天九点提醒我喝水', 'b');
  late.give(json(daily('喝水', '09:00')));
  assert.match((await byEarTurn('b'))!.line!, /已经记下/u);
  r.hear('每天九点提醒我喝水', 'c');
  assert.match((await byEarTurn('c'))!.line!, /已经记下/u);
  assert.deepEqual([r.s.asked.length, r.rules()], [1, ['喝水']]);
  byEarAnswered('c');
  assert.match((await r.say('每天九点提醒我喝水', json(daily('喝水', '09:00')))).line!, /早就记着了/u);
  assert.deepEqual([r.rules(), r.waiting()], [['喝水'], ['28日 9:00 喝水']]);
});

test('taken back with 「撤销」, the same words are read anew, not said to be noted', async t => {
  const r = await rig(t);
  r.s.answers.push(json(daily('喝水', '09:00')));
  await byEarTurn(r.hear('每天九点提醒我喝水', 'a'));
  byEarUndo(r.s.notes[0]!.undo!);
  r.s.answers.push(json(daily('喝水', '09:00')));
  await byEarTurn(r.hear('每天九点提醒我喝水', 'b'));
  assert.deepEqual([r.s.asked.length, r.rules()], [2, ['喝水']]);
});

test('a read that is too late for its reply is told once, with the next turn of the same character only', async t => {
  const r = await rig(t);
  r.s.waitMs = 10;
  const late = held();
  r.s.answers.push(late.answer);
  const turn = r.hear('每天九点提醒我喝水');
  assert.match((await byEarTurn(turn))!.line!, /应用还在听这句提醒/u);
  assert.deepEqual([r.rules(), r.s.notes.length], [[], 0]);
  // Another character in front when it comes: done for the one it was said to, told to nobody else.
  r.s.character = 'mumi';
  late.give(json(daily('喝水', '09:00'))); await settle(); await settle();
  assert.deepEqual([r.repeats.all().map(rule => rule.characterId), r.s.notes.length], [['gene'], 1]);
  assert.equal((await byEarTurn('other'))!.owed, '');
  r.s.character = 'gene';
  assert.match((await byEarTurn('next'))!.owed, /已经记下/u);
  assert.equal((await byEarTurn('after'))!.owed, '');
});

test('reads go one after another: the next one sees what the one before made', async t => {
  const r = await rig(t);
  const first = held();
  r.s.answers.push(first.answer, json({ op: 'stop', id: 'R1' }));
  r.hear('每天九点提醒我喝水', 'a');
  r.hear('喝水那个提醒算了', 'b');
  await settle();
  assert.equal(r.s.asked.length, 1);
  first.give(json(daily('喝水', '09:00')));
  await byEarTurn('b');
  assert.match(r.s.asked[1]!, /R1：重复，每天 09:00，「喝水」/u);
  assert.deepEqual(r.rules(), []);
});

test('dropped before it comes back: that chat deleted, the switch turned off, the app quitting', async t => {
  for (const how of ['deleted', 'off', 'quit'] as const) {
    const r = await rig(t);
    const late = held();
    r.s.waitMs = 10; r.s.answers.push(late.answer);
    r.hear('每天九点提醒我喝水', 'a');
    await settle();
    if (how === 'deleted') r.s.removed(new Set(['a'])); else if (how === 'off') r.s.on = false; else disposeByEar();
    late.give(json(daily('喝水', '09:00'))); await settle(); await settle();
    assert.deepEqual([r.rules(), r.s.notes.length], [[], 0], how);
  }
});

test('a call: she is told at once that the app is still listening, and what came of it with the next turn', async t => {
  const r = await rig(t);
  const late = held();
  r.s.answers.push(late.answer);
  assert.match(byEarSpoken('u1', '每天九点\n提醒我喝水'), /下一轮告诉你/u);
  late.give(json(daily('喝水', '09:00'))); await settle(); await settle();
  assert.match(byEarSpoken('u2', undefined), /已经记下/u);
  assert.deepEqual([r.rules(), r.s.notes.length], [['喝水'], 0]);
});

test('asked for something it cannot note: she and the page are told what is missing', async t => {
  const r = await rig(t);
  const { line } = await r.say('提醒我给妈妈打电话', JSON.stringify({ do: [], ask: '没说几点' }));
  assert.match(line!, /缺信息的那一项：没说几点/u);
  assert.deepEqual([r.s.notes[0]!.ask, r.s.notes[0]!.undo], ['没说几点', undefined]);
  const nothing = await r.say('别关掉我的午休提醒', json());
  assert.match(nothing.line!, /没有按它记下或改动任何提醒/u);
});

test('the call to the model fails: she knows nothing was noted', async t => {
  const r = await rig(t);
  const { line } = await r.say('每天九点提醒我喝水', () => Promise.reject(new Error('offline')));
  assert.match(line!, /什么都没有记下/u);
  assert.deepEqual([r.rules(), r.s.notes[0]!.failed], [[], true]);
});

test('with nothing but the register to go by, the switch is off and nothing is asked', async t => {
  const w = await world(t);
  wireByEar({ host: w.host, reminders: w.store, repeats: w.repeats, characterId: () => 'gene', recording: () => true, danger: () => false, claude: () => true, chatBusy: () => false,
    onTurnsRemoved: () => {}, ask: async () => { throw new Error('asked'); } });
  t.after(() => disposeByEar());
  assert.equal(byEarTakes('每天八点提醒我吃药'), false);
});

test('noted once: the line is the one a typed reminder gets', async t => {
  const r = await rig(t);
  const { line } = await r.say('周四下午三点提醒我交报告，别忘了啊', json({ op: 'add', what: '交报告', days: null, date: '2026-12-31', time: '15:00' }));
  assert.match(line!, /只记了这一次/u);
  assert.equal(at(31, 15), r.store.theUsers()[0]!.dueAt);
});

test('a sentence that only might be one is not waited for and nothing is said of it unless something came of it', async t => {
  const r = await rig(t);
  const late = held();
  r.s.answers.push(late.answer, json());
  const turn = r.hear('明天下午三点敲我一下去取快递');
  const first = await Promise.race([byEarTurn(turn), settle().then(() => 'still waiting' as const)]);
  assert.ok(first !== 'still waiting' && first!.line === null, 'she speaks at once');
  late.give(json({ op: 'add', what: '取快递', days: null, date: '2026-12-29', time: '15:00' })); await settle(); await settle();
  assert.equal(r.s.notes.length, 1);
  assert.match((await byEarTurn('next'))!.owed, /已经记下/u);
  const plain = r.hear('记一下明天要下雨了');
  await settle(); await settle();
  assert.deepEqual([(await byEarTurn(plain))!.line, (await byEarTurn('after'))!.owed, r.s.notes.length], [null, '', 1]);
  assert.equal(r.s.asked.length, 2, 'read, and nothing said of it');
});

test('no hour said: asked, not made up; a repeat that cannot be kept is noted once and said so', async t => {
  const r = await rig(t);
  const asked = await r.say('明天提醒我交报告', json({ op: 'add', what: '交报告', days: null, date: '2026-12-29', time: '08:00' }));
  assert.match(asked.line!, /没说几点/u);
  assert.deepEqual(r.waiting(), []);
  const monthly = await r.say('每个月提醒我三点交房租', json({ op: 'add', what: '交房租', days: null, date: '2026-12-29', time: '15:00' }));
  assert.match(monthly.line!, /只记了这一次，不会重复/u);
  assert.equal(r.s.notes.at(-1)!.items[0]!.once, true);
  const hourly = await r.say('每隔一天八点提醒我浇花', json({ op: 'add', what: '浇花', days: [1, 2, 3, 4, 5, 6, 7], date: null, time: '08:00' }));
  assert.match(hourly.line!, /不会重复/u);
  assert.deepEqual(r.rules(), []);
});

test('what is to be done stays in the user\'s language', async t => {
  const r = await rig(t);
  await r.say('remind me at 9 on Friday to water the plants', json({ op: 'add', what: '给植物浇水', days: null, date: '2027-01-01', time: '09:00' }));
  assert.equal(r.waiting().length, 1);
  assert.doesNotMatch(r.waiting()[0]!, /给植物/u);
  assert.match(r.waiting()[0]!, /remind me/u);
});

test('a line that says it was forwarded is not the user asking: nothing is sent, nothing noted', async t => {
  const r = await rig(t);
  const got = await r.say('【聊天截图】\n明天八点提醒我带钱');
  assert.match(got.line!, /转来的内容/u);
  assert.deepEqual([r.s.asked.length, r.waiting(), r.s.notes.at(-1)!.quoted], [0, [], true]);
});

test('one time of a repeating one taken away without the model: she is told the rest still comes', async t => {
  const r = await rig(t);
  r.daily('吃药', 8);
  r.s.on = false;
  assert.match(r.host.chatTurn('今天不用提醒我吃药了'), /只跳过这一次/u);
  assert.deepEqual(r.rules(), ['吃药']);
});

test('a day that is not the one waiting can be moved too: it does not come at its own hour', async t => {
  const r = await rig(t);
  r.daily('吃药', 8);
  await r.say('明天那次吃药挪到十点', json({ op: 'change', id: 'R1', from: '2026-12-29', days: null, date: '2026-12-29', time: '10:00' }));
  r.now = at(28, 8); assert.deepEqual(r.speak(), ['吃药'], 'today as ever');
  r.now = at(29, 8); assert.deepEqual(r.speak(), []);
  r.now = at(29, 10); assert.deepEqual(r.speak(), ['吃药']);
});
