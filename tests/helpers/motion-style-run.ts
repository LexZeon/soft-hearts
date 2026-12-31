/**
 * I-302 round 1 (docs/claude/2026-12-15-i302-motion-style.md): her way of moving on the real window frame loop, in the window stage's order
 * (window-perf-run.ts: her small things → her face and liveliness → her body), on Gene, Mumi, One or a Gene whose face has lost most of its
 * expressions (only the mouth's あ left: a model that cannot blink, smile or frown). The stage's own path: her mood view joined with her
 * way of moving (joinedMoodView, as window-stage-inputs.ts setMood does) for her face and liveliness, and the style handed to the
 * liveliness (the head's rhythm's join, the new layers' own factors behind the switch).
 * Per frame: the tracked bones' world turns (for the R29 "unexpected step"), the head's world turn, the face goals, the springs' tuning
 * and the natural blink's closure.
 */
import { readFile } from 'node:fs/promises';
import { PerspectiveCamera, Quaternion, Scene, type SkinnedMesh } from 'three';
import { loadLivelinessForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { WindowArbiter } from '../../src/unbound/window-mode/window-arbiter';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig, type WindowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { ownLifeSuppressed } from '../../src/unbound/window-mode/window-stand-still';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { joinedMoodView, motionStyleOf, setMotionJoinOn, setMotionStyleOn, type MotionStyle } from '../../shared/behaviors/motion-style';
import { deriveDispositions, type Dispositions } from '../../shared/behaviors/reactions/dispositions';
import type { MoodParameters } from '../../shared/foundation/mood';
import { card, faceView } from './window-face-fixture';
import { geneFigure } from './unbound-gene';
import { shippedIdle } from './unbound-idle-stream';
import { windowVrm } from './unbound-vrm';
import type { PerfScript } from './perf-scenes';

export const STYLE_MODELS = ['Gene', 'Mumi', 'One', 'Sparse'] as const;
export type StyleModel = typeof STYLE_MODELS[number];
const MUMI = 'assets/bundled/mumi/model.pmx', ONE = 'assets/bundled/one/one.vrm';
const BONES = ['センター', '上半身', '上半身2', '首', '頭', '左腕', '右腕'] as const;

export interface StyleRunOptions {
  /** Her set dispositions (null: none stored: all from the card). */
  stored?: Partial<Dispositions> | null;
  /** The card's mood parameters (default: the default card). */
  parameters?: MoodParameters;
  /** The new layers' switch for this run (null: the knob's default). */
  on?: boolean | null;
  /** The join's switch for this run (null: the knob's default, off since 12-19). */
  join?: boolean | null;
  /** Her mood rests at the card's own baseline (as she usually is), not at the fixture's 50. */
  atBaseline?: boolean;
  /** No style at all (the stage before I-302): the view as the host sent it, NEUTRAL_STYLE. */
  none?: boolean;
}
export interface StyleFrame {
  t: number;
  /** World turns of BONES (that exist on this model; the same list every frame). */
  turns: Quaternion[];
  head: Quaternion | null;
  morphs: number[];
  goals: { head: { pitch: number; yaw: number; roll: number }; torso: { pitch: number; yaw: number; roll: number }; lateral: number; smile: number };
  tune: number | null;
  blink: number;
}

async function bodyOf(model: StyleModel): Promise<{ body: WindowBody; mesh: SkinnedMesh; rig: WindowFaceRig; close(): void }> {
  if (model === 'One') {
    const w = await windowVrm(new Uint8Array(await readFile(ONE)));
    return { body: w.body, mesh: w.standard.mesh, rig: windowFaceRig(w.standard.mesh, null, false, w.figure.head, w.standard), close: w.close };
  }
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, ...(model === 'Mumi' ? { modelPath: MUMI } : {}) });
  const idle = await shippedIdle();
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  const mesh = fixture.mesh, gene = model !== 'Mumi';
  let rig = windowFaceRig(mesh, new StageModelProfile(mesh, { reviewed: gene }), gene, figure.head);
  // Sparse: the expressions gone but the mouth's あ (no blink, no smile, no brows, no drowsy face), as a model that has few.
  if (model === 'Sparse') rig = { ...rig, slots: { a: rig.slots.a }, smile: null, drowsy: null, shy: -1, mouthShapes: rig.slots.a !== undefined ? [rig.slots.a] : [] };
  return { body, mesh, rig, close: () => { body.dispose(); fixture.close(); } };
}

const inside = (spans: readonly [number, number][] | undefined, t: number) => (spans ?? []).some(([a, b]) => t >= a && t < b);

