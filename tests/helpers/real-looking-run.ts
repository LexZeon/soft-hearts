// "看"是真的看 on a real bundled model through the small window's own frame loop (docs/claude/2026-12-23-real-looking.md): where her eyes and
// head point, as the figure shows them, against where the thing really is on the screen; how it starts and stops; the largest step.
import { PerspectiveCamera, Vector3 } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import type { MoodView } from '../../shared/mood';
import { RealLook, lookTemper, type LookCharacter, type LookKind, type SightsReading } from '../../shared/behaviors/real-looking';
import { RealLooking, lookMood } from '../../src/unbound/her/real-looking';
import { headFacing } from '../../src/unbound/her/head-facing';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { loadLivelinessForEngine } from '../../src/stage';
import { herView, type Her } from './mood-body-view';
import { poutRig, type PoutModel } from './pout-talk-run';
import { card } from './window-face-fixture';

export const LOOK_W = 400, LOOK_H = 560;
export const seeded = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
export interface LookShot {
  t: number; kind: LookKind | null; /** Her look as shown, rad (+ = your right / up): eyes in her head, her head, and the way her face points in the world. */
  eyes: { yaw: number; pitch: number }; head: { yaw: number; pitch: number }; face: number; body: number;
  /** From her eyes to the cursor, in the window's units; the way her look is seen going and the way it is there (rad on the screen). */
  seen: number; there: number; spot: { x: number; y: number };
}
export interface LookPlan {
  on?: boolean; seconds?: number; her?: Her; character?: Partial<LookCharacter>; seed?: number;
  /** The host's answer (window units; not cut off), every 100 ms; the old cursor is it cut off at the window's edge, as before. */
  sights?(t: number, eyes: { x: number; y: number }): SightsReading; input?(t: number): object; peekAt?: number;
  /** Where pose sensing says you are (made up; a UserGazeReading), every 100 ms; absent: pose sensing is off. */ user?(t: number): unknown;
}

export async function lookRun(model: PoutModel, fps: number, plan: LookPlan = {}) {
  const rig = await poutRig(model, false), { body, face } = rig, figure = body.figure, W = LOOK_W, H = LOOK_H, on = plan.on !== false;
  try {
    face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
    const view = herView(plan.her), camera = new PerspectiveCamera(32, W / H, 0.1, 3000), tall = figure.heightUnits;
    camera.position.set(0, tall * 0.5, tall * 0.56 / Math.tan(16 * Math.PI / 180)); camera.lookAt(0, tall * 0.5, 0); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
    const lively = new WindowLiveliness(() => {}, seeded(41)), real = new RealLooking(seeded(plan.seed ?? 7), on), events: string[] = [], lib = await loadLivelinessForEngine(), at = figure.face!.eyes;
    (lively as unknown as { real: RealLooking }).real = real; real.onEvent = e => { events.push(e); };
    lively.life.load(lib); lively.sleep.load(lib);
    lively.style = { ...lively.style, values: { ...lively.style.values, ...plan.character } };
    const eyesAt = () => { const v = figure.head!.localToWorld(new Vector3(at.x, at.y, at.z).divideScalar(MMD_UNIT_M)).project(camera); return { x: v.x, y: v.y }; };
    const shots: LookShot[] = [], bones: number[][] = [], START = 2; let next = 0, reading: SightsReading = { pointer: { x: 0.1, y: 0.15 }, sights: [] };
    for (let k = 0; k <= fps * (START + (plan.seconds ?? 8)); k++) {
      const t = k / fps - START, eyes = k ? eyesAt() : { x: 0, y: 0.7 };
      if (t >= next - START) { next += 0.1; reading = plan.sights?.(t, eyes) ?? reading; real.set(reading); if (plan.user) lively.gaze.set(plan.user(t)); }
      if (plan.peekAt !== undefined && Math.abs(t - plan.peekAt) < 0.5 / fps) real.chooser.peekSoon();
      const p = reading.pointer ?? { x: 0, y: 0 }, cut = (v: number) => Math.max(-1, Math.min(1, v));
      face.setMood(view);
      lively.frame(k ? 1 / fps : 0, body, face, { view, rig: null, env: { shown: true, adjusting: false, voiced: false, speaking: false }, pointer: { x: cut(p.x), y: cut(p.y) }, eyes, follow: true, pat: false, breath: 0.5,
        pulled: false, handHeld: false, adjusting: false, thinking: false, camera, lift: 0, width: W, height: H, scene: null, ...plan.input?.(t) } as never);
      figure.mesh.updateMatrixWorld(true);
      const shown = figure.gazeShown!, torso = real.last?.torsoShown ?? 0, yaw = shown.eyes.yaw + shown.head.yaw + torso, pitch = shown.eyes.pitch + shown.head.pitch;
      shots.push({ t, kind: real.out.kind, eyes: { ...shown.eyes }, head: { ...shown.head }, face: headFacing(figure.head) ?? 0, body: torso, seen: Math.atan2(pitch, yaw), there: Math.atan2((p.y - eyes.y) * H, (p.x - eyes.x) * W), spot: p });
      bones.push([...figure.head!.matrixWorld.elements]);
    }
    const from = shots.findIndex(s => s.t >= 0), after = shots.slice(from);
    // The unexpected step: how much her head's turn changes its speed from one frame to the next (degrees, per frame at 60).
    let jerk = 0, step = 0;
    for (let k = from + 2; k < bones.length; k++) { const a = turn(bones[k - 2]!, bones[k - 1]!), b = turn(bones[k - 1]!, bones[k]!); step = Math.max(step, b); jerk = Math.max(jerk, Math.abs(b - a)); }
    return { shots: after, bones: bones.slice(from), events, jerk, step, temper: lookTemper(plan.character, null) };
  } finally { rig.close(); }
}
/** Degrees between two head matrices' forward columns. */
function turn(a: number[], b: number[]): number {
  const n = (m: number[], c: number) => { const v = [m[c]!, m[c + 1]!, m[c + 2]!], l = Math.hypot(...v); return v.map(x => x / l); };
  return Math.max(...[4, 8].map(c => { const u = n(a, c), v = n(b, c); return Math.atan2(Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!), u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!); })) * 180 / Math.PI;
}
/** Without a model, an hour of hers: how often and how long she looks at what you are busy with, and how often she steals a look at you (tests/mood-links.test.ts). */
export function anHour(view: MoodView): { glances: number; seconds: number; stolen: number } {
  const look = new RealLook(seeded(11)), temper = lookTemper(null, lookMood(view)), seen = [{ id: 'window:1', kind: 'window' as const, at: { x: 2, y: 0.4 } }]; let was: LookKind | null = null, glances = 0, seconds = 0, stolen = 0;
  for (let k = 0; k < 36_000; k++) { const { kind } = look.frame({ dt: 0.1, may: 'all', seen, pointer: null, youKnown: false, onHer: false, temper }); if (kind === 'window') seconds += 0.1; if (kind !== was) { if (kind === 'window') glances++; if (kind === 'peek') stolen++; } was = kind; }
  return { glances, seconds: Math.round(seconds), stolen };
}
/** The angle between two directions on the screen, degrees. */
export const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI;
