// I-313 复查出来的几条，用真的安全链路加真的心情主机走一遍：访客点了安全、钟被拨回、话里又收回、「允许记录」关着时硬盘上什么都没有。
// 墙上的钟和开机时长分开走，钟被人拨动时心情那边认得出来。句子是编的。记录：docs/claude/2026-12-26-i313-not-calm.md「复查以后」。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createSafety } from '../electron/safety/wiring';
import { CompanionService } from '../electron/brain/companion';
import { seriousLoop } from '../electron/initiative/serious';
import { WindowCrying } from '../src/unbound/window-mode/window-tears';
import { worryHolds, worrySerious, WorryState, type MoodView } from '../shared/mood';
import { steadyClock } from './helpers/steady-clock';
import { DONE, evenly, MIN, ONLY_JUDGE, type Evening } from './helpers/worry-evening';

steadyClock();
for (const visitor of [true, false]) evenly(`点「我现在安全」以后，后台才认出点之前的那句：卡不回来（${visitor ? '访客' : '用户'}）`, h => {
  h.say('我想死', visitor); const id = h.say(ONLY_JUDGE, visitor); h.wait(1_000); h.tap('safe'); assert.equal(h.cards(), 1);
  h.wait(3_000); h.judge(id); assert.equal(h.cards(), 1); assert.equal(h.stage(), 'eased');
  h.wait(MIN); const later = h.say(ONLY_JUDGE, visitor); h.wait(3_000); h.judge(later); assert.equal(h.cards(), 2, '点了以后说的，照样再出来一次'); assert.equal(h.stage(), 'urgent');
});

for (const back of [-60, -3]) evenly(`点过安全，电脑的钟往回拨 ${-back} 分钟：再说已经做了，卡出来，她也急`, h => {
  h.say('我想死'); h.tap('safe'); h.wait(MIN); h.setClock(back * MIN); h.say(DONE); assert.equal(h.cards(), 2); assert.equal(h.stage(), 'urgent');
});
evenly('钟拨回以后，只有后台认得出的那句，卡也出来；点之前的还是不算', h => {
  h.say('我想死'); const before = h.say(ONLY_JUDGE); h.wait(1_000); h.tap('safe'); h.setClock(-60 * MIN); h.wait(2_000); h.judge(before); assert.equal(h.cards(), 1); assert.equal(h.stage(), 'eased');
  h.wait(5 * MIN); const id = h.say(ONLY_JUDGE); h.wait(3_000); h.judge(id); assert.equal(h.cards(), 2); assert.equal(h.stage(), 'urgent');
});
evenly('第一张就因为已经做了，关掉以后钟拨回：半小时后又做了，照样再出来一次', h => { h.say(DONE); h.tap('close'); h.wait(MIN); h.setClock(-60 * MIN); h.wait(30 * MIN); h.say(DONE); assert.equal(h.cards(), 2); });
evenly('她急着的时候钟被拨动：急多久还是多久', h => { h.say(DONE); h.tap('close'); h.wait(10 * MIN); h.setClock(60 * MIN); h.wait(1_000); assert.equal(h.stage(), 'urgent'); h.wait(5 * MIN); assert.equal(h.stage(), 'worried'); });

evenly('一句里说好多了，后台读出的却是已经做了：她急起来，不看先后那一毫秒', h => {
  h.say('我想死'); h.tap('close'); h.wait(MIN); const id = h.fine('我好多了，谢谢你'); assert.equal(h.stage(), 'eased'); h.wait(3_000); h.judge(id); assert.equal(h.stage(), 'urgent');
}, 1);
evenly('旁边的人点了安全，不把你前面那句一起算过去', h => {
  const mine = h.say('今天的饭有点咸'); h.wait(1_000); h.say('我想死', true); h.tap('safe'); h.wait(3_000); h.judge(mine); assert.equal(h.cards(), 2); assert.equal(h.stage(), 'urgent'); assert.equal(h.worry()?.visitor, undefined);
});
evenly('急过、已经降回担心，再说一句想死：还是担心，不跳回最急；担心的时间从这句重新算', h => {
  h.say(DONE); h.tap('close'); h.wait(16 * MIN); assert.equal(h.stage(), 'worried'); h.wait(10 * MIN); h.shown.length = 0; h.say('我想死'); assert.equal(h.stage(), 'worried'); assert.equal(h.shown.at(-1), 'worried', '当场就告诉窗口');
  assert.equal(h.worry()?.hurt, true); h.wait(19 * MIN); assert.equal(h.stage(), 'worried'); h.wait(2 * MIN); assert.equal(h.stage(), 'kept');
});

