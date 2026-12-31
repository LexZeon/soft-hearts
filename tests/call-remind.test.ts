// "十分钟后提醒我喝水" said in a call or by push-to-talk is noted, "不用提醒了" cancels: the judge of typed words, once for each thing said
// (docs/claude/2026-12-25-behind-callremind.md). Made-up words only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { AlarmStore, HerAlarms, MomentHost, type MomentHostPorts } from '../electron/initiative';
import { CALL_WAITS_LINE, EARLIER_LINE, NO_ALARM_FITS_LINE } from '../electron/initiative/moments/reminder-spoken';
import { VISITOR_NO_NOTE_LINE } from '../electron/initiative/moments/reminder-chat';
import { VISITOR_CANCEL_LINE } from '../shared/senses';
import { joinsSpoken, takesBack } from '../shared/behaviors/moments/spoken';

const NOW = new Date(2026, 11, 25, 14, 0).getTime(), MIN = 60_000;

async function rig(options: { alarms?: boolean } = {}) {
  const w = { now: NOW, who: 'gene', call: false, rows: [] as string[] };
  const store = new AlarmStore(() => 'C:/nonexistent-callremind/r.json', async () => {});
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => w.who, on: () => options.alarms === true, clock: () => w.now });
  const host = new MomentHost({ clock: () => w.now, characterId: () => w.who, reminders: store, alarms, call: () => w.call, journal: row => { w.rows.push(`${row.kind}:${row.outcome}`); } } as Partial<MomentHostPorts> as MomentHostPorts);
  const kept = (who = w.who) => store.waiting(who).map(item => `${Math.round((item.dueAt - NOW) / MIN)} ${item.what}`);
  const words = new Map<string, string>();
  /** One more piece of utterance `id`; what she is told with it. */
  const hear = (id: string, part: string, visitor = false) => { words.set(id, words.has(id) ? `${words.get(id)}\n${part}` : part); host.spoken.take(id, words.get(id)!, visitor); return host.spoken.line(id); };
  return { w, store, alarms, host, kept, hear, told: (id: string) => host.spoken.told(id) };
}

test('said out loud, it is noted once, and she is told what and when', async () => {
  const r = await rig();
  const line = r.hear('u1', '十分钟后提醒我喝水。');
  assert.deepEqual(r.kept(), ['10 喝水']);
  assert.match(line, /已经记下，今天 14:10 提醒用户「喝水」/u);
  assert.equal(r.host.spoken.line('u1'), line, 'asked again before she has answered: the same');
  r.host.spoken.take('u1', '十分钟后提醒我喝水。');
  assert.deepEqual(r.kept(), ['10 喝水']);
  r.told('u1');
  assert.equal(r.host.spoken.line('u1'), '');
  assert.deepEqual(r.w.rows, ['reminder:set']);
});

test('the same words typed and said are read the same', async () => {
  for (const said of ['明天早上八点提醒我交报告', '半小时后叫我', '等会儿提醒我收衣服', '提醒我交报告', '叫我哥哥', '今天天气不错', '把「取快递不用提醒了」翻译成英文', 'remind me in 20 minutes to stretch', '不用提醒了', '十点的提醒取消']) {
    const typed = await rig(), spoken = await rig();
    const line = typed.host.chatTurn(said);
    assert.equal(spoken.hear('u', said), line, said);
    assert.deepEqual(spoken.kept(), typed.kept(), said);
  }
});

test('in a call she is also told that it waits for the call to end', async () => {
  const r = await rig(); r.w.call = true;
  assert.ok(r.hear('u1', '十分钟后提醒我喝水').endsWith(CALL_WAITS_LINE));
  assert.doesNotMatch(r.hear('u2', '不用提醒了'), /通话结束/u);
});

test('said to be cancelled, it is', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.told('u1'); r.hear('u2', '明天八点提醒我交报告'); r.told('u2');
  assert.match(r.hear('u3', '喝水不用提醒了'), /取消了用户点名的「喝水」/u);
  assert.deepEqual(r.kept(), ['1080 交报告']);
});

