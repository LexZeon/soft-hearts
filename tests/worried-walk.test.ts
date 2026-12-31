// I-313：全屏里，你说了危险的话，她走到你跟前；急时更快、更近。她自己的小动作、偷看这时不开始。真的调度（shared/unbound/life/host.ts），假的页面。
import test from 'node:test';
import assert from 'node:assert/strict';
import { LifeHost, type LifeLink, type LifePorts } from '../electron/unbound/life';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import type { LifeCommand } from '../shared/unbound/life/types';
import type { LifeSpot } from '../shared/unbound/life/action';
import { WORRIED_WALK as K } from '../shared/unbound/life/worried-walk';
import type { WorryStage, WorryView } from '../shared/mood';
import { bodyOf } from './helpers/body-hold';

const DEPTH = (size: number) => 4.275 / size - 0.55;
function out(size = 0.5) {
  const s = { now: 1_000_000, here: { across: 0.7, size } as LifeSpot, view: { expressions: true } as { expressions: boolean; worry?: WorryView }, sent: [] as LifeCommand[], asleep: false, game: false, typing: false, n: 0 };
  const ports: LifePorts = { clock: () => s.now, random: () => 0.5, readings: () => ({ idleSeconds: 120, state: 'pause', pose: null, activity: null, talkedAt: null, sound: null }), asleep: () => s.asleep, inCall: () => false, waiting: () => false,
    typing: () => s.typing, readingAloud: () => false, mood: () => ({ ...NEUTRAL_MOOD }), gazeMood: () => s.view as never, lastInteractionAt: () => null, answered: () => true, every: () => () => {}, body: bodyOf({ sleep: () => s.asleep, game: () => s.game }) };
  const link: LifeLink = { shown: () => true, fullscreen: () => false, out: () => true, send: c => { s.sent.push(c); }, here: () => s.here, toWorld: p => ({ xM: (p.across - 0.5) * 3, depthM: DEPTH(p.size) }), nearSize: () => 0.7, nearestSize: () => 1.6,
    arrived: at => { s.here = { across: at.xM / 3 + 0.5, size: 4.275 / (at.depthM + 0.55) }; }, peekActive: () => false, interruptPeek: () => {}, changed: () => {} };
  const host = new LifeHost(ports, link); (ports.body as ReturnType<typeof bodyOf>).probe('pull', () => host.pulledNow);
  const starts = () => s.sent.filter((c): c is Extract<LifeCommand, { type: 'start' }> => c.type === 'start'), walks = () => starts().filter(c => c.plan.walk);
  const hear = (stage: WorryStage, more: Partial<WorryView> = {}) => { s.view = { expressions: true, worry: { id: `worry-${more.id ?? ++s.n}-${stage}`, stage, ageMs: 0, strength: 1, ...more, ...(more.id ? { id: `worry-${more.id}-${stage}` } : {}) } }; host.worried(); };
  const run = (seconds: number) => { for (let i = 0; i < seconds; i++) { s.now += 1000; host.tick(); } };
  const finish = () => { const last = starts().at(-1)!; host.report({ id: last.id, phase: 'done', ...(last.plan.walk ? { at: { xM: last.plan.walk.xM, depthM: last.plan.walk.depthM } } : {}) }); };
  return { s, host, walks, starts, hear, run, finish };
}

test('担心：同一刻就走到你喜欢她站的地方；急：更快、再近一步；都不往后，也不越过最近的界', () => {
  const calm = out(); calm.hear('worried'); assert.equal(calm.walks().length, 1, '不等下一秒');
  const soft = calm.walks()[0]!.plan.walk!; assert.ok(Math.abs(soft.depthM - DEPTH(0.7)) < 0.01);
  const h = out(); h.hear('urgent'); const quick = h.walks()[0]!.plan.walk!;
  assert.ok(quick.speedMps > soft.speedMps + 0.1 && quick.speedMps <= 0.8); assert.ok(quick.depthM < soft.depthM - 0.3);
  calm.finish(); calm.hear('urgent', {}); assert.equal(calm.walks().length, 2, '本来在跟前，急了再近一步'); assert.ok(calm.walks()[1]!.plan.walk!.depthM < soft.depthM);
  const close = out(1.58); close.hear('urgent'); assert.equal(close.walks().length, 0, '已经够近');
  const near = out(0.9); near.hear('worried'); assert.equal(near.walks().length, 0, '比默认近，担心时不退回去');
  near.hear('urgent'); assert.equal(near.walks().length, 1, '比默认近，急了从现在的地方再近一步'); assert.ok(near.walks()[0]!.plan.walk!.depthM < DEPTH(0.9) - 0.1);
});

test('正在自己走的先收住再过来；你在打字也过来；睡着、你在和她玩：等一等再过来；一直过不来就算了', () => {
  const h = out(); h.s.typing = true; h.hear('urgent'); assert.equal(h.walks().length, 1);
  const late = out(); late.s.asleep = true; late.hear('urgent'); assert.equal(late.walks().length, 0); late.run(3); late.s.asleep = false; late.run(1); assert.equal(late.walks().length, 1);
  const never = out(); never.s.asleep = true; never.hear('urgent'); never.run(K.askForMs / 1000 + 2); never.s.asleep = false; never.run(3); assert.equal(never.walks().length, 0);
  const own = out(); assert.ok(own.host.trial('place')); own.hear('urgent'); assert.equal(own.walks().length, 1); assert.equal(own.s.sent.at(-1)!.type, 'cancel'); own.finish(); own.run(1); assert.equal(own.walks().length, 2);
});

test('这时她自己的小动作、走开、偷看都不开始；走过来以后长时间不自己换地方；淡下去以后照常', () => {
  const h = out(); h.hear('urgent'); h.finish(); const n = h.starts().length; h.run(600); assert.equal(h.starts().length, n); assert.equal(h.host.claim(), false);
  h.s.view = { expressions: true }; h.run(1800); assert.ok(h.starts().length > n); assert.equal(h.walks().length, 1);
});

test('旁边的人说的、说给别人听的、早就开始的、由急变回担心的：不特地走过来', () => {
  for (const more of [{ visitor: true as const }, { beside: true as const }, { ageMs: K.freshMs + 1 }]) { const h = out(); h.hear('urgent', more); h.run(3); assert.equal(h.walks().length, 0); }
  const h = out(); h.hear('urgent', { id: '7' }); h.finish(); h.s.here = { across: 0.7, size: 0.4 }; h.hear('worried', { id: '7' }); h.run(3); assert.equal(h.walks().length, 1);
  for (const stage of ['eased', 'kept'] as const) { const q = out(); q.hear(stage); q.run(3); assert.equal(q.walks().length, 0); }
});
