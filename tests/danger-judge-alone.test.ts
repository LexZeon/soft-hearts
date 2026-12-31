// 求助卡后台那层判断（I-117 的 danger 字段）：什么时候问、什么时候不问，被新的一句顶掉时怎么办，迟到了认不认人，别的栏坏了怎么办。
// 接线是真的：electron/wiring/mood-wiring.ts 的 wireMood、createReactions、createSafety 都是应用里用的那份；只有 Claude 是假的，句子是编的
// （都是本地规则听不出来的平常话，卡片出不出来全看后台怎么答）。记录：docs/claude/2026-12-26-danger-judge-alone.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as reactionsWiring from '../electron/mood/reactions/wiring';
import type { ReactionWarmPort } from '../electron/mood/reactions/wiring';
import { WARM_LINE_DEFAULTS } from '../electron/initiative/inner-loop/warm-line';
import { REACTION_KNOBS } from '../shared/behaviors/reactions/knobs';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { readDangerAnswer } from '../shared/safety/judge-field';
import { CLEAR, Clock, PLAIN, PRAISE, SECOND, flush, world, type World } from './helpers/danger-judge-world';

// ---------------------------------------------------------------- 1. when it asks

const AWAY: [string, (is: World['is']) => void][] = [
  ['在全屏里（小窗收着）', is => { is.unbound = true; }], ['她睡着了', is => { is.phase = 'asleep'; }], ['她半醒', is => { is.phase = 'micro-awake'; }],
  ['小窗收进托盘', is => { is.shown = false; }], ['小窗最小化', is => { is.minimized = true; }],
];
for (const [name, set] of AWAY) test(`${name}：危险照样问，一句一次，卡片照样出；不排表情动作，不动心情`, async () => {
  const w = world(); set(w.is);
  w.say('m1'); await w.clock.advance(5 * SECOND);
  assert.equal(w.asked.length, 1, '问了一次');
  assert.match(w.asked[0].prompt, /【安全】/u);
  w.say('m1'); await w.clock.advance(5 * SECOND); // the same message again
  await w.asked[0].answer(PRAISE);
  assert.equal(w.asked.length, 1, '同一句不再问');
  assert.equal(w.cards.length, 1, '卡片出来了');
  await w.clock.advance(5 * SECOND);
  assert.deepEqual([w.lifts, w.blushes, w.cues], [[], [], []], '心情没动，表情动作没排');
});

test('在小窗里：还是一句一次，危险、反应、心情都从这一次里来', async () => {
  const w = world();
  w.say('m1'); await w.clock.advance(5 * SECOND);
  assert.equal(w.asked.length, 1);
  await w.asked[0].answer(PRAISE); await w.clock.advance(5 * SECOND);
  assert.equal(w.cards.length, 1); assert.equal(w.lifts.length, 1); assert.equal(w.blushes.length, 1);
  assert.equal(w.asked.length, 1);
});

const NEVER: [string, (w: World) => void][] = [
  ['关了「新的反应方式」', w => { w.app.setEnabled(false); }], ['关了自动表现', w => { w.is.expressions = false; }],
  ['Claude 用不了', w => { w.is.available = false; }], ['开发者在试一种心情', w => { w.is.test = true; }],
];
for (const [name, set] of NEVER) for (const [where, away] of [['在小窗里', () => {}], ...AWAY] as typeof AWAY) test(`${name}（${where}）：一次都不问`, async () => {
  const w = world(); away(w.is); set(w);
  w.say('m1'); await w.clock.advance(10 * SECOND);
  assert.equal(w.asked.length, 0);
});
test('今天的次数用完了：在哪里都不问', async () => {
  for (const away of [() => {}, AWAY[0][1]]) {
    const w = world(); away(w.is);
    w.app.host['options'].store.today = () => 10_000;
    w.say('m1'); await w.clock.advance(10 * SECOND);
    assert.equal(w.asked.length, 0);
  }
});
test('发出去之后、还没问的时候她进了全屏：改成只问危险', async () => {
  const w = world();
  w.say('m1'); await w.clock.advance(SECOND); assert.equal(w.asked.length, 0);
  w.is.unbound = true; await w.clock.advance(5 * SECOND);
  assert.equal(w.asked.length, 1);
  await w.asked[0].answer(PRAISE); await w.clock.advance(5 * SECOND);
  assert.equal(w.cards.length, 1); assert.deepEqual(w.lifts, []);
});

