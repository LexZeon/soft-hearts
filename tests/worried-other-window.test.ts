// I-313：她为你急着的时候换窗口（小窗和全屏）：新的那张脸、放了一阵又回来的那张脸，第一帧就是急着的，不先平静一下；手和身子从在的地方过来，没有一步跳。
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { HerOutFace } from '../src/unbound/her/out-face';
import { UnboundFigure } from '../src/unbound/figure';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import type { MoodView, WorryStage } from '../shared/mood';
import { herView } from './helpers/mood-body-view';
import { syntheticRig } from './helpers/window-face-fixture';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { worriedRun } from './helpers/window-worried-run';

const view = (stage: WorryStage | null, ageMs = 9_000) => ({ ...herView(), ...(stage ? { worry: { id: `worry-1-${stage}`, stage, ageMs, strength: 1 } } : {}) }) as MoodView;
const SHOWN = { shown: true, adjusting: false, voiced: false, speaking: false };
const look = (face: WindowFace, fps = 30) => { const f = face.frame(1 / fps, SHOWN); return { w: face.held.worried.weight, sad: f.expr.sad ?? 0, hand: Math.max(f.hands?.left?.weight ?? 0, f.hands?.right?.weight ?? 0) }; };
const settled = (stage: WorryStage) => { const face = made(); face.setMood(view(stage)); let last = look(face); for (let i = 0; i < 90; i++) last = look(face); return last; };
const made = () => { const face = new WindowFace(); face.attach(syntheticRig()); return face; };

for (const fps of [60, 30]) for (const stage of ['worried', 'urgent'] as const) test(`${fps} 帧，${stage}：新的窗口第一帧脸就是急着的；手还是一步步抬到胸口`, () => {
  const face = made(), end = settled(stage); face.setMood(view(stage)); const first = look(face, fps);
  assert.ok(Math.abs(first.w - end.w) < 0.05 && Math.abs(first.sad - end.sad) < 0.12, `${JSON.stringify(first)} ${JSON.stringify(end)}`); assert.ok(first.hand < 0.1);
  let hand = first.hand; for (let i = 0; i < 3 * fps; i++) { const next = look(face, fps).hand; assert.ok(Math.abs(next - hand) < 0.12, `手 ${hand} → ${next}`); hand = next; } assert.ok(hand > 0.9);
});
test('你看着她的时候才急起来的，照样一步步来；刚说的那一下，新窗口里也从头演', () => {
  const seen = made(); seen.setMood(view(null)); look(seen); seen.setMood(view('worried')); assert.ok(look(seen).w < 0.1, '别的原因晚了几秒才看得到，也不硬切');
  const fresh = made(); fresh.setMood(view('urgent', 500)); assert.ok(look(fresh).w < 0.15);
});
test('窗口收起来以后才急的、又没事了的：回来第一帧就是现在的样子', () => {
  const face = made(); face.setMood(view(null)); look(face); face.setMood(view('urgent')); face.arrive(); assert.ok(look(face).w > 0.9);
  face.setMood(view(null)); face.arrive(); const back = look(face); assert.deepEqual([back.w, back.sad], [0, 0]); assert.ok(back.hand < 0.1);
});

test('全屏：她的心情晚几帧才到，画出来的第一帧也是急着的；页面盖住又回来也是；台上一直看着她时照旧一步步来', async () => {
  const fixture = await loadPublicGeneForTargets(), mesh = fixture.mesh, measured = measureWindowModel(mesh, null, true), figure = new UnboundFigure(mesh, { xM: 0, depthM: 3 }), her = new HerOutFace(() => 0.5);
  her.attach({ body: figure, mesh, profile: measured.profile, painter: measured.painter, reviewed: true, standard: false, url: 'gene' });
  let n = 0; const frame = (shown = true) => { her.frame(1 / 30, figure, { ...SHOWN, shown, walking: false, nowMs: 1_000_000 + ++n * 33 }); return her.face.held.worried.weight; };
  try {
    frame(); frame(); her.setMood(view('worried')); assert.ok(frame() > 0.9, '进全屏');
    her.setMood(view(null)); for (let i = 0; i < 150; i++) frame(); assert.ok(frame() < 0.01); her.setMood(view('worried')); assert.ok(frame() < 0.1, '一直看着她');
    her.setMood(view(null)); for (let i = 0; i < 150; i++) frame(); frame(false); her.setMood(view('worried')); assert.ok(frame() > 0.9, '盖住又回来');
  } finally { her.attach(null); figure.dispose(); fixture.close(); }
});
for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}：回到小窗，脸已经是急着的，头和手过来的路上没有跳`, async () => {
  for (const fps of [60, 30]) {
    const told = await worriedRun(model, fps, { steps: [{ at: 0, stage: 'worried' }], seconds: 3 }), back = await worriedRun(model, fps, { steps: [{ at: 0, stage: 'worried', away: 9 }], seconds: 3 }), first = back.shots.find(s => s.t >= -1e-6)!;
    assert.ok(first.sad > 0.8, `${fps}: ${first.sad.toFixed(2)}`); assert.ok(back.jerk.hands < told.jerk.hands + 0.1 && back.jerk.head < 0.25, `${fps}: 手 ${back.jerk.hands.toFixed(2)}（刚说时 ${told.jerk.hands.toFixed(2)}），头 ${back.jerk.head.toFixed(2)}`);
  }
});