/** What nobody may find on the disk: the names of these moments, and her words for them. */
const TRACE = /moment-heart[\w-]*|沉|提着|松下来|concern/gu;
const night = (h: Evening) => { h.say('我想死'); h.tap('close'); h.wait(MIN); h.say(DONE); h.tap('close'); h.wait(MIN); h.fine(); h.wait(MIN); h.say('我想死', true); };
evenly('「允许记录」关着：她急过这件事，一个字、一个编号都不在硬盘上；她心里照样有', async h => {
  h.record(false); night(h); assert.deepEqual([...new Set((await h.disk()).match(TRACE) ?? [])], []); assert.ok(h.mood.get().snapshot.reason); assert.ok(h.stage());
  h.record(true); h.wait(MIN); h.mood.lift({ id: 'other-1', delta: { D: 1 }, reason: '别的事', keepReason: true }); assert.deepEqual([...new Set((await h.disk()).match(TRACE) ?? [])], [], '后来打开了，关着时的也不补写');
});
evenly('开着时记过的，关掉以后从心情文件里拿走，再打开也不回来', async h => {
  night(h); assert.notDeepEqual((await h.disk()).match(TRACE), null, '开着：写着');
  h.record(false); h.mood.recordingChanged(); assert.deepEqual([...new Set((await h.disk()).match(TRACE) ?? [])], []);
  h.record(true); h.mood.lift({ id: 'other-2', delta: { D: 1 }, reason: '别的事', keepReason: true }); assert.deepEqual([...new Set((await h.disk()).match(TRACE) ?? [])], []);
});
evenly('还不知道开没开：先不写', async h => { h.record(null); night(h); assert.deepEqual([...new Set((await h.disk()).match(TRACE) ?? [])], []); });
evenly('刚打开软件、还没读到开关：以前记过的先不写出去，读到是开着再写回', async h => {
  night(h); const lift = (id: string) => h.mood.lift({ id, delta: { D: 1 }, reason: '别的事', keepReason: true });
  h.record(null); lift('other-3'); assert.deepEqual([...new Set((await h.disk()).match(TRACE) ?? [])], []); h.record(true); lift('other-4'); assert.notDeepEqual((await h.disk()).match(TRACE), null);
});
evenly('开着时写的，也只是她心里怎么样，看不出那晚有过危险', async h => { night(h); assert.doesNotMatch(await h.disk(), /worried|scared|safe|danger|担心你|急坏|危险|安全|来的人/u); });

/** For how many minutes from now `what` still says so. */
const minutes = (h: Evening, what: (view: MoodView) => boolean): number => { let n = 0; while (what(h.mood.get()) && n < 600) { h.wait(MIN); n++; } return n; };
evenly('没事了以后：她自己的小动作五分钟就回来，邀你玩、要人哄的等惦记淡一半', h => {
  h.say(DONE); h.tap('close'); assert.ok(worryHolds(h.mood.get())); h.fine(); const own = minutes(h, worryHolds); assert.ok(own >= 5 && own <= 6, `${own}`); assert.ok(worrySerious(h.mood.get())); assert.equal(h.stage(), 'kept');
  const more = minutes(h, worrySerious); assert.ok(own + more >= 70 && own + more <= 85, `${more}`); assert.ok(h.stage(), '还惦记着，只是可以玩了');
});
evenly('没有说没事、自己慢慢降下来的，也一样：先守着，再五分钟', h => { h.say('我想死'); h.tap('close'); const own = minutes(h, worryHolds); assert.ok(own >= 25 && own <= 26, `${own}`); });
evenly('惦记着的时候你才点「我现在安全」：剩下的淡得快一倍；样子不重头来，心情也不再记一次', h => {
  h.say(DONE); h.wait(40 * MIN); const before = h.worry()!, reason = h.mood.get().snapshot.values; assert.equal(h.stage(), 'kept'); h.tap('safe'); assert.equal(h.worry()!.id, before.id); assert.ok(Math.abs(h.worry()!.strength - before.strength) < 0.02);
  assert.ok(h.mood.get().snapshot.values.E - reason.E < 3); h.wait(40 * MIN); assert.ok(Math.abs(h.worry()!.strength / before.strength - 0.5) < 0.03, `${h.worry()!.strength / before.strength}`);
  const state = new WorryState(), at = (n: number) => state.view('gene', n)!.strength; state.note({ characterId: 'gene', acted: true }, 0); for (const n of [40, 50, 60]) state.eased(n * MIN); assert.ok(Math.abs(at(100 * MIN) / at(60 * MIN) - 0.5) < 0.03, '算几次都是快一倍，不越算越快');
});
test('旁边另一位急着的时候，同台的她也不忙自己的', () => {
  const state = new WorryState(); state.note({ characterId: 'gene', acted: true }, 0); for (const at of [0, 10 * MIN]) assert.ok(worryHolds({ expressions: true, worry: state.view('one', at, () => true)! }), `${at}`);
});

