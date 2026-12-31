// Her small window dragged, on a real bundled model and the window's real frame loop (scripts/dev/i292-standing/loop.ts), with and without her
// weight (docs/claude/2026-12-23-window-inertia.md). `physics`: Gene and Mumi with real Ammo, One with its own springs.
import { Scene, Vector3, type Bone } from 'three';
import type { Dispositions } from '../../shared/behaviors/motion-style/knobs';
import { normalizeModelPhysicsSettings } from '../../shared/stage/model-physics';
import { standLoop, type StandFrame, type StandScript } from '../../scripts/dev/i292-standing/loop';
import { WindowPhysics } from '../../src/unbound/window-mode/window-physics';
import { WindowRide } from '../../src/unbound/window-mode/window-inertia';
import { LocalModelPhysics, buildPhysicsRigPlan, probeModelPhysicsSupport } from '../../src/stage/model-physics';
import { windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { figureBone } from '../../src/unbound/model/figure-bones';
import { loadAmmoForTests } from './ammo-node';
import { listenBody, type ListenModel } from './window-listen-run';

/** A minimum-jerk move of the hand: from `at` s, over `over` s, by these CSS px (y down). */
export interface HandMove { at: number; over: number; dx: number; dy?: number }
export const HAND = {
  slow: [{ at: 0.5, over: 4, dx: 160 }], usual: [{ at: 0.5, over: 0.6, dx: 420 }], yank: [{ at: 0.5, over: 0.24, dx: 520 }], left: [{ at: 0.5, over: 0.24, dx: -520 }],
  shake: [0, 1, 2, 3, 4, 5].map(i => ({ at: 0.5 + i * 0.2, over: 0.2, dx: i % 2 ? -420 : 420 })), up: [{ at: 0.5, over: 0.3, dx: 0, dy: -420 }], down: [{ at: 0.5, over: 0.3, dx: 0, dy: 420 }],
} satisfies Record<string, HandMove[]>;
export const NEUTRAL: Dispositions = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 };
export const handAt = (moves: readonly HandMove[], t: number) => { let x = 0, y = 0; for (const m of moves) { const u = Math.min(1, Math.max(0, (t - m.at) / m.over)), s = u * u * u * (u * (6 * u - 15) + 10); x += m.dx * s; y += (m.dy ?? 0) * s; } return { x, y }; };

export interface InertiaFrame extends StandFrame { ride: ReturnType<WindowRide['readout']> | null; tips: number[]; slots: Record<string, number>; pull: number }
export interface InertiaRun { frames: InertiaFrame[]; fps: number }
export interface InertiaAsk { moves?: readonly HandMove[]; ride?: boolean; fps?: number; seconds?: number; script?: Partial<StandScript>; who?: Dispositions; physics?: boolean; held?: (t: number) => boolean;
  /** What the page reads of the window's place at `t` (a jittery one, a screen change); absent: the hand's own path. */
  place?: (t: number) => { x: number; y: number }; warm?: number }

/**
 * Her weight alone on Gene's body, for what a whole run cannot show: a window far from the desktop's corner, drawn at another size, at a scale
 * that changes, with frames missing. `at`: the window's place (px), its height (px) and scale at `t`; `gaps`: no frame between these times.
 */
export async function rideRun(ask: { at: (t: number) => { x: number; y: number; height?: number; ratio?: number; held?: boolean }; seconds: number; crying?: boolean; hurt?: 'cross' | 'sad' | null; gaps?: readonly (readonly [number, number])[] }) {
  const g = await listenBody('gene'), out: (ReturnType<WindowRide['readout']> & { t: number; slots: Partial<Record<string, number>> })[] = [];
  let t = 0; const ride = new WindowRide(() => ({ held: true, ...ask.at(t) }), { push() {}, carried() {} }, () => ask.crying === true);
  try {
    for (let i = 0, was = 0; i <= Math.round(60 * ask.seconds); i++) {
      t = i / 60; if (ask.gaps?.some(([a, b]) => t > a && t < b)) continue;
      const face = ride.frame(t - was, { body: g.figure, camera: g.camera, height: ask.at(t).height ?? 640, character: NEUTRAL, mood: null, hurt: ask.hurt ?? null, free: true, head: true, face: true, mouth: true });
      was = t; out.push({ t, ...structuredClone(ride.readout()), slots: face?.slots ?? {} });
    }
  } finally { ride.clear(); g.close(); }
  return out;
}