test('a sentence cut in two by a pause is one', async () => {
  const cases: [string[], string[]][] = [
    [['十分钟后。', '提醒我喝水。'], ['10 喝水']], [['提醒我喝水', '十分钟后吧'], ['10 喝水']], [['十分钟后提醒我', '喝水'], ['10 喝水']], [['我在煮汤，二十分钟后', '提醒我关火'], ['20 关火']],
    [['十分钟后提醒我喝水', '今天好累啊'], ['10 喝水']], [['十分钟后提醒我', '你今天过得怎么样？'], ['10 到点了']], [['十分钟后提醒我', '嗯'], ['10 到点了']],
    [['十分钟后提醒我喝水', '五分钟后提醒我关火'], ['10 喝水', '5 关火']], [['十分钟后', '今天好累啊'], []],
  ];
  for (const [parts, want] of cases) {
    const slow = await rig(), once = await rig();
    parts.forEach(part => slow.hear('u', part));
    assert.deepEqual(slow.kept(), want, parts.join(' / '));
    once.host.spoken.take('u', parts.join('\n')); // both heard before she was asked
    assert.deepEqual(once.kept(), want, `at once: ${parts.join(' / ')}`);
  }
  const r = await rig();
  r.hear('u', '十分钟后提醒我'); r.w.now += 5_000;
  assert.match(r.hear('u', '喝水'), /14:10 提醒用户「喝水」/u);
  assert.doesNotMatch(r.host.spoken.line('u'), /到点了/u, 'the half she was told first is not said beside it');
});

test('changed their mind in the same breath: that one goes and no other', async () => {
  for (const back of ['算了，不用了', '算了', '不用提醒了', '取消吧', '别记了', '当我没说', '不对，取消刚才那个']) {
    const r = await rig();
    r.hear('old', '明天八点提醒我交报告'); r.told('old');
    r.hear('u', '十分钟后提醒我喝水');
    const line = r.hear('u', back);
    assert.deepEqual(r.kept(), ['1080 交报告'], back);
    assert.match(line, /取消了.*「喝水」/u, back);
    assert.doesNotMatch(line, /已经记下/u, back);
  }
});

test('after she answered: "取消吧" takes it back, "不用了" may be an answer to her, so it stays and she knows', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.told('u1');
  assert.match(r.hear('u2', '不用了'), /还记着：今天 14:10「喝水」。应用没有把用户这句话读作取消它/u);
  assert.deepEqual(r.kept(), ['10 喝水']);
  assert.match(r.hear('u3', '取消吧'), /已经取消了今天 14:10「喝水」/u);
  assert.deepEqual(r.kept(), []);
  r.hear('u4', '十分钟后提醒我喝水'); r.told('u4'); r.w.now += 4 * MIN;
  assert.equal(r.hear('u5', '取消吧'), '', 'minutes later it is about something else');
  assert.deepEqual(r.kept(), ['10 喝水']);
});

test('recognized twice, or said again at once: noted once; cancelled twice takes only one', async () => {
  for (const same of [true, false]) {
    const r = await rig();
    r.hear('u1', '十分钟后提醒我喝水'); r.w.now += 20_000;
    r.hear(same ? 'u1' : 'u2', '10分钟后，提醒我喝水。'); r.hear(same ? 'u1' : 'u2', '十分钟后提醒我喝水');
    assert.deepEqual(r.kept(), ['10 喝水']);
  }
  const r = await rig();
  r.hear('a', '明天八点提醒我交报告'); r.hear('b', '十分钟后提醒我喝水'); r.told('a'); r.told('b');
  r.hear('u', '不用提醒了'); r.hear('u', '不用提醒了。');
  assert.deepEqual(r.kept(), ['1080 交报告']);
  r.told('u');
  r.hear('v', '不用提醒了');
  assert.deepEqual(r.kept(), [], 'she had said what is left: said again it means that one');
});

test('she had confirmed it and it is said once more: told it is there already', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.told('u1'); r.w.now += 90_000;
  assert.match(r.hear('u2', '十分钟后提醒我喝水'), /刚才已经记下了，今天 14:10「喝水」，没有再记一遍/u);
  assert.deepEqual(r.kept(), ['10 喝水']);
  r.w.now += 5 * MIN;
  r.hear('u3', '十分钟后提醒我喝水');
  assert.deepEqual(r.kept(), ['10 喝水', '17 喝水']); // said at 6½ minutes: due at 16½, to the second
});

test('hung up before she answered: it stays noted, the draft sent again does not make a second, and her next turn knows', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.w.now += 30_000;
  const next = r.hear('u2', '在吗');
  assert.ok(next.startsWith(EARLIER_LINE), next);
  assert.match(next, /14:10 提醒用户「喝水」/u);
  assert.match(r.host.chatTurn('十分钟后提醒我喝水'), /已经记下，今天 14:10/u);
  assert.deepEqual(r.kept(), ['10 喝水']);
  assert.equal(r.host.spoken.line('u2'), '', 'told by the typed turn');
  r.host.chatTurn('二十分钟后提醒我关火'); r.host.chatTurn('二十分钟后提醒我关火');
  assert.equal(r.kept().length, 2, 'the same words for the same time are one reminder (2026-12-26)');
});

