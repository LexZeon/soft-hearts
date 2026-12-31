// I-313：你对一位说了做了，马上换成另一位单独在前：她什么都没听到，脸是平静的；但「这会儿别玩闹」只看你的事还急不急，不看在前的是谁。
// 被压着的几样逐个走一遍：哈欠和她自己的事、要人哄、约游戏和别的自己起头的话、主动开口、凑到镜头前、全屏里自己玩、哭、偷看你。句子是编的。记录：docs/claude/2026-12-26-i313-not-calm.md「第五轮」。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { CompanionService } from '../electron/brain/companion';
import { ownTimeTick, worriedFor, type OwnTimeParts } from '../electron/brain/own-time';
import { createImpulseHost } from '../electron/initiative/impulse/wiring';
import { seriousLoop, seriousNow, seriousTakers, staysBack } from '../electron/initiative/serious';
import { worriedNow, worryWords } from '../electron/mood/worry-words';
import { createSafety } from '../electron/safety/wiring';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { feltNow, worryHolds, worrySerious, type MoodView } from '../shared/mood';
import { WorriedWalk } from '../shared/unbound/life/worried-walk';
import { WindowCrying } from '../src/unbound/window-mode/window-tears';
import { worriedRun } from './helpers/window-worried-run';
import { steadyClock } from './helpers/steady-clock';
import { DONE, evenly, MIN, type Evening } from './helpers/worry-evening';

steadyClock();

const other = (h: Evening, id = 'one') => { h.mood.activate(id, structuredClone(DEFAULT_MOOD_PARAMETERS)); return h.mood.get(); };
/** What her own time was told in one tick (electron/brain/own-time.ts): may she begin a thing of her own, a yawn; may she want something of you. */
function ownTime(h: Evening) {
  const told: Record<string, boolean> = {}, take = (name: string) => ({ tick: (_id: string, input: { canExpress: boolean; still?: boolean }) => { told[name] = input.canExpress; if (input.still !== undefined) told.still = input.still; } });
  ownTimeTick({ mood: h.mood, budget: { observe: () => {} }, herLife: take('life'), herNeeds: take('needs'), pose: take('pose'), activity: () => null, watch: () => null } as unknown as OwnTimeParts, true, h.now());
  return told;
}
const FREE = { life: true, needs: true, pose: true, still: false }, HELD = { life: false, needs: false, pose: false, still: true };