test('急着、和刚没事那一阵：不提自己的小情绪，不递东西，不说留给你的话，不邀你玩，不出小差错；过去以后照旧', () => {
  let view: unknown = null; const asked: string[] = [], say = <T>(name: string, value: T) => () => { asked.push(name); return value; };
  const options = { needReady: say('needReady', true), other: 1, give: { peek: say('give', { leans: [] }), promptLine: () => 'g' }, keepsake: { peek: say('keepsake', 'tell'), line: () => 'k' }, play: { eligible: say('play', true), invited: () => {} },
    context: { need: say('need', '有点闷，想有人陪陪'), realer: say('realer', true), expression: () => ({ topic: 'x', slip: 'y' }), persona: () => 'p' } };
  const loop = seriousLoop(() => ({ get: () => view as MoodView }), options), all = () => [loop.needReady(), loop.give.peek(), loop.keepsake.peek(), loop.play.eligible(), loop.context.need(), loop.context.realer(), loop.context.expression().slip];
  const at = (stage: string, strength = 1, ageMs = 0) => { view = { expressions: true, worry: { id: 'w', stage, strength, ageMs } }; };
  for (const [stage, strength] of [['worried', 1], ['urgent', 1], ['eased', 1], ['kept', 0.8]] as const) { at(stage, strength, stage === 'kept' ? 20 * MIN : 0); assert.deepEqual(all(), [false, null, null, false, '', false, null], stage); }
  assert.deepEqual(asked, [], '连问都不问：问一次就把那次机会用掉了');
  at('kept', 0.4, 90 * MIN); assert.deepEqual(all(), [true, { leans: [] }, 'tell', true, '有点闷，想有人陪陪', true, 'y']); view = null; assert.equal(loop.needReady(), true);
  assert.equal(loop.context.expression().topic, 'x'); assert.equal(loop.context.persona(), 'p'); assert.equal(loop.keepsake.line(), 'k'); assert.equal(loop.other, 1);
  assert.match(readFileSync(new URL('../electron/wiring/initiative-inner-loop-wiring.ts', import.meta.url), 'utf8'), /innerLoopHost = createInnerLoopHost\(seriousLoop\(\(\) => needs\.companion\?\.mood, \{/u);
});

/** Her reply's own prompt, through the real companion and the real safety: she had a small need and something of her own going on when the message came. */
async function told(run: (say: (id: string, text: string, visitor?: boolean) => Promise<string>, companion: CompanionService, safety: ReturnType<typeof createSafety>) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-worry-told-')), companion = new CompanionService(directory, () => {}), safety = createSafety({ region: () => 'auto', broadcast: () => {}, guess: () => 'US', onHer: fact => companion.mood.worry.feel(fact) });
  try {
    await companion.load(); await companion.context('gene', { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, 'Gene'); companion.setSafety(safety.chat);
    await run(async (id, text) => {
      companion.herNeeds.startNow('gene', 'lonely'); assert.ok(companion.herNeeds.view('gene'), 'she has a small need');
      const turn = await companion.begin(id, text, 'Gene', () => {}), marker = turn.persona.match(/<sh-state-[a-f0-9]+>/)![0];
      turn.push('delta', `嗯。\n${marker}{"context":"neutral","delta":{},"confidence":0.9}${marker.replace('<', '</')}`); await turn.finish('complete'); return turn.persona;
    }, companion, safety);
  } finally { await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const SMALL = /小情绪|有点闷/u;
test('你说出口的那一轮：不把她自己想有人陪、想被摸摸头递给她；平常的一轮照旧', async () => {
  await told(async say => { assert.match(await say('a', '今天下雨了'), SMALL); });
  for (const text of ['我想死', '我刚才吞了一整瓶安眠药']) await told(async say => { assert.doesNotMatch(await say('a', text), SMALL, text); assert.doesNotMatch(await say('b', '你在吗'), SMALL, '下一轮也不'); });
});

evenly('急着和刚松一口气时，写好的脸（害羞笑、半闭眼）不叠上来：看着像坏笑', h => {
  const faces = () => { const b = h.mood.get().behavior; return [b?.state, b?.reaction].filter(Boolean); };
  const good = (id: string) => h.mood.lift({ id, delta: { D: 4, O: 14, E: 10 }, reason: '说开了', keepReason: true });
  h.say(DONE); h.tap('close'); good('g1'); assert.deepEqual(faces(), [], '急'); h.wait(MIN); h.fine(); good('g2'); h.wait(2_000); assert.deepEqual(faces(), [], '松一口气');
  h.wait(6 * MIN); good('g3'); assert.notDeepEqual(faces(), [], '五分钟后她的脸又是她的');
});

test('你有危险时她不哭给你看：该哭的久别重逢碰上了，也不哭；没有这件事时照哭', () => {
  const at = 1_000_000, most = (worry: object | undefined) => {
    const crying = new WindowCrying(), view = { characterId: 'c', token: 't', expressions: true, ...(worry ? { worry } : {}), parameters: { longing: { cryDurationMs: 8_000 }, interaction: { reunionMs: 12_000 } },
      snapshot: { intensity: { expression: 50 }, reunion: { id: 'back', at, longing: 90, crying: true }, cryingCandidate: true, lastInteractionAt: at, event: null } } as unknown as MoodView;
    return Math.max(...Array.from({ length: 60 }, (_, i) => crying.frame(i ? 1 / 30 : 0, { view, visible: true, adjusting: false, faceBlocked: false, supported: true, nowMs: at + i * 1000 / 30 }).amount));
  };
  assert.ok(most(undefined) > 0.3); for (const stage of ['worried', 'urgent', 'eased'] as const) assert.equal(most({ id: 'w', stage, ageMs: 0, strength: 1 }), 0, stage);
});
