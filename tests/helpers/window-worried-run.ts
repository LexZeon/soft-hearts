// I-313 on a real bundled model through the small window's own frame loop: you say it, then that it is done, a hand is on her, she speaks, it is over.
// Where her head and her hands are on the screen, what her face shows, how far a frame departs from the one before.
import { PerspectiveCamera, Vector3 } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import type { MoodView, WorryStage } from '../../shared/mood';
import { loadLivelinessForEngine } from '../../src/stage';
import { headFacing } from '../../src/unbound/her/head-facing';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { herView, type Her } from './mood-body-view';
import { poutRig, type PoutModel } from './pout-talk-run';
import { card } from './window-face-fixture';
import { seeded } from './window-caught-run';

export interface WorriedStep { /** From here on (s; you say it at 0). */ at: number; stage: WorryStage | null; view?: Record<string, unknown>; input?: Record<string, unknown>; env?: Record<string, unknown>; /** She is thinking what to answer. */ thinking?: boolean; /** The window was put away until now: how long it has been so (s). */ away?: number }
export interface WorriedShot { t: number; /** The worry's own weight. */ w: number; head: readonly [number, number]; hands: readonly (readonly [number, number])[]; /** Metres toward you. */ headForward: number; handForward: readonly number[]; /** Degrees between a forearm and the line to your eyes when she stands close (full screen): small, and all you see of the arm is a hand in the mouth of a sleeve. */ armAside: readonly number[];
  sad: number; brows: number; mouth: number; smile: number; lids: number; squint: number; /** Her lids drawn back by a shape of their own; by the surprised face. */ spread: number; surprise: number; /** Degrees off you: her face, her eyes. */ face: number; eyes: number }
export interface WorriedRun { shots: WorriedShot[]; /** The largest change of a part's move in a thirtieth of a second (px). */ jerk: { head: number; hands: number }; headPx: number; /** Her own small things wait, at the end of it (a yawn, a stretch, a stolen look). */ waits: boolean }

export async function worriedRun(model: PoutModel, fps: number, plan: { steps: readonly WorriedStep[]; seconds: number; lead?: number; her?: Her; view?(v: MoodView): MoodView; on?: boolean; /** Her small things of her own too (procedural life). */ life?: boolean }): Promise<WorriedRun> {
  const rig = await poutRig(model, false), { body, face } = rig, figure = body.figure, W = 400, H = 560, lead = plan.lead ?? 3;
  try {
    face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
    const plain = herView(plan.her), base: MoodView = plan.view?.(plain) ?? plain, tall = figure.heightUnits, camera = new PerspectiveCamera(32, W / H, 0.1, 3000);
    camera.position.set(0, tall * 0.5, tall * 0.56 / Math.tan(16 * Math.PI / 180)); camera.lookAt(0, tall * 0.5, 0); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
    const lively = new WindowLiveliness(() => {}, seeded(41)); if (plan.life) lively.life.load(await loadLivelinessForEngine());
    const shots: WorriedShot[] = [], v = new Vector3(), skeleton = figure.mesh.skeleton;
    const wrists = ['左手首', '右手首'].map(name => skeleton.bones.find(b => b.name === name) ?? null);
    const elbows = ['左ひじ', '右ひじ'].map(name => skeleton.bones.find(b => b.name === name) ?? null), you = new Vector3(0, tall * 0.8, tall * 1.1);
    const px = (p: Vector3): [number, number] => { p.project(camera); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H]; };
    let began = 0, stage: WorryStage | null = null, n = 0;
    for (let k = 0; k <= fps * (lead + plan.seconds); k++) {
      const t = k / fps - lead, now = plan.steps.filter(s => t >= s.at - 1e-9).at(-1);
      if ((now?.stage ?? null) !== stage) { stage = now?.stage ?? null; began = t - (now?.away ?? 0); n++; if (now?.away) face.arrive(); }
      const view = { ...base, ...(now?.view ?? {}), ...(stage && plan.on !== false ? { worry: { id: `worry-${n}-${stage}`, stage, ageMs: Math.max(0, (t - began) * 1000), strength: 1, ...(now?.view?.worry as object | undefined) } } : {}) } as MoodView;
      face.setMood(view); if (now?.thinking !== undefined) face.setThinking(now.thinking ? 'said-1' : null);
      const f = lively.frame(k ? 1 / fps : 0, body, face, { view, rig: plan.life ? (face as unknown as { rig: never }).rig : null, env: { shown: true, adjusting: false, voiced: false, speaking: false, ...now?.env }, pointer: { x: 0.9, y: -0.9 }, eyes: { x: 0, y: 0.6 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false,
        adjusting: false, thinking: false, camera, lift: 0, width: W, height: H, scene: null, ownLife: null, ...now?.input } as never);
      figure.mesh.updateMatrixWorld(true);
      const facing = headFacing(figure.head) ?? 0, eye = (figure.eyeInHead()[0]?.yaw ?? 0) * Math.PI / 180, e = figure.face!.eyes, head = figure.head!.localToWorld(new Vector3(0, e.y, e.z).divideScalar(MMD_UNIT_M));
      const hands = wrists.map(b => b ? b.getWorldPosition(new Vector3()) : new Vector3());
      shots.push({ t, w: face.held.worried.weight, headForward: head.z * MMD_UNIT_M, handForward: hands.map(h => h.z * MMD_UNIT_M), armAside: hands.map((h, i) => { const from = elbows[i]?.getWorldPosition(new Vector3()); return from ? h.clone().sub(from).angleTo(you.clone().sub(h)) * 180 / Math.PI : 90; }), head: px(v.copy(head)), hands: hands.map(h => px(v.copy(h))), sad: f.expr.sad ?? 0, brows: f.expr.browUp ?? 0, mouth: Math.max(f.expr.o ?? 0, f.expr.a ?? 0),
        smile: Math.max(f.expr.mouthSmile ?? 0, f.expr.smileEyes ?? 0), lids: Math.max(f.lids, f.softLids), squint: f.expr.smileEyes ?? 0, spread: f.exprNamed.eyesSpread ?? 0, surprise: f.expr.surprise ?? 0, face: facing * 180 / Math.PI, eyes: (facing + eye) * 180 / Math.PI });
    }
    const step = Math.round(fps / 30), jerkOf = (at: (s: WorriedShot) => readonly [number, number]) => { let most = 0; for (let k = lead * fps; k < shots.length; k++) { const [a, b, c] = [at(shots[k]!), at(shots[k - step]!), at(shots[k - 2 * step]!)]; most = Math.max(most, Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1])); } return most; };
    const top = figure.head!.localToWorld(new Vector3(0, 0.1 / MMD_UNIT_M, 0)), low = figure.head!.localToWorld(new Vector3(0, -0.1 / MMD_UNIT_M, 0));
    return { shots, jerk: { head: jerkOf(s => s.head), hands: Math.max(jerkOf(s => s.hands[0]!), jerkOf(s => s.hands[1]!)) }, headPx: Math.abs(px(top)[1] - px(low)[1]), waits: lively.smallThingsHeld };
  } finally { rig.close(); }
}