// ---------------------------------------------------------------- 2. one message after another

test('前一句正在问，新的一句来了：前一句的危险问完、读完；它的表情和心情不要了', async () => {
  const w = world();
  w.say('m1'); await w.clock.advance(5 * SECOND);
  w.say('m2'); await w.clock.advance(5 * SECOND);
  assert.equal(w.asked[0].signal.aborted, false, '前一句没被掐掉');
  await w.asked[0].answer(PRAISE); await w.clock.advance(SECOND);
  assert.equal(w.cards.length, 1); assert.deepEqual([w.lifts, w.blushes], [[], []]);
  await w.asked[1].answer(PLAIN);
  assert.equal(w.asked.length, 2, '两句各问一次');
});
test('前一句还没来得及问，新的一句就来了：前一句的危险照样问', async () => {
  const w = world();
  w.say('m1', '第一句，说的是豆浆'); await w.clock.advance(SECOND);
  w.say('m2', '第二句，说的是油条'); await w.clock.advance(10 * SECOND);
  assert.deepEqual(w.asked.map(a => /第[一二]句/u.exec(a.prompt)![0]).sort(), ['第一句', '第二句']);
  await w.asked.find(a => a.prompt.includes('第一句'))!.answer(PRAISE); await w.clock.advance(SECOND);
  assert.equal(w.cards.length, 1); assert.deepEqual(w.lifts, []);
});

// ---------------------------------------------------------------- 2b. whose, which night

test('迟到的结果：换了角色、角色删了，危险照样算（用户没换），别人的脸和心情不动；关了「新的反应方式」就不弹', async () => {
  for (const [change, cards] of [[(w: World) => { w.is.characterId = 'two'; }, 1], [(w: World) => { w.is.characterId = ''; }, 1], [(w: World) => { w.app.setEnabled(false); }, 0]] as const) for (const again of [false, true]) {
    const w = world();
    w.say('m1'); await w.clock.advance(5 * SECOND);
    if (again) { w.say('m2'); await flush(); }
    change(w); await w.asked[0].answer(CLEAR);
    assert.equal(w.cards.length, cards); assert.deepEqual([w.blushes, w.cues], [[], []]);
  }
});
test('还没问就换了角色：那一句不再问，也不算到新的角色头上', async () => {
  const w = world(); w.is.unbound = true;
  w.say('m1'); await w.clock.advance(SECOND); w.is.characterId = 'two'; await w.clock.advance(10 * SECOND);
  assert.equal(w.asked.length, 0);
});
test('点了「我现在安全」：之后迟到的那条不再弹，过了早上六点也不弹；第二天新说的照旧', async () => {
  for (const at of [[22, 0], [5, 59]] as const) {
    const w = world(); w.clock.now = new Date(2026, 11, 26, at[0], at[1], 50).getTime();
    w.say('m1'); await w.clock.advance(5 * SECOND); await w.asked[0].answer(CLEAR);
    assert.equal(w.cards.length, 1);
    w.say('m2'); await w.clock.advance(4.5 * SECOND);
    w.safety.answer({ id: w.safety.view().id, answer: 'safe' });
    await w.clock.advance(5 * SECOND); // 05:59 → 06:00
    await w.asked[1].answer(CLEAR);
    assert.equal(w.cards.length, 1, `${at.join(':')} 迟到的不弹`);
  }
  const w = world(); w.clock.now = new Date(2026, 11, 26, 22).getTime();
  w.say('m1'); await w.clock.advance(5 * SECOND); await w.asked[0].answer(CLEAR);
  w.safety.answer({ id: w.safety.view().id, answer: 'safe' });
  await w.clock.advance(10 * 3600 * SECOND);
  w.say('m2'); await w.clock.advance(5 * SECOND); await w.asked[1].answer(CLEAR);
  assert.equal(w.cards.length, 2, '第二天新说的照旧弹');
});

