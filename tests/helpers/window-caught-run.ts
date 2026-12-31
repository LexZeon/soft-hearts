// 偷看你，被你抓到了 on a real bundled model through the small window's own frame loop, measured as it is seen (docs/claude/2026-12-23-caught-looking.md):
// where her face and her eyes point, how far her head moves on the screen, and the largest change of its movement in one frame.
import { PerspectiveCamera, Vector3 } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { herView, type Her } from './mood-body-view';
import { tapReach } from '../../shared/behaviors/touch-response/tap-move';
import { herMoodNow, type MoodView } from '../../shared/mood';
import type { CaughtBeat, CaughtCharacter, CaughtInput, CaughtManner } from '../../shared/behaviors/caught-looking';
import { headFacing } from '../../src/unbound/her/head-facing';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { WindowCaughtLooking } from '../../src/unbound/window-mode/window-caught-looking';
import { poutRig, type PoutModel } from './pout-talk-run';
import { card } from './window-face-fixture';

export const CAUGHT_W = 400, CAUGHT_H = 560;
export interface CaughtShot { t: number; beat: CaughtBeat; /** rad, 0 = at you; + = her left. */ face: number; eyes: number; /** px. */ head: [number, number]; blush: number; weight: number; hands: number }
export interface CaughtRun { /** Her own small things waited in every frame of it. */ held: boolean; shots: CaughtShot[]; events: string[]; manner: CaughtManner; headPx: number; /** The largest change of her head's move from one frame to the next (px, per frame at 60). */ jerk: number; of(beat: CaughtBeat): CaughtShot[] }
export interface CaughtPlan {
  on?: boolean; seconds?: number; character?: Partial<CaughtCharacter>; her?: Her; /** Your cursor in heads from between her eyes at `t`; null: away in a corner. `beat`: what she is doing. */
  cursor?(t: number, beat: CaughtBeat, since: number): { x: number; y: number } | null; /** Your cursor stays on the screen where it first came, whatever her head does. */ pinned?: boolean; random?: () => number; view?: (v: any, t: number, beat: CaughtBeat) => any; input?: (t: number, beat: CaughtBeat) => object; /** After every frame. */ each?: (t: number, beat: CaughtBeat, face: Awaited<ReturnType<typeof poutRig>>['face']) => void;
}
export const seeded = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

export async function caughtRun(model: PoutModel, fps: number, plan: CaughtPlan = {}): Promise<CaughtRun> {
  const rig = await poutRig(model, false), { body, face } = rig, figure = body.figure, W = CAUGHT_W, H = CAUGHT_H;
  try {
    face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
    const base = herView(plan.her);
    (base as any).herLife = { activity: 'company', since: 0, until: 0, source: 'rule', lookUp: null, userFocus: 0.8 };
    const camera = new PerspectiveCamera(32, W / H, 0.1, 3000), tall = figure.heightUnits;
    camera.position.set(0, tall * 0.5, tall * 0.56 / Math.tan(16 * Math.PI / 180)); camera.lookAt(0, tall * 0.5, 0); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
    const lively = new WindowLiveliness(() => {}, seeded(41)), reach = tapReach(figure.face, figure.heightM), at = figure.face!.eyes, events: string[] = [];
    const caught = new WindowCaughtLooking(plan.random ?? seeded(7), () => plan.on !== false);
    (lively as any).caught = caught; caught.onEvent = e => events.push(e);
    lively.style = { ...lively.style, values: { ...lively.style.values, ...plan.character } };
    const px = (x: number, y: number, z: number): [number, number] => { const v = figure.head!.localToWorld(new Vector3(x, y, z).divideScalar(MMD_UNIT_M)).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
    const size = () => Math.hypot(...px(0, at.y + reach.headM / 2, 0).map((v, i) => v - px(0, at.y - reach.headM / 2, 0)[i]!) as [number, number]);
    const shots: CaughtShot[] = []; let was: CaughtBeat = 'idle', since = 0, headPx = 0, held = true, pin: { x: number; y: number } | null = null;
    for (let k = 0; k <= fps * (3 + (plan.seconds ?? 26)); k++) {
      const t = k / fps - 3, beat = caught.script.beat;
      if (beat !== was) { was = beat; since = t; }
      if (Math.abs(t) < 0.5 / fps) caught.script.soon();
      const spot = k ? plan.cursor?.(t, beat, t - since) ?? null : null, from = k ? px(at.x, at.y, at.z) : [0, 0], s = k ? size() : 1; headPx = s;
      const over = spot ? { x: (from[0]! + spot.x * s) / W * 2 - 1, y: 1 - (from[1]! - spot.y * s) / H * 2 } : { x: 1, y: -1 }, pointer = plan.pinned && spot ? pin ??= over : over;
      const eye = { x: from[0]! / W * 2 - 1, y: 1 - from[1]! / H * 2 }, view = plan.view?.(base, t, beat) ?? base;
      face.setMood(view);
      lively.frame(k ? 1 / fps : 0, body, face, { view, rig: null, env: { shown: true, adjusting: false, voiced: false, speaking: false }, pointer, eyes: eye, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false,
        adjusting: false, thinking: false, camera, lift: 0, width: W, height: H, scene: null, ...plan.input?.(t, beat) } as never);
      figure.mesh.updateMatrixWorld(true); plan.each?.(t, caught.script.beat, face);
      if (caught.script.beat !== 'idle' && !lively.smallThingsHeld) held = false;
      const facing = headFacing(figure.head) ?? 0, eyeYaw = (figure.eyeInHead()[0]?.yaw ?? 0) * Math.PI / 180, hands = figure.hands as any;
      shots.push({ t, beat: caught.script.beat, face: facing, eyes: facing + eyeYaw, head: px(0, at.y, at.z), blush: caught.blushFor(view), weight: caught.script.weight, hands: hands?.weight?.('left') ?? 0 });
    }
    let jerk = 0; const step = Math.round(fps / 30);
    for (let k = 3 * fps + 2 * step; k < shots.length; k += 1) { if (plan.on !== false && !['freeze', 'flee', 'pretend', 'second', 'met', 'ease'].includes(shots[k]!.beat)) continue; const a = shots[k]!.head, b = shots[k - step]!.head, c = shots[k - 2 * step]!.head; jerk = Math.max(jerk, Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1])); }
    return { held, shots: shots.filter(x => x.t >= 0), events, manner: caught.script.manner, headPx, jerk, of: beat => shots.filter(x => x.t >= 0 && x.beat === beat) };
  } finally { rig.close(); }
}

/** One look nobody notices, without a model: how long her eyes stay on you and how far her head is aside (tests/mood-links.test.ts). */
export function stolenLook(view: MoodView): { looks: number; next: number } {
  const her = new WindowCaughtLooking(() => 0.5, () => true), character = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
  const input: CaughtInput = { dt: 1 / 20, may: true, on: true, focus: 1, spot: null, touched: false, character, mood: herMoodNow(view) };
  let looks = 0, next = 0; her.script.soon();
  for (let k = 0, met = 0; k < 20 * 7200 && met < 2; k++) { const was = her.script.beat; her.script.frame(input); if (was === 'idle' && her.script.beat === 'own') met++; if (met === 1) { next += 1 / 20; if (her.script.beat === 'peek') looks += 1 / 20; } }
  return { looks: Math.round(looks), next: Math.round(next / 60) };
}
