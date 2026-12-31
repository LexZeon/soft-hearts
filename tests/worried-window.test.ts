// I-313 小窗自己的帧循环，三个自带模型，60 和 30 帧：你一说，半秒内脸和身子就变；两只手到胸口（急了伸不伸向你看她是谁）；中途再变、你摸她、她说话、没事了，
// 都从现在的姿势接着走，没有一步跳。记录：docs/claude/2026-12-26-i313-not-calm.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { worriedRun, type WorriedStep } from './helpers/window-worried-run';
import { cardOf } from '../scripts/dev/i263-hurt/scenes';
import { herView } from './helpers/mood-body-view';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { syntheticRig } from './helpers/window-face-fixture';
import { worriedAim, worriedLook } from '../src/unbound/window-mode/worried-eyes';
import type { MoodView } from '../shared/mood';
import { effectiveCharacterMood } from '../shared/cards/character-cards';
import { preinstalledGeneDraft } from '../electron/cards/gene-preinstalled-card';

const EVENING: readonly WorriedStep[] = [{ at: 0, stage: 'worried' }, { at: 4, stage: 'urgent' }, { at: 7, stage: 'urgent', input: { pat: true } }, { at: 8.5, stage: 'urgent' }, { at: 9.2, stage: 'eased' }, { at: 9.8, stage: 'urgent' }, { at: 12, stage: 'eased' },
  { at: 16, stage: 'eased', env: { speaking: true } }, { at: 18, stage: null }];