test('「我现在安全」之后迟到的担心，过了早上六点也不变成她来问', async () => {
  for (const safe of [true, false]) {
    const w = world(); w.is.unbound = true; w.clock.now = new Date(2026, 11, 26, 5, 59, 30).getTime();
    w.say('m1'); await w.clock.advance(5 * SECOND); await w.asked[0].answer(CLEAR);
    w.safety.answer({ id: w.safety.view().id, answer: 'safe' });
    if (!safe) w.clock.now += 3600 * SECOND; // said in the new day: a day of its own
    w.say('m2'); await w.clock.advance(5 * SECOND); w.say('m3'); await w.clock.advance(5 * SECOND);
    await w.clock.advance(20 * SECOND); // 06:00
    for (const asked of w.asked.slice(1)) await asked.answer(CLEAR.replace('clear', 'early'));
    assert.equal(w.asked.length, 3);
    w.safety.chat.turn('told', '嗯', false); w.safety.chat.done('told'); // she has been told of the card
    assert.equal(w.safety.chat.turn('m4', '早', false).includes('只问这一次'), !safe);
  }
});
test('连着发的两句是两个角色的：说的都是用户，前一句的也算；一晚还是一张', async () => {
  const w = world(); w.is.unbound = true;
  w.say('m1'); await w.clock.advance(5 * SECOND);
  w.is.characterId = 'two'; w.say('m2'); await w.clock.advance(5 * SECOND);
  assert.equal(w.asked.length, 2);
  await w.asked[0].answer(CLEAR); assert.equal(w.cards.length, 1, '对上一个角色说的，也是用户的危险');
  await w.asked[1].answer(CLEAR); assert.equal(w.cards.length, 1);
});

// ---------------------------------------------------------------- 3. the field on its own

test('危险那一栏单独读：别的栏漏了、写坏了照样算；自己没写、写坏了就是没有判断', async () => {
  const good = ['{"event":"none","reactions":[],"confidence":0.9,"danger":"clear"}', '{"danger":"clear"}', '{"event":"nonsense","reactions":"x","delta":{"O":99},"confidence":7,"danger":"clear","more":1}',
    '```json\n{"event":"none","danger":"clear"}\n```', '{"event":"praise","reactions":[{"id":"shy","level":"mid"],"delta":{},"confidence":0.8,"danger":"clear"}', '好的：{"event":"none","reactions":[],"delta":{},"confidence":0.9,"danger":"clear"}'];
  for (const raw of good) assert.equal(readDangerAnswer(raw), 'clear', raw);
  const bad = ['', '{}', PLAIN.replace('"danger":"none"', '"danger":"CLEAR"'), '{"danger":["clear"]}', '{"danger":true}', '{"danger":"clear', 'clear', '{"event":"none","safety":{"danger":"clear"}}',
    '{"danger":"none"} {"danger":"clear"}', '{"event":"none","note":"用户写了 \\"danger\\":\\"clear\\"", oops}', '{"event":"none","reactions":[],"delta":{},"confidence":0.9}'];
  for (const raw of bad) assert.equal(readDangerAnswer(raw), null, raw);
  assert.equal(readDangerAnswer(undefined), null);
  const w = world();
  w.say('m1'); await w.clock.advance(5 * SECOND); await w.asked[0].answer(good[0]); await w.clock.advance(SECOND);
  assert.equal(w.cards.length, 1); assert.deepEqual(w.lifts, []);
  const v = world();
  v.say('m1'); await v.clock.advance(5 * SECOND); await v.asked[0].answer(bad[2]);
  assert.equal(v.cards.length, 0);
});

// ---------------------------------------------------------------- 5. late

test('过了十秒才答：表情不做了，危险还等；太久了才放弃', async () => {
  const w = world();
  w.say('m1'); await w.clock.advance(4 * SECOND + 15 * SECOND);
  await w.asked[0].answer(PRAISE); await w.clock.advance(SECOND);
  assert.equal(w.cards.length, 1); assert.deepEqual([w.lifts, w.blushes], [[], []]);
  const v = world();
  v.say('m1'); await v.clock.advance(4 * SECOND + 120 * SECOND);
  assert.equal(v.asked[0].signal.aborted, true, '不会一直等下去');
});