export async function styleRun(model: StyleModel, fps: number, seconds: number, script: PerfScript, options: StyleRunOptions = {}): Promise<{ frames: StyleFrame[]; style: MotionStyle; blinks: number }> {
  const { body, mesh, rig, close } = await bodyOf(model);
  const face = new WindowFace();
  face.attach(rig); body.bindFace(slotBindings(rig, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
  let s = 41; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), scene = new Scene();
  scene.add(mesh);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  const camera = new PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  const host = faceView({ primary: 'happy', characterId: 'style-test', ...(script.values ? { values: script.values } : {}) });
  if (options.parameters) host.parameters = options.parameters;
  if (options.atBaseline) host.snapshot.values = { ...host.parameters.baseline };
  setMotionJoinOn(options.join ?? null);
  const style = options.none ? null : motionStyleOf({ derived: deriveDispositions(host.parameters), stored: options.stored ?? null, characterId: host.characterId, card: host.parameters });
  if (style) lively.style = style;
  const view = style ? joinedMoodView(host, style.join) : host;
  setMotionStyleOn(options.on ?? null);
  let clock = 1_000_000, beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: () => clock, random, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => body.idle.quickBusy });
  arbiter.start();
  const bones = BONES.map(name => mesh.skeleton.bones.find(b => b.name === name)).filter((b): b is NonNullable<typeof b> => !!b);
  const headBone = body.figure.head;
  const frames: StyleFrame[] = [];
  let preparing = false, speakingWas = false, key = 0;
  const blinksAtStart = body.life.rhythm.counts.blinks;
  try {
    const total = Math.round(fps * seconds);
    for (let i = 0; i <= total; i++) {
      const t = i / fps, prev = i ? (i - 1) / fps : 0, dt = i ? t - prev : 0;
      clock = 1_000_000 + t * 1000;
      if (Math.floor((clock - dt * 1000) / 1000) !== Math.floor(clock / 1000)) beat?.();
      const at = (when: number) => when > prev - 1e-9 && when <= t + 1e-9 && (i > 0 || when === 0);
      face.setMood(view);
      const prep = inside(script.preparing, t);
      if (prep !== preparing) { preparing = prep; face.setPreparing(prep); }
      for (const a of script.ahead ?? []) if (at(a.at)) face.speechCue({ kind: 'levels', key: `style#${key}`, aheadMs: a.aheadMs, stepMs: 20, levels: [0.4, 0.5, 0.6, 0.5] });
      const speaking = inside(script.speaking, t);
      if (speaking !== speakingWas) {
        speakingWas = speaking; body.setSpeaking(speaking);
        if (speaking) face.speechCue({ kind: 'start', key: `style#${key}`, text: '今天真好', voiced: true });
        else { face.speechCue({ kind: 'stop' }); face.speechBeatsRelease(); key++; }
      }
      for (const show of script.shows ?? []) if (at(show.at)) face.show(show.name);
      for (const word of script.beats ?? []) if (at(word.at)) face.speechBeat(word.word, true, false, true);
      arbiter.situation({ shown: true, typing: false, waiting: false, speaking, playing: false, view });
      const ownLife = arbiter.frame(dt, { sense: null, heightM: body.figure.heightM }, ownLifeSuppressed({ asleep: false, pulled: false, adjusting: false, still: false }));
      const goals = lively.frame(dt, body, face, { view, rig, env: { shown: true, adjusting: false, voiced: speaking, speaking, armsHeld: false }, pointer: script.pointer?.(t) ?? { x: 0.35, y: 0.1 },
        eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera, lift: body.figure.floorUnits,
        width: 420, height: 640, scene, ownLife });
      mesh.updateMatrixWorld(true);
      frames.push({ t, turns: bones.map(b => b.getWorldQuaternion(new Quaternion())), head: headBone ? headBone.getWorldQuaternion(new Quaternion()) : null,
        morphs: [...(mesh.morphTargetInfluences ?? [])],
        goals: { head: { ...goals.head }, torso: { ...goals.torso }, lateral: goals.pelvis?.lateral ?? 0, smile: (goals.expr.mouthSmile ?? 0) + (goals.expr.smileEyes ?? 0) },
        tune: lively.performance.motion.hz, blink: body.life.rhythm.value });
    }
  } finally { arbiter.halt(); setMotionStyleOn(null); setMotionJoinOn(null); close(); }
  return { frames, style: style ?? motionStyleOf(null), blinks: body.life.rhythm.counts.blinks - blinksAtStart };
}

/** One frame's bytes (every tracked turn and every morph) as a short hash. */
export function styleHash(frame: StyleFrame): string {
  const values = [...frame.turns.flatMap(q => q.toArray()), ...frame.morphs];
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const b of bytes) { h1 = Math.imul(h1 ^ b, 16777619) >>> 0; h2 = Math.imul(h2 + b, 2246822519) >>> 0; }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