for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}: 半秒内看得出来，两只手都到胸口，一路没有跳`, async () => {
  const runs = [];
  for (const fps of [60, 30]) {
    const on = await worriedRun(model, fps, { steps: EVENING, seconds: 24 }), off = await worriedRun(model, fps, { steps: EVENING, seconds: 24, on: false }), tag = `${model} ${fps}`;
    const at = (t: number) => { const i = on.shots.findIndex(s => s.t >= t - 1e-6); return { on: on.shots[i]!, off: off.shots[i]! }; };
    const soon = at(0.5); assert.ok(soon.on.sad > 0.5 && soon.on.brows > 0.4, `${tag}: 半秒时的眉眼 ${soon.on.sad.toFixed(2)} ${soon.on.brows.toFixed(2)}`); assert.ok(soon.on.headForward - soon.off.headForward > 0.012, `${tag}: 半秒时身子已经过来`);
    const w = at(3.5), u = at(6.5), up = (s: typeof u) => s.on.hands.filter((h, i) => s.off.hands[i]![1] - h[1] > 25).length; // px on a figure of about 500
    assert.ok(w.on.headForward - w.off.headForward > 0.05 && u.on.headForward - w.on.headForward > 0.02, `${tag}: 急了靠得更近`); assert.deepEqual([up(w), up(u)], [2, 2], `${tag}: 两只手都在胸口 ${JSON.stringify([w, u].map(s => s.on.hands.map((h, i) => Math.round(s.off.hands[i]![1] - h[1]))))}`);
    for (const s of on.shots.filter(s => s.t > 1.5 && s.t < 15)) { assert.ok(Math.abs(s.eyes) < 15, `${tag}: 眼睛在你身上 ${s.t.toFixed(1)} s ${s.eyes.toFixed(1)}°`); if (s.t < 9) assert.ok(s.smile < 0.1, `${tag}: 不笑`); }
    const end = at(23.9); assert.equal(end.on.w, 0); assert.ok(end.on.sad < 0.02 && Math.abs(end.on.headForward - end.off.headForward) < 0.05, `${tag}: 回到平常`);
    assert.ok(on.jerk.head < Math.max(0.35, 1.3 * off.jerk.head), `${tag}: 头 ${on.jerk.head.toFixed(2)} px，没有它时 ${off.jerk.head.toFixed(2)}`); assert.ok(on.jerk.hands < 0.75, `${tag}: 手 ${on.jerk.hands.toFixed(2)} px，没有它时 ${off.jerk.hands.toFixed(2)}`);
    runs.push(on);
  }
  for (const t of [1, 5, 9.5, 13, 19]) { const [a, b] = runs.map(r => r.shots.find(s => s.t >= t - 1e-6)!); assert.ok(Math.hypot(a!.head[0] - b!.head[0], a!.head[1] - b!.head[1]) < 1.5, `60 和 30 帧在 ${t} 秒是同一个样子`); }
});

test('活泼、伸得出手的：急了那只手离开胸口伸向你，也不跳；回来也不跳', async () => {
  const gene = effectiveCharacterMood(preinstalledGeneDraft() as never), steps = [{ at: 0, stage: 'worried' }, { at: 3, stage: 'urgent' }, { at: 7, stage: 'eased' }] as const, run = (own: boolean) => worriedRun('Gene', 30, { steps, seconds: 10, view: v => own ? { ...v, parameters: gene } as MoodView : v });
  const [lively, usual] = [await run(true), await run(false)], most = (r: typeof lively, t: number) => Math.max(...r.shots.find(s => s.t >= t - 1e-6)!.handForward);
  assert.ok(most(lively, 6) - most(usual, 6) > 0.05, `伸向你 ${(most(lively, 6) - most(usual, 6)).toFixed(3)} m`); assert.ok(lively.jerk.hands < 0.75, lively.jerk.hands.toFixed(2));
});

/** The three as their own cards have them: worried, then worse, then over. */
const nightOf = (model: 'Gene' | 'Mumi' | 'One') => worriedRun(model, 30, { steps: [{ at: 0, stage: 'worried' }, { at: 5, stage: 'urgent' }, { at: 12, stage: 'eased' }], seconds: 24.2, view: v => ({ ...v, parameters: cardOf(model.toLowerCase() as 'gene' | 'mumi' | 'one') }) });
test('说已经做了：三位都靠得更近、眉眼和嘴更开；手各有各的动作；说没事了，手先留着，再一只一只放下', async () => {
  const how: string[] = [], far1: number[] = [];
  for (const model of ['Gene', 'Mumi', 'One'] as const) {
    const run = await nightOf(model), at = (t: number) => run.shots.find(s => s.t >= t - 1e-6)!, worried = at(4.5), high = (s: typeof worried) => s.hands.map(h => h[1]), out = (s: typeof worried) => s.handForward.map((z, i) => z - s.headForward - (worried.handForward[i]! - worried.headForward));
    for (const t of [6.2, 9, 11]) assert.ok(at(t).headForward - worried.headForward > 0.08, `${model} ${t}: 靠近 ${(at(t).headForward - worried.headForward).toFixed(3)} m`);
    const most = (what: (s: typeof worried) => number, from: number, to: number) => Math.max(...run.shots.filter(s => s.t >= from && s.t <= to).map(what));
    assert.ok(most(s => s.brows, 5, 6) > worried.brows + 0.3 && at(9).brows > worried.brows + 0.1); assert.ok(most(s => s.mouth, 5, 6) > worried.mouth + 0.25);
    const reach = Math.max(...out(at(9))), soon = Math.max(...out(at(6.6))); const far = out(at(9)).indexOf(reach); if (model === 'Gene') assert.ok(at(9).armAside[far]! > 20, `伸给你的那只，从你眼前看不是一只缩在袖口里的手：${at(9).armAside[far]!.toFixed(0)}°`);
    if (model !== 'Gene') assert.ok(at(9).sad < 0.75 && at(9).brows > 0.5, `${model}: 最急时愁眉不压在眼皮上（近处看是在指责人） ${at(9).sad.toFixed(2)} ${at(9).brows.toFixed(2)}`);
    if (model === 'One') assert.ok(most(s => -s.spread, 17, 20) < -0.2, '没事了，眼睛还睁着，不半垂着打量人');
    how.push(reach < 0.05 ? 'holds on' : soon > 0.12 ? 'at once' : 'after a moment'); far1.push(reach); if (model === 'Mumi') assert.ok(at(9).hands.every(h => h[1] - at(9).head[1] > run.headPx * 1.5), `${model}: 手不攥到脖子上（近处看像掐着自己） ${at(9).hands.map(h => ((h[1] - at(9).head[1]) / run.headPx).toFixed(2))}`);
    const kept = high(at(14.5)), one = high(at(18.5)), down = high(at(23.5)); // screen y: larger is lower
    assert.ok(kept.every((y, i) => Math.abs(y - high(worried)[i]!) < 25), `${model}: 先都留着`); assert.equal(one.filter((y, i) => y - kept[i]! > 40).length, 1, `${model}: 先放一只`); assert.ok(down.every((y, i) => y - kept[i]! > 40), `${model}: 都放下了`);
    assert.ok(run.jerk.hands < 0.75 && run.jerk.head < 0.35, `${model} ${run.jerk.hands.toFixed(2)} ${run.jerk.head.toFixed(2)}`);
  }
  assert.deepEqual(how, ['at once', 'after a moment', 'after a moment']); assert.ok(far1[1]! < far1[2]! - 0.03, `害羞的只敢伸到一半 ${far1.map(x => x.toFixed(2))}`);
});
test('松一口气：肩膀从提着落回来，不落到平常以下（落下去的那件斗篷会从袖子上滑开）；不挑眉', () => {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(view('eased')); const up: number[] = [], brows: number[] = [];
  for (let i = 0; i < 270; i++) { const f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false }); up.push(f.shoulders?.up ?? 0); brows.push(f.expr.browUp ?? 0); }
  assert.ok(Math.max(...up) > 0.006, '先提起来'); assert.ok(Math.min(...up) > -0.007, `${Math.min(...up)}`); assert.ok(Math.max(...brows.slice(60)) < 0.15);
});

const frames = (view: MoodView, n = 90, env = {}) => { const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(view); let f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false, ...env }); for (let i = 0; i < n; i++) f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false, ...env }); return f; };
const view = (stage: string, more = {}, her = {}) => ({ ...herView(her), worry: { id: `w-${stage}`, stage, ageMs: 0, strength: 1, ...more } }) as MoodView;
test('没有这件事时一帧都不碰；自动表现关着、睡着时也没有；对旁边的人：关心，不伸手', () => {
  const plain = frames(herView()); assert.deepEqual(frames({ ...view('urgent'), expressions: false }), frames({ ...herView(), expressions: false }));
  assert.equal(plain.shoulders, undefined); assert.ok(!plain.hands?.left && !plain.hands?.right);
  const mine = frames(view('urgent')), theirs = frames(view('urgent', { visitor: true }));
  assert.ok(mine.hands?.left && mine.hands?.right); assert.ok(!theirs.hands?.left && !theirs.hands?.right); assert.ok(theirs.torso.pitch < 0.7 * mine.torso.pitch && (theirs.expr.sad ?? 0) > 0.4);
  const asleep = view('urgent', {}, { A: 0.9 }); assert.equal(frames({ ...asleep, fatigue: { ...asleep.fatigue!, sleeping: true, phase: 'asleep' } } as MoodView).hands?.right ?? null, null);
});
test('委屈、心情自己的样子这时都让开：不别过脸，不脸红；正在调机位时只留脸', () => {
  const sulky = frames({ ...view('urgent'), snapshot: { ...herView().snapshot, hurt: { kind: 'cross', depth: 90, minutes: 3, coaxed: 0, cause: 'c', felt: herView().snapshot.values } } } as unknown as MoodView); assert.ok(Math.abs(sulky.head.yaw + sulky.torso.yaw) < 0.12);
  assert.ok(frames(view('urgent', {}, { values: { O: 90, C: 80 } })).blush < 0.1); const placed = frames(view('urgent'), 90, { adjusting: true }); assert.ok(placed.torso.pitch < 0.03 && !placed.hands?.right);
});
test('眼睛：知道你在哪就看你，害羞也不躲开；不知道时照旧', () => {
  assert.equal(worriedAim(null, 0.3, 1), null); const look = { aim: { x: 0.8, y: 0.4 }, user: { x: -0.2, y: 0.1 } }; assert.equal(worriedAim(look, 0.3, 0), look.aim);
  const aim = worriedAim(look, 0.3, 1)!; assert.ok(Math.abs(aim.x * 0.3 + 0.2) < 1e-9 && Math.abs(aim.y * 0.3 - 0.1) < 1e-9);
  const near = (a: { yaw: number; pitch: number } | null, yaw: number, pitch: number) => assert.ok(a && Math.hypot(a.yaw - yaw, a.pitch - pitch) < 1e-9); const gaze = { allowed: true, eyeYaw: 0.01, eyePitch: 0 } as never, you = { yaw: 0.1, pitch: -0.05 }; near(worriedLook({ yaw: 0.6, pitch: 0.3 }, you, gaze, 1), 0.11, -0.05); assert.equal(worriedLook(null, null, gaze, 1), null);
});
test('VRoid 的脸：睁眼用它自己的睁眼形状，不借「惊讶」（那会缩瞳孔，看着冷）', async () => {
  const one = await worriedRun('One', 30, { steps: [{ at: 0, stage: 'urgent' }], seconds: 3 }), last = one.shots.at(-1)!; assert.ok(last.spread > 0.6 && last.surprise < 0.05, `${last.spread.toFixed(2)} ${last.surprise.toFixed(2)}`);
});
test('她自己的小动作（哈欠、伸懒腰、眯眼笑）这时不叠在脸上：急着、刚松一口气都睁着眼看你', async () => {
  const activity = { gazeX: 0, gazeY: 0, pointerFollow: 1, saccade: 1, lookAtUser: 1, headX: 0, headY: 0, headZ: 0, sway: 1, bodyZ: 0, blinkInterval: 1, lidSoft: 0.7, smileEyes: 0.8, mouthSmile: 0, lookUp: 0 };
  const run = (on: boolean) => worriedRun('Gene', 30, { life: true, on, seconds: 9, steps: [{ at: 0, stage: 'urgent', input: { reactions: { activity: () => activity } } }, { at: 5, stage: 'eased', input: { reactions: { activity: () => activity } } }] });
  const [worried, plain] = [await run(true), await run(false)], at = (r: typeof worried, t: number) => r.shots.find(s => s.t >= t - 1e-6)!;
  for (const t of [3, 7, 8.5]) assert.ok(at(worried, t).lids < 0.1 && at(worried, t).squint < 0.1, `${t} s: ${at(worried, t).lids.toFixed(2)} ${at(worried, t).squint.toFixed(2)}`);
  assert.ok(at(plain, 3).lids > 0.3 && at(plain, 3).squint > 0.3, `没有这件事时照旧 ${at(plain, 3).lids.toFixed(2)} ${at(plain, 3).squint.toFixed(2)}`);
});