export async function inertiaRun(model: ListenModel, ask: InertiaAsk = {}): Promise<InertiaRun> {
  const { moves = [], fps = 60, seconds = 4, warm = 2, ride = true } = ask, g = await listenBody(model), scene = new Scene();
  g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
  const physics = new WindowPhysics({ loadAmmo: loadAmmoForTests, support: probeModelPhysicsSupport, make: (m, a, s) => new LocalModelPhysics(m, a, s), outputBones: m => { const p = buildPhysicsRigPlan(m); return { hair: p.hair.outputBoneIndices, chest: p.chest.outputBoneIndices }; } });
  let t = 0;
  const script = { seconds, ...ask.script } as StandScript, end = Math.max(0.5, ...moves.map(m => m.at + m.over));
  const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed }, script, { dispositions: ask.who ?? NEUTRAL });
  if (ask.physics) { physics.set(normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, chest: { enabled: true, strength: 1 } } as never)); await physics.attach(g.figure, g.standard?.springs ?? null); }
  if (ride) loop.lively.ride = new WindowRide(() => ({ ...(ask.place ?? (at => handAt(moves, at)))(t), held: ask.held ? ask.held(t) : t > 0.3 && t < end + 0.1 }), physics);
  // The tips of what physics moves, against her head: how her hair flies.
  const moved = physics.movingBones(), set = new Set<unknown>(moved), tips = moved.filter(b => !b.children.some(c => set.has(c)));
  // Her face as it is on the model: each slot's own morph.
  const rig = windowFaceRig(g.mesh, g.standard ? null : g.profile, g.reviewed && !g.standard, g.figure.head, g.standard), own = (g.standard?.mesh ?? g.mesh).morphTargetInfluences ?? [];
  const shown = () => Object.fromEntries((['surprise', 'browUp', 'mouthSmile', 'mouthPucker'] as const).map(slot => [slot, rig?.slots[slot] === undefined ? -1 : own[rig.slots[slot]!] ?? -2]));
  const head = figureBone(g.mesh, ['頭', 'head'])!, base = g.standard && moved.length ? tips[0]?.parent ?? head : head, frames: InertiaFrame[] = [];
  try {
    for (let i = 0; i <= Math.round(fps * (seconds + warm)); i++) {
      t = i / fps - warm;
      const f = loop.step(i / fps) as InertiaFrame;
      if (i > 0) f.t = t;
      const at = (b: Bone | typeof base) => b.getWorldPosition(new Vector3()), h = at(head), k = 1600 / g.figure.heightUnits;
      f.ride = loop.lively.ride?.readout() ?? null; f.tips = tips.flatMap(b => { const p = at(b).sub(h); return [p.x * k, p.y * k]; }); f.slots = shown();
      f.t = t; frames.push(f);
    }
  } finally { loop.close(); g.close(); }
  return { frames: frames.filter(f => f.t >= 0), fps };
}

const angle = (a: StandFrame, b: StandFrame) => Math.max(...a.turns.map((q, i) => q.angleTo(b.turns[i]))) * 180 / Math.PI;
/** The largest turn of any tracked bone in one frame (degrees), and the largest change of that (the unexpected step). */
export function steps(run: InertiaRun): { step: number; jerk: number } {
  let step = 0, jerk = 0, was = 0;
  for (let i = 1; i < run.frames.length; i++) { const now = angle(run.frames[i], run.frames[i - 1]); step = Math.max(step, now); if (i > 1) jerk = Math.max(jerk, Math.abs(now - was)); was = now; }
  return { step, jerk };
}
/** Feet: how far any ankle or toe was from where it stood at the start (mm). */
export const slid = (run: InertiaRun): number => Math.max(...run.frames.map(f => Math.max(...f.feet.map((v, i) => Math.abs(v - run.frames[0].feet[i])))));
/** With against without, frame by frame. */
export function gap(on: InertiaRun, off: InertiaRun, get: (f: InertiaFrame) => number): number[] { return on.frames.map((f, i) => get(f) - get(off.frames[i])); }
export function peaks(values: readonly number[], fps: number): { first: number; firstAt: number; back: number; backAt: number } {
  const far = (sign: 1 | -1) => values.reduce((best, v, i) => sign * v > sign * values[best] ? i : best, 0);
  const hi = far(1), lo = far(-1), [a, b] = hi < lo ? [hi, lo] : [lo, hi];
  return { first: values[a], firstAt: a / fps, back: values[b], backAt: b / fps };
}
