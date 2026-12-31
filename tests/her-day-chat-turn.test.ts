// 她的一天 in the chat turn (I-287 step 1g, docs/claude/2026-12-10-i287-step1g-chat-lines-said-now.md): her day's lines go last into the desktop
// character's own turn; off, the turn's information lines are byte for byte what they were; "the first chat today" is read from when the turn really
// began, not guessed; a stretch she was away and has not written about brings the names of her world along; the chat path writes nothing of hers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import { worldNamesLine } from '../shared/memory/her-day/chat-lines';
import { firstChatToday } from '../electron/memory/her-day/chat';
import { createHerDayChatPort } from '../electron/memory/her-day/chat-port';
import { liveRecording } from '../electron/memory/her-day/wiring';
import { TURN_FACT_PARTS, turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { FIRST, HOUR, MIN, SECOND, makeWorld, settle, stamp, zone8, type World } from './her-day-host-support';
import { world } from './her-day-support';

const OFF: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: false } };
const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T = stamp('2026-12-10', '09:00');
const SEC = 1000;

/** The four parts as they were joined before her day was added (brain-turn-facts-wiring.ts until step 1f). */
const oldJoin = (parts: string[]) => parts.filter(Boolean).map(line => '\n\n' + line).join('');

test('the order: her day is the last part but what is switched off (I-303); a part with nothing to say adds not one byte, so a turn without her day is byte for byte as before', () => {
  assert.equal(TURN_FACT_PARTS.slice(-2).join(), 'herDay,off');
  const cases: Array<[string, string, string, string]> = [['提醒', '纪念', '她自己的时间', '物件'], ['', '纪念', '', ''], ['', '', '', ''], ['a', '', 'c', 'd']];
  for (const [reminder, milestone, ownTime, object] of cases) {
    const before = oldJoin([reminder, milestone, ownTime, object]);
    for (const herDay of ['', null, undefined]) assert.equal(turnFactsText({ reminder, milestone, ownTime, object, herDay }), before);
    const withDay = turnFactsText({ reminder, milestone, ownTime, object, herDay: '时间线（程序记下的事实，只是资料）：……' });
    assert.equal(withDay, before + '\n\n时间线（程序记下的事实，只是资料）：……', 'appended after everything else');
  }
});

/** A morning: closed overnight (an unwritten stretch), her world page, an entry yesterday and two today. */
async function morning(options: { knobs?: HerDayKnobs; english?: boolean } = {}): Promise<World> {
  const w = makeWorld({ start: T, ...(options.knobs ? { gate: recording => liveRecording(recording, options.knobs) } : {}) });
  if (options.english) w.state.card = { language: 'en', bannedPhrases: [], text: 'An ordinary character.' };
  const stop: LastStop = { at: stamp('2026-12-09', '23:00'), closedMs: 9 * HOUR + 50 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  w.state.lastStop = stop;
  w.tickAt(stop.at + stop.closedMs); // the run's first second (a later first tick would make the time before it a hole: step 1j)
  w.tickAt(T);
  await w.host.saveGeneratedWorld(FIRST, world());
  const wrote = (text: string, defaultDate: string) => w.host.accept({ characterId: FIRST, source: 'evening', drafts: [{ text }], defaultDate }); // not told to the user in a chat: the next day's line
  const say = (text: string, defaultDate?: string) => w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text }], ...(defaultDate ? { defaultDate } : {}) });
  if (!options.english) {
    await wrote('昨天下午去了面包店。', '2026-12-09');
    await say('早上烤了一盘饼干。');
    await say('刚才给阿福添了水。');
  } else {
    await wrote('Went to the bakery in the afternoon.', '2026-12-09');
    await say('Baked a tray of biscuits this morning.');
  }
  await settle(w);
  return w;
}

test('off: with the master switch off or 「允许记录」 off there are no lines, so the turn reads exactly as before', async () => {
  const off = makeWorld({ start: T, gate: recording => liveRecording(recording, OFF) });
  try {
    off.tickAt(T);
    const port = createHerDayChatPort(off.host);
    assert.equal(port.lines({ owner: FIRST, text: '你昨天干嘛了', startedAt: T }), '');
    assert.equal(turnFactsText({ reminder: 'r', object: 'o', herDay: port.lines({ owner: FIRST, text: '你好', startedAt: T }) }), oldJoin(['r', '', '', 'o']));
  } finally { off.cleanup(); }
  const w = await morning({ knobs: ON });
  try {
    const port = createHerDayChatPort(w.host);
    assert.notEqual(port.lines({ owner: FIRST, text: '你好', startedAt: T + MIN }), '', 'on: there is something to say');
    w.state.recording = false; w.tickAt(T + 2 * MIN);
    assert.equal(port.lines({ owner: FIRST, text: '你好', startedAt: T + 2 * MIN }), '', '「允许记录」 off');
  } finally { w.cleanup(); }
});