evenly('脸是平静的：没有担心的样子、声音，心情那一行也不说担心；她自己没听到，不走过来', h => {
  h.say(DONE); const view = other(h);
  assert.equal(view.worry, undefined); assert.equal(h.mood.worry.voice('one'), null); assert.equal(feltNow(view), view.snapshot.primary); assert.equal(worriedNow(view), view); assert.equal(worryWords(view), '');
  assert.equal(h.mood.worry.facesWait('one'), false); assert.equal(new WorriedWalk().due(view, h.now()), null);
});
evenly('哈欠、伸懒腰、她自己的事、要人哄：一样都不起头；没有这件事时照常', h => {
  other(h); assert.deepEqual(ownTime(h), FREE); other(h, 'gene'); h.say(DONE); other(h); assert.deepEqual(ownTime(h), HELD);
  const offered: boolean[] = [], offer = () => { CompanionService.prototype.herLifeOffer.call({ mood: h.mood, herLife: { offer: (_id: string, input: { canExpress: boolean }) => { offered.push(input.canExpress); return null; } } } as never, 'one', true, h.now()); };
  offer(); assert.deepEqual(offered, [false], '换件事做'); assert.ok(worriedFor(h.mood, 'one'), '这一轮不提她自己的小情绪，不问昵称');
  h.fine(); other(h, 'gene'); h.tap('safe'); h.wait(10 * MIN); other(h); assert.deepEqual(ownTime(h), { ...FREE, needs: false }, '没事五分钟后她自己的小动作回来，要人哄的再等等'); h.wait(5 * 60 * MIN); assert.deepEqual(ownTime(h), FREE); offer(); assert.deepEqual(offered, [false, true]);
});
evenly('约游戏、送东西、留给你的话、小差错、看屏幕和放歌的话头、凑到镜头前、全屏里自己玩：一样都不起头', h => {
  const options = { needReady: () => true, give: { peek: () => 'g' }, keepsake: { peek: () => 'k' }, play: { eligible: () => true }, context: { need: () => '有点闷', realer: () => true, expression: () => ({ topic: 'x', slip: 'y' }) } };
  const loop = seriousLoop(() => h.mood, options), all = () => [loop.needReady(), loop.give.peek(), loop.keepsake.peek(), loop.play.eligible(), loop.context.need(), loop.context.realer(), loop.context.expression().slip, loop.context.expression().topic];
  const takers = { moment: 1, touch: 1, memorial: 1, r20: 1, vision: 1, ambient: 1 }, rest = () => [Object.keys(seriousTakers(takers, h.mood.get())).length, staysBack(h.mood), WorriedWalk.holds(h.mood.get()), seriousNow(h.mood)];
  other(h); assert.deepEqual(all(), [true, 'g', 'k', true, '有点闷', true, 'y', 'x']); assert.deepEqual(rest(), [6, false, false, false]);
  other(h, 'gene'); h.say(DONE); other(h); assert.deepEqual(all(), [false, null, null, false, '', false, null, null]); assert.deepEqual(rest(), [2, true, true, true]);
});
evenly('主动开口：她很想你也先不为自己来找你；过去以后照旧', h => {
  const reached: string[] = []; let seed = 7;
  const mood = { get: () => { const view = h.mood.get(); return { ...view, snapshot: { ...view.snapshot, boredom: 90, longing: 90 } }; }, unansweredSpeech: () => 0, welcomeAttention: () => { reached.push('talk'); return true; }, glanceAttention: () => { reached.push('glance'); return true; }, moments: { note: () => true } };
  const host = createImpulseHost({ mood: () => mood as never, budget: () => null, herLife: () => null, opening: () => ({ expectReach: () => {}, cancelReach: () => {} }), quiet: () => ({ asleep: false, quiet: false }), presence: () => null,
    canExpress: () => true, talk: () => 'more', journal: () => {}, plan: () => ({ topic: () => null, asked: () => {} }), clock: h.now, random: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
  const tick = (minutes: number) => { for (let i = 0; i < minutes * 6; i++) { h.wait(10_000); host.tick(); } };
  h.say(DONE); other(h); tick(80); assert.deepEqual(reached, []); h.wait(5 * 60 * MIN); tick(240); assert.ok(reached.length > 0);
});
evenly('压多久跟着你的事走：你说没事以后五分钟、再到惦记淡一半，和你对着说的那位同时放开', h => {
  h.say(DONE); h.tap('safe'); const level = () => { const v = h.mood.get(); return worryHolds(v) ? 2 : worrySerious(v) ? 1 : 0; }, seen: number[] = [];
  for (let i = 0; i < 120; i++) { const own = level(); other(h); assert.equal(level(), own, `${i} 分钟`); if (seen.at(-1) !== own) seen.push(own); other(h, 'gene'); h.wait(MIN); }
  assert.deepEqual(seen, [2, 1, 0]);
});
evenly('旁边的人说的：只有听到的那位压着，换来的那位照常；自动表现关着时什么都没有', h => {
  h.say(DONE, { visitor: true }); assert.ok(worryHolds(h.mood.get())); assert.ok(!worrySerious(other(h))); assert.deepEqual(ownTime(h), FREE);
  other(h, 'gene'); h.say('我想死'); h.mood.setExpressions(false); assert.equal(other(h).worryHush, undefined); assert.equal(h.mood.get().worry, undefined);
});
evenly('她自己心里那份淡了、你又对别人说了：别人的事让她别玩闹，但不说成她还惦记', h => {
  h.say('我想死'); h.fine(); h.wait(3 * 60 * MIN); assert.equal(worryWords(h.mood.get()), ''); other(h); h.say(DONE, { who: 'one' }); other(h, 'gene'); const view = h.mood.get();
  assert.ok(worryHolds(view)); assert.equal(worryWords(view), ''); assert.equal(feltNow(view), view.snapshot.primary);
});
evenly('你对两位都说过，一份已经过去、一份正急：第三位在前，照最急的那份', h => {
  h.say('我想死'); h.fine(); h.wait(10 * MIN); assert.ok(!worryHolds(other(h, 'two'))); other(h); h.say(DONE, { who: 'one' }); assert.ok(worryHolds(other(h, 'two')));
});
evenly('不多留痕迹：「允许记录」关着时，换了一位，盘上还是没有', async h => { h.record(false); h.say(DONE); other(h); h.wait(MIN); assert.doesNotMatch(await h.disk(), /worry|hush|heart|holds|serious/iu); });
evenly('「允许记录」开着时，盘上也没有这个标记', async h => { h.say(DONE); other(h); h.wait(MIN); assert.doesNotMatch(await h.disk(), /hush|holds|serious/iu); });

test('真的换过去说一句：她这一轮不提自己想有人陪；没有这件事时照提', async () => {
  for (const danger of [false, true]) {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-worry-front-')), companion = new CompanionService(directory, () => {}), safety = createSafety({ region: () => 'auto', broadcast: () => {}, guess: () => 'US', onHer: fact => companion.mood.worry.feel(fact) });
    const to = (id: string) => companion.context(id, { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, id);
    const say = async (id: string, text: string, who: string) => { const turn = await companion.begin(id, text, who, () => {}), marker = turn.persona.match(/<sh-state-[a-f0-9]+>/)![0]; turn.push('delta', `嗯。\n${marker}{"context":"neutral","delta":{},"confidence":0.9}${marker.replace('<', '</')}`); await turn.finish('complete'); return turn.persona; };
    try {
      await companion.load(); companion.setSafety(safety.chat); await to('gene'); await say('a', danger ? DONE : '今天下雨了', 'gene');
      await to('one'); companion.herNeeds.startNow('one', 'lonely'); const told = await say('b', '你在吗', 'one');
      if (danger) assert.doesNotMatch(told, /小情绪|有点闷/u); else assert.match(told, /小情绪|有点闷/u);
    } finally { await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
  }
});

// ---------------------------------------------------------------- 画出来的她

test('小窗里：脸和平常一帧不差，她自己的小动作等着（哈欠、伸懒腰、偷看你）', async () => {
  const run = (hush: boolean) => worriedRun('Gene', 30, { steps: [], seconds: 3, view: v => hush ? { ...v, worryHush: 'holds' } as MoodView : v }), [still, plain] = [await run(true), await run(false)];
  assert.equal(still.waits, true); assert.equal(plain.waits, false);
  for (const [i, shot] of still.shots.entries()) { const as = plain.shots[i]!; assert.deepEqual([shot.w, shot.sad, shot.smile, shot.brows, shot.mouth], [as.w, as.sad, as.smile, as.brows, as.mouth], `${shot.t.toFixed(2)} s`); }
  assert.equal(Math.max(...still.shots.map(s => s.w)), 0);
});
test('她不在这时哭给你看', () => {
  const at = 1_000_000, most = (worryHush?: string) => { const crying = new WindowCrying(), view = { characterId: 'c', token: 't', expressions: true, ...(worryHush ? { worryHush } : {}), parameters: { longing: { cryDurationMs: 8_000 }, interaction: { reunionMs: 12_000 } },
    snapshot: { intensity: { expression: 50 }, reunion: { id: 'back', at, longing: 90, crying: true }, cryingCandidate: true, lastInteractionAt: at, event: null } } as unknown as MoodView;
  return Math.max(...Array.from({ length: 60 }, (_, i) => crying.frame(i ? 1 / 30 : 0, { view, visible: true, adjusting: false, faceBlocked: false, supported: true, nowMs: at + i * 1000 / 30 }).amount)); };
  assert.ok(most() > 0.3); assert.equal(most('holds'), 0); assert.equal(most('serious'), 0);
});