test('hung up, and typed to an hour later: she is told once what was done', async () => {
  const r = await rig();
  r.hear('u1', '明天八点提醒我交报告'); r.w.now += 60 * MIN;
  const line = r.host.chatTurn('在吗');
  assert.ok(line.startsWith(EARLIER_LINE)); assert.match(line, /「交报告」/u);
  assert.equal(r.host.chatTurn('在吗'), '');
});

test('the draft of two pieces sent as one', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.hear('u1', '今天好累啊');
  r.host.chatTurn('十分钟后提醒我喝水\n今天好累啊');
  assert.deepEqual(r.kept(), ['10 喝水']);
});

test('given back at a character switch and said to the next one: hers, not both', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.w.who = 'mumi';
  r.hear('u2', '十分钟后提醒我喝水');
  assert.deepEqual([r.kept('gene'), r.kept('mumi')], [[], ['10 喝水']]);
});

test('taken for someone else: nothing is noted or cancelled, and she is told', async () => {
  const r = await rig();
  r.hear('u1', '明天八点提醒我交报告'); r.told('u1');
  assert.equal(r.hear('v1', '十分钟后提醒我喝水', true), VISITOR_NO_NOTE_LINE);
  assert.equal(r.hear('v2', '不用提醒了', true), VISITOR_CANCEL_LINE);
  assert.equal(r.hear('v3', '今天天气不错', true), '');
  assert.deepEqual(r.kept(), ['1080 交报告']);
  r.hear('v4', '在吗', true); r.host.spoken.take('v4', '在吗\n十分钟后提醒我喝水', false);
  assert.deepEqual(r.kept(), ['1080 交报告'], 'the utterance was filed as theirs: so is its end');
});

test('"不用提醒我" … "喝水": the half took the newest, the whole names another', async () => {
  const r = await rig();
  r.hear('a', '十分钟后提醒我喝水'); r.told('a'); r.w.now += 1000; r.hear('b', '明天八点提醒我交报告'); r.told('b');
  r.hear('u', '不用提醒我');
  assert.deepEqual(r.kept(), ['10 喝水']);
  r.hear('u', '喝水了');
  assert.deepEqual(r.kept(), ['1080 交报告']);
});

test('her own alarms go by spoken words too', async () => {
  const r = await rig({ alarms: true });
  r.store.addHer('gene', { at: NOW + 60 * MIN, on: null, talk: null, note: '问问汤' } as never, NOW);
  assert.match(r.hear('u1', '取消你的闹钟'), /已经取消了 1 个：今天15:00「问问汤」/u);
  assert.equal(r.alarms.list().items.length, 0);
  assert.match(r.hear('u2', '把你的闹钟取消掉'), /没有留着的/u);
  const off = await rig();
  assert.equal(off.hear('u1', '取消闹钟'), NO_ALARM_FITS_LINE);
});

test('a moved clock keeps the few minutes', async () => {
  const r = await rig();
  r.hear('u1', '十分钟后提醒我喝水'); r.told('u1');
  r.w.now -= 60 * MIN; r.host.clockMoved(-60 * MIN);
  assert.match(r.hear('u2', '取消吧'), /已经取消了/u);
});

test('what only takes back, and what does more', () => {
  for (const text of ['取消', '算了，取消吧。', '嗯，别记了', '不用记了', '帮我取消一下', '把刚才那个取消', 'cancel that', 'Never mind.']) assert.ok(takesBack(text), text);
  for (const text of ['取消明天的会', '不用谢', '算了算钱', '不要紧张', '他取消了订单', '不用担心我', '别记恨我', '今天好累', '']) assert.equal(takesBack(text), null, text);
  assert.equal(joinsSpoken('十分钟后提醒我', '好的', NOW), null);
  assert.equal(joinsSpoken('今天好累', '提醒我喝水', NOW), null);
});