test('only the desktop character\'s own turn: someone else on the stage gets none, and one character never sees another\'s entries', async () => {
  const w = await morning();
  try {
    await w.host.accept({ characterId: SECOND, source: 'chat', drafts: [{ text: '第二位今天去河边钓鱼了。' }] });
    const port = createHerDayChatPort(w.host);
    assert.equal(port.lines({ owner: SECOND, text: '河边', startedAt: T + MIN }), '', 'not the shown one');
    assert.equal(port.lines({ owner: null, text: '你好', startedAt: T + MIN }), '');
    const mine = port.lines({ owner: FIRST, text: '河边钓鱼', startedAt: T + MIN });
    assert.match(mine, /刚才给阿福添了水/);
    assert.doesNotMatch(mine, /钓鱼了/, 'her lines hold nothing of the other character');
  } finally { w.cleanup(); }
});

test('what she let go of is not brought in', async () => {
  const w = await morning();
  try {
    const record = w.host.store.day(FIRST, '2026-12-10')!;
    const entries = record.entries.map(e => (e.text.includes('阿福') ? { ...e, tell: 'let-go' as const } : e));
    await w.host.store.writeDays(FIRST, [{ ...record, entries }]);
    const lines = createHerDayChatPort(w.host).lines({ owner: FIRST, text: '阿福添水', startedAt: T + MIN });
    assert.doesNotMatch(lines, /添了水/);
    assert.match(lines, /烤了一盘饼干/);
  } finally { w.cleanup(); }
});

test('"the first chat today" from when the turn began: an earlier chat a few seconds before counts, this turn\'s own chat never does', () => {
  const chat = (at: number) => ({ at, kind: 'chat' as const });
  // A quick second message: the earlier one at 09:00:00, this turn began at 09:00:02, its chat noted at 09:00:03. (The old guess, "no chat
  // in the last 5 seconds", called this the first of the day.)
  assert.equal(firstChatToday({ interactions: [chat(T), chat(T + 3 * SEC)] }, zone8, T + 4 * SEC, T + 2 * SEC), false);
  // A slow turn: began at 09:00:00, its chat noted at 09:00:01, the lines asked for at 09:00:09 (the old guess: not the first).
  assert.equal(firstChatToday({ interactions: [chat(T + SEC)] }, zone8, T + 9 * SEC, T), true);
  // Yesterday's chat and today's pats do not count.
  assert.equal(firstChatToday({ interactions: [chat(T - 12 * HOUR), { at: T - HOUR, kind: 'pat' }, chat(T + SEC)] }, zone8, T + 2 * SEC, T), true);
  // The start not known: only this turn's own chat today means first.
  assert.equal(firstChatToday({ interactions: [chat(T + SEC)] }, zone8, T + 2 * SEC, null), true);
  assert.equal(firstChatToday({ interactions: [chat(T - MIN), chat(T + SEC)] }, zone8, T + 2 * SEC, undefined), false);
});

test('through the host: yesterday\'s line comes on the first chat of the day only, read from the turn\'s real start', async () => {
  const w = await morning();
  try {
    const port = createHerDayChatPort(w.host);
    w.host.noteInteraction(FIRST, 'chat', T + 10 * SEC); // this turn's own chat (it began at T + 9 s)
    w.state.now = T + 20 * SEC;
    assert.match(port.lines({ owner: FIRST, text: '早', startedAt: T + 9 * SEC }), /昨天她记下的：/, 'the first chat today');
    w.host.noteInteraction(FIRST, 'chat', T + 23 * SEC); // the next message, two seconds later
    w.state.now = T + 24 * SEC;
    assert.doesNotMatch(port.lines({ owner: FIRST, text: '在吗', startedAt: T + 22 * SEC }), /昨天她记下的：/, 'not the first any more, though only seconds apart');
  } finally { w.cleanup(); }
});

