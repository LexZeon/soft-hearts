// I-078 step 4: one evening of hers on the real Gene frame loop (WindowLiveliness, the code the stage runs): her fatigue phase by time, with
// and without 「慢慢睡过去」, and what of it can be measured: every tracked bone, her lids as drawn, her small face, her sleep state.
import { Quaternion, Scene } from 'three';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { loadLivelinessForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { setFallingAsleepOn } from '../../shared/behaviors/falling-asleep';
import type { FatiguePhase } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood/mood-runtime';
import { EMPTY_CONTACT, type MoodContact } from '../../src/mood/mood-feedback';
import { card, faceView } from './window-face-fixture';
import { frameSteps, surprises, windowGene, WINDOW } from './unbound-window';
import { max } from './unbound-gene';

export interface Moment { phase: FatiguePhase; W?: number; pat?: boolean; speaking?: boolean }
export interface EveningOptions { on: boolean; seed?: number; values?: Partial<Record<'D' | 'O' | 'E' | 'N' | 'C', number>>; M?: number; sleepPose?: boolean; lids?: boolean; expressions?: boolean; hurt?: boolean; /** A model that has no such bones (an uploaded one). */ without?: readonly string[]; /** Her way of moving (size, speed) and 睡相 (0..100). */ way?: { size: number; speed: number; habit: number }; /** Her whole mood view (else values, M, hurt over a calm one). */ view?: MoodView }
export const seeded = (seed = 5): (() => number) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; };

export async function evening(fps: number, seconds: number, script: (t: number) => Moment, options: EveningOptions) {
  const g = await windowGene(), mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true });
  if (options.without) { const bone = profile.bone.bind(profile); profile.bone = slot => options.without!.includes(slot) ? undefined : bone(slot); }
  const rig = windowFaceRig(mesh, profile, true, g.figure.head), face = new WindowFace();
  face.attach(rig); g.body.bindFace(slotBindings(rig, face.blushMorph()));
  const caps = ['blush', 'mouth', 'drowsyFace', ...(options.sleepPose === false ? [] : ['sleepPose' as const]), ...(options.lids === false ? [] : ['closeEyes' as const])] as const;
  face.setCard(card([...caps], options.lids === false ? { closeEyes: 'off' } : {}));
  setFallingAsleepOn(options.on);
  const lively = new WindowLiveliness(() => {}, seeded(options.seed ?? 9)), scene = new Scene();
  scene.add(mesh);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.life.set(false); lively.sleep.load(lib);
  if (options.way) { lively.style = { ...lively.style, own: { ...lively.style.own, size: options.way.size, speed: options.way.speed } } as never; lively.sleep.setHabit(options.way.habit); }
  lively.sleep.attach({ mesh, profile, baseY: 0, hasNeck: true });
  const frames: Quaternion[][] = [], lids: number[] = [], states: (NonNullable<WindowLiveliness['sleep']['driftState']> | null)[] = [], sleep: { progress: number; choice: string }[] = [], smile: number[] = [], brow: number[] = [], eyes: { yaw: number; pitch: number }[] = [], chest: number[] = [];
  let was = false;
  try {
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0, m = script(t);
      const base = options.view ?? faceView({ primary: 'calm', companion: null, phase: m.phase, F: m.phase === 'awake' ? 0.2 : 0.9, expressions: options.expressions ?? true });
      const view = { ...base, snapshot: { ...base.snapshot, values: { ...base.snapshot.values, ...options.values }, longing: options.M ?? 0, ...(options.hurt ? { hurt: {} } : {}) },
        fatigue: { ...base.fatigue!, phase: m.phase, W: m.W ?? 0 } } as unknown as MoodView;
      face.setMood(view);
      if (m.pat !== undefined && (m.pat || was)) face.setContact(m.pat ? { ...EMPTY_CONTACT, contact: true, x: 0.1, y: 0.2 } as MoodContact : null);
      was = m.pat === true;
      const goals = lively.frame(dt, g.body, face, { view, rig, env: { shown: true, adjusting: false, voiced: m.speaking === true, speaking: m.speaking === true }, pointer: { x: 0.4, y: 0.1 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false,
        breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera: g.camera, lift: g.figure.floorUnits, width: WINDOW.width, height: WINDOW.height, scene });
      frames.push(g.rotations()); lids.push(g.body.life.patLids); states.push(lively.sleep.driftState);
      const s = lively.sleep.getState() as { progress: number; choice: string };
      sleep.push({ progress: s?.progress ?? 0, choice: s?.choice ?? '' }); smile.push(goals.expr.mouthSmile ?? 0); brow.push(goals.expr.sad ?? 0);
      eyes.push(g.figure.eyeInHead()[0] ?? { yaw: 0, pitch: 0 });
      const c = profile.bone('upperBody2')?.quaternion.x ?? 0; chest.push(2 * Math.asin(Math.min(1, Math.max(-1, c))));
    }
  } finally { g.close(); setFallingAsleepOn(null); }
  const at = (t: number) => Math.round(t * fps), span = (from: number, to: number) => frames.slice(at(from), at(to) + 1);
  return { fps, frames, lids, states, sleep, smile, brow, eyes, chest, at, span, step: (from: number, to: number) => max(frameSteps(span(from, to))), surprise: (from: number, to: number) => max(surprises(span(from, to)).perFrame) };
}
export type Evening = Awaited<ReturnType<typeof evening>>;