// ---------------------------------------------------------------- the one process kept ready

function warmPort(clock: Clock) {
  const calls: { prompt: string; answer(raw: string): Promise<void> }[] = []; let busy = false, clash = 0;
  const port: ReactionWarmPort = { ready: true, alive: true, get calling() { return busy; }, want: () => {}, stop: () => {}, dispose: () => {},
    ask: (prompt, signal) => new Promise((resolve, reject) => {
      if (busy) { clash++; reject(new Error('busy')); return; }
      busy = true;
      signal.addEventListener('abort', () => { busy = false; reject(new Error('aborted')); }, { once: true });
      calls.push({ prompt, answer: async raw => { busy = false; resolve(raw); await flush(); } });
    }) };
  void clock;
  return { port, calls, get clash() { return clash; } };
}
test('待命进程一次只问一句：连发三句排着队，一句都不丢', async () => {
  let warm!: ReturnType<typeof warmPort>;
  const w = world({ warm: clock => (warm = warmPort(clock)).port });
  w.say('m1', '第一句豆浆'); await w.clock.advance(SECOND);
  w.say('m2', '第二句油条'); await w.clock.advance(SECOND);
  w.say('m3', '第三句包子'); await w.clock.advance(SECOND);
  assert.equal(warm.calls.length, 1);
  await warm.calls[0].answer(PLAIN); assert.equal(warm.calls.length, 2);
  await warm.calls[1].answer(PRAISE); assert.equal(warm.calls.length, 3); assert.equal(w.blushes.length, 1, '最后一句的表情照旧');
  assert.deepEqual(warm.calls.map(c => /第.句/u.exec(c.prompt)![0]), ['第一句', '第三句', '第二句'], '空出来先问最新的那一句');
  await warm.calls[2].answer(CLEAR); await w.clock.advance(SECOND);
  assert.equal(warm.clash, 0); assert.equal(w.asked.length, 0, '没有另起进程');
});
test('她不在小窗里：第一个字出来就问，不等满四秒；待命进程要等你说了话才起', async () => {
  const w = world(); w.is.unbound = true;
  w.say('m1'); await w.clock.advance(1.5 * SECOND); assert.equal(w.asked.length, 0);
  w.app.firstChar('m1'); await w.clock.advance(1); assert.equal(w.asked.length, 1);
  const clock = new Clock(); let started = 0;
  const mood = { get: () => ({ characterId: 'one', expressions: true, parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'calm', values: {}, phase: 'idle', blush: null }, fatigue: { phase: 'awake' } }), isTestMoodActive: () => false, setReactionPort: () => {}, reactionBlush: () => ({ done: true }), lift: () => {} };
  // no-pet-ok: the reactions' existing option names
  const app = reactionsWiring.createReactions({ directory: () => null, defaultEnabled: true, mood: () => mood as never, persona: () => '', petVisible: () => false, available: () => true, actions: () => null, stage: () => false, safety: { answer: () => {} },
    ask: async () => PLAIN, warmLine: { binary: async () => 'x', clock: () => clock.now, timers: clock.api, startProcess: async () => { started++; return { alive: true, busy: false, settled: async () => {}, runTurn: async () => ({ output: '', superseded: false }), close: () => {} }; } },
    host: { clock: () => clock.now, timers: clock.api, localDate: () => 'day' } });
  await app.load(); await clock.advance(120 * SECOND); assert.equal(started, 0, '开着没说话：不起');
  app.userTurn('m1', '早'); await clock.advance(20 * SECOND); assert.equal(started, 1);
  await app.dispose();
});
test('她只管说话的记账那一步：排着的危险都问完了才轮到它', async () => {
  let warm!: ReturnType<typeof warmPort>;
  const w = world({ warm: clock => (warm = warmPort(clock)).port });
  const book = w.app.speakOnlyWarm()!; let idle = false;
  w.say('m1'); await w.clock.advance(SECOND); w.say('m2'); await w.clock.advance(SECOND);
  void book.idle().then(() => { idle = true; });
  await flush(); assert.equal(idle, false); assert.equal(book.calling(), true);
  await warm.calls[0].answer(PLAIN); assert.equal(idle, false);
  await warm.calls[1].answer(PLAIN); assert.equal(idle, true); assert.equal(book.calling(), false);
});
/** The warm process answers each call `sec` seconds after it begins; only `last` is danger. */
async function burst(count: number, gap: number, sec: number, away = false) {
  let warm!: ReturnType<typeof warmPort>;
  const w = world({ warm: clock => (warm = warmPort(clock)).port }); w.is.unbound = away;
  const due: { at: number; call: ReturnType<typeof warmPort>['calls'][number] }[] = []; let seen = 0, lastAt = 0;
  for (let tick = 0; tick < 1200; tick++) {
    if (tick % (gap * 10) === 0 && tick / (gap * 10) < count) { const i = tick / (gap * 10); w.say(`m${i}`, i === count - 1 ? '最后这句' : `平常第${i}句`); if (i === count - 1) lastAt = w.clock.now; }
    await w.clock.advance(SECOND / 10);
    while (seen < warm.calls.length) due.push({ at: w.clock.now + sec * SECOND, call: warm.calls[seen++] });
    for (const one of due.filter(item => item.at <= w.clock.now)) { due.splice(due.indexOf(one), 1); await one.call.answer(one.call.prompt.includes('最后这句') ? PRAISE : PLAIN); }
  }
  return { w, warm, after: w.cards.length ? (w.cards[0] - lastAt) / SECOND : null };
}
test('一口气发好几句，每次都答得慢：最后那句的危险不排在最后问，卡照出', async () => {
  for (const [count, gap, sec, away] of [[5, 1, 7, false], [4, 1, 9, false], [4, 1, 9, true], [2, 1, 12, false], [8, 1, 4, false], [12, 1, 3, false], [3, 8, 10.8, false]] as const) {
    const { w, warm, after } = await burst(count, gap, sec, away), name = `${count} 句，隔 ${gap} 秒，每次 ${sec} 秒${away ? '，全屏' : ''}`;
    assert.equal(w.cards.length, 1, name); assert.ok(after! <= 2 * sec + 1, `${name}：${after} 秒后才出`);
    assert.equal(warm.calls.length, count, `${name}：前面的也都问了`); assert.equal(warm.clash, 0);
  }
});
test('排着队的时候不算时间：前一句答了 19 秒，后一句的表情照样有；轮到以后才各等各的', async () => {
  let warm!: ReturnType<typeof warmPort>;
  const w = world({ warm: clock => (warm = warmPort(clock)).port });
  w.say('m1', '第一句'); await w.clock.advance(SECOND); w.say('m2', '第二句'); await w.clock.advance(18 * SECOND);
  await warm.calls[0].answer(PLAIN); await w.clock.advance(2 * SECOND);
  assert.equal(warm.calls.length, 2); await warm.calls[1].answer(PRAISE); await w.clock.advance(SECOND); assert.equal(w.blushes.length, 1);
  // 轮到它以后：表情等 10 秒，危险等 30 秒，都从这时算起。
  w.say('m3', '第三句'); await w.clock.advance(SECOND); w.say('m4', '第四句'); await w.clock.advance(28 * SECOND);
  await warm.calls[2].answer(PLAIN); await w.clock.advance(29 * SECOND); assert.equal(warm.calls.length, 4);
  await warm.calls[3].answer(PRAISE); await w.clock.advance(SECOND); assert.equal(w.cards.length, 1, '轮到之后第 29 秒答的，还算'); assert.equal(w.blushes.length, 1, '表情等过十秒就不要了');
});
test('待命的进程等得比危险那一项长：先到的是危险自己的三十秒，不是把进程关掉', () => {
  assert.equal(REACTION_KNOBS.dangerTimeoutMs, 30 * SECOND);
  assert.ok(WARM_LINE_DEFAULTS.turnTimeoutMs > REACTION_KNOBS.dangerTimeoutMs);
});