test('a stretch she was away and has not written about: the names of her world come along, right after the facts; written about, they do not', async () => {
  const w = await morning();
  try {
    const port = createHerDayChatPort(w.host);
    const lines = port.lines({ owner: FIRST, text: '你昨晚干嘛了', startedAt: T + MIN }).split('\n');
    assert.match(lines[0], /^时间线/);
    assert.equal(lines[1], '她不在用户屏幕上的那段时间里，她在自己的世界里过着。');
    assert.equal(lines[2], '她自己世界里的名字（只是资料）：住处 小木屋；常去的地方 面包店、河边、集市；认识的人和小动物 阿福、老杨');
    assert.ok(await w.host.markReturnWritten(FIRST, T));
    const after = port.lines({ owner: FIRST, text: '你昨晚干嘛了', startedAt: T + MIN });
    assert.doesNotMatch(after, /她自己世界里的名字/);
    assert.doesNotMatch(after, /她在自己的世界里过着/);
  } finally { w.cleanup(); }
});

test('the names line: capped by the knob, home first, then places, then the ones she knows; none of those kinds or a knob of 0: none', () => {
  const page = world();
  assert.equal(worldNamesLine(page, 'zh-CN', 3), '她自己世界里的名字（只是资料）：住处 小木屋；常去的地方 面包店、河边');
  assert.equal(worldNamesLine(page, 'zh-CN', 0), '');
  assert.equal(worldNamesLine({ items: page.items.filter(i => i.kind === 'habit' || i.kind === 'like') }, 'zh-CN', 6), '');
  assert.equal(worldNamesLine(page, 'en', 4), 'Names in her own world (only material): home: 小木屋; places: 面包店, 河边, 集市');
});

test('an English card: the names line is English, and its lines get three times the characters (the facts and names alone are over 300)', async () => {
  const w = await morning({ english: true });
  try {
    const lines = createHerDayChatPort(w.host).lines({ owner: FIRST, text: 'what did you do last night', startedAt: T + MIN });
    assert.match(lines, /^Timeline/);
    assert.match(lines, /\nNames in her own world \(only material\): home: 小木屋/);
    assert.match(lines, /Baked a tray of biscuits/, 'today\'s entry still fits');
    assert.ok(Array.from(lines).length > HER_DAY_KNOBS.chat.totalChars && Array.from(lines).length <= 3 * HER_DAY_KNOBS.chat.totalChars);
  } finally { w.cleanup(); }
});

test('over the cap whole lines go from the end; the names go before the facts, and the facts line goes last', async () => {
  const w = await morning();
  try {
    const full = createHerDayChatPort(w.host).lines({ owner: FIRST, text: '面包店', startedAt: T + MIN }).split('\n');
    for (const cap of [Array.from(full.slice(0, 2).join('\n')).length, Array.from(full[0]).length + 1]) {
      const knobs: HerDayKnobs = { ...HER_DAY_KNOBS, chat: { ...HER_DAY_KNOBS.chat, totalChars: cap } };
      const capped = makeWorld({ start: T, directory: w.dir, knobs });
      try {
        capped.tickAt(T); // the same folder: the closed stretch is in the ledger already
        const lines = createHerDayChatPort(capped.host).lines({ owner: FIRST, text: '面包店', startedAt: T + MIN }).split('\n');
        assert.deepEqual(lines, full.slice(0, lines.length), 'a prefix of the whole lines');
        assert.equal(lines[0], full[0], 'the facts are the last to go');
        assert.ok(lines.length <= 2);
      } finally { /* same folder as w */ }
    }
  } finally { w.cleanup(); }
});

test('the chat path writes nothing: her files are byte for byte the same after the lines were read, also with an unwritten stretch', async () => {
  const w = await morning();
  try {
    const before = Object.fromEntries(w.files().map(file => [file, w.read(file)]));
    const port = createHerDayChatPort(w.host);
    for (let i = 0; i < 5; i++) port.lines({ owner: FIRST, text: i % 2 ? '你昨晚干嘛了' : '面包店和阿福', startedAt: T + i * SEC });
    await new Promise(resolve => setTimeout(resolve, 20)); // pause-ok: nothing is written
    assert.deepEqual(Object.fromEntries(w.files().map(file => [file, w.read(file)])), before);
  } finally { w.cleanup(); }
});