test('put right in the same breath or right behind it: one reminder, at the time meant', async () => {
  const same: [string, string[]][] = [
    ['十分钟后提醒我喝水，不对，二十分钟后', ['20 喝水']], ['十分钟后提醒我喝水，不对，二十分钟后提醒我喝水', ['20 喝水']], ['十分钟，不，二十分钟后提醒我喝水', ['20 喝水']],
    ['提醒我喝水，十分钟后，不对，半小时后', ['30 喝水']], ['明天八点，啊不对，九点提醒我交报告', ['1140 交报告']],
    ['十分钟后提醒我告诉他不是我，是别人', ['10 告诉他不是我，是别人']],
  ];
  for (const [said, want] of same) { const r = await rig(); r.hear('u', said); assert.deepEqual(r.kept(), want, said); }
  const behind: [string[], string[]][] = [
    [['不对，二十分钟后'], ['20 喝水']], [['啊不对，我说的是二十分钟'], ['20 喝水']], [['改成半小时后吧'], ['30 喝水']], [['不对', '二十分钟后'], ['20 喝水']],
    [['不对，是提醒我吃药'], ['10 吃药']], [['不对，二十分钟后', '不对，二十分钟后'], ['20 喝水']],
  ];
  for (const [then, want] of behind) for (const answered of [false, true]) {
    const r = await rig();
    r.hear('u', '十分钟后提醒我喝水'); if (answered) r.told('u');
    let line = ''; for (const part of then) line = r.hear(answered ? 'v' : 'u', part);
    assert.deepEqual(r.kept(), want, then.join(' / '));
    assert.match(line, /原来 今天 14:10「喝水」那条已经取消/u, then.join(' / '));
  }
  const after = await rig();
  after.hear('u', '十分钟后提醒我喝水'); after.told('u');
  after.hear('v', '不对，二十分钟后提醒我关火');
  assert.deepEqual(after.kept(), ['10 喝水', '20 关火'], 'another time and another thing after she answered: a new one');
  const unread = await rig();
  unread.hear('u', '十分钟后提醒我喝水');
  assert.match(unread.hear('u', '不是，是喝汤'), /还是 今天 14:10「喝水」，应用没有按用户这句话改它/u);
});

test('what only speech puts in a line is not what to be reminded of', async () => {
  const cases: [string, string[]][] = [
    ['啊对了，半小时后叫我一下', ['30 到点了']], ['十分钟后提醒我，嗯，喝水', ['10 喝水']], ['十分钟后提醒我喝水，谢谢你', ['10 喝水']], ['可以十分钟后提醒我吗', ['10 到点了']],
    ['十分钟后remind我喝水', ['10 喝水']], ['remind me 十分钟后喝水', ['10 喝水']], ['remind me in ten minutes to stretch', ['10 stretch']],
    ['十分钟后提醒我喝水。十分钟后提醒我喝水。', ['10 喝水']], ['十分钟后提醒我喝水十分钟后提醒我喝水', ['10 喝水']],
    ['十分钟后提醒我喝水，二十分钟后提醒我关火', ['10 喝水', '20 关火']],
  ];
  for (const [said, want] of cases) { const r = await rig(); r.hear('u', said); assert.deepEqual(r.kept(), want, said); }
  for (const parts of [['十分钟后', '嗯', '提醒我喝水'], ['十分钟后提醒我', '那个', '喝水']]) {
    const r = await rig(); parts.forEach(part => r.hear('u', part)); assert.deepEqual(r.kept(), ['10 喝水'], parts.join(' / '));
  }
  const r = await rig();
  r.hear('u', '十分钟后提醒我'); r.hear('u', '别说话');
  assert.deepEqual(r.kept(), ['10 到点了'], 'said to her, not what to be reminded of');
});

test('taking back reaches only the one meant', async () => {
  const two = async () => { const r = await rig(); r.hear('a', '明天八点提醒我交报告'); r.told('a'); r.w.now += 1000; r.hear('b', '十分钟后提醒我喝水'); r.told('b'); return r; };
  for (const parts of [['不用提醒我了', '取消吧'], ['取消提醒', '不用提醒了啊'], ['不用提醒了', '嗯，不用提醒了']]) {
    const r = await two(); parts.forEach(part => r.hear('u', part));
    assert.deepEqual(r.kept(), ['1080 交报告'], parts.join(' / '));
  }
  const named = await two(); named.hear('u', '交报告的提醒'); named.hear('u', '取消掉');
  assert.deepEqual(named.kept(), ['10 喝水']);
  for (const said of ['提醒我吃药，算了', '提醒我吃药……算了']) {
    const r = await two(); r.hear('u', said);
    assert.equal(r.kept().length, 2, said);
  }
  const unnoted = await two(); unnoted.hear('u', '提醒我吃药'); unnoted.hear('u', '取消吧');
  assert.equal(unnoted.kept().length, 2);
  const oneBreath = await two(); oneBreath.hear('u', '二十分钟后提醒我关火，算了不用了');
  assert.deepEqual(oneBreath.kept(), ['1080 交报告', '10 喝水']);
  const fine = await rig(); fine.hear('u', '十分钟后提醒我喝水'); fine.hear('u', '没事');
  assert.deepEqual(fine.kept(), ['10 喝水'], '"没事" takes nothing back');
});

test('after another character came to the desktop, what was asked out loud is still the user\'s to cancel', async () => {
  for (const back of ['喝水不用提醒了', '不用提醒了', '取消吧', '别记了']) {
    const r = await rig();
    r.hear('u1', '十分钟后提醒我喝水'); r.told('u1');
    r.w.who = 'one'; r.w.now += 20_000;
    const line = r.hear('u2', back);
    assert.deepEqual(r.store.theUsers(), [], back);
    assert.match(line, /取消/u, back);
  }
});
