/**
 * 表演层 step 1 (I-290, docs/claude/2026-12-14-performance-layer-step1.md) on the real Gene frame loop, in the window stage's order
 * (window-stage.ts tick): her small things (WindowArbiter) → her face and liveliness → her body. A script gives the cursor, asked
 * expressions, her reply's beats, the voice (about to speak, a sound scheduled ahead, speaking) and an outside owner by time.
 * Per frame out: the tracked bones' world turns, her eyes', her centre's place (mm), every morph influence, and the face's slot goals.
 * Uses only what the stage had before the layer (so the same script runs on the old code and on the layer switched off).
 */
import { Quaternion, Scene, Vector3 } from 'three';
import { loadLivelinessForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { WindowArbiter } from '../../src/unbound/window-mode/window-arbiter';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { faceBlocks, headPicked, motionBlocks, slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { isChatGestureTrack } from '../../src/stage';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { ownLifeSuppressed } from '../../src/unbound/window-mode/window-stand-still';
import { card, faceView } from './window-face-fixture';
import { WINDOW, windowGene } from './unbound-window';
import { standClip } from './unbound-gene';
import { TRACKED_BONES } from './frame-stats';
import type { PerfScript } from './perf-scenes';

export { PERF_SCENES, type PerfScript } from './perf-scenes';
export interface PerfFrame {
  t: number;
  /** TRACKED_BONES then 左目 (world). */
  turns: Quaternion[];
  /** Her centre's world place (mm). */
  centre: Vector3;
  morphs: number[];
  /** The face goals handed to her body this frame. */
  expr: Record<string, number>;
  /** The face's head and upper-body goals (rad). */
  head: { pitch: number; yaw: number; roll: number }; torso: { pitch: number; yaw: number; roll: number };
  lateral: number;
  /** Her sleeping head pose this frame (rad, neck + head pitch of the sleep layer's goal; 0 outside the script's `phase`). */
  sleepPitch: number;
  /** Her small idle head tilt (procedural life): its weight 0..1 and what it yields to (window-proc-life.ts diagnostics; read at most 4 times a second). */
  tilt: { weight: number; yielding: string[] };
  /** What her face itself asked of her head this frame (mood posture, thinking look, speaking accents, drowsy nod; before life, rhythm and sleep). */
  faceHead: { pitch: number; yaw: number; roll: number };
}
export const PERF_BONES = [...TRACKED_BONES, '左目'] as const;

const inside = (spans: readonly [number, number][] | undefined, t: number) => (spans ?? []).some(([a, b]) => t >= a && t < b);

export async function perfRun(fps: number, seconds: number, script: PerfScript = {}): Promise<PerfFrame[]> {
  const g = await windowGene(), mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true });
  const clips = { pose: await standClip(mesh), gesture: null, expression: null };
  g.figure.setClips(clips, false);
  const rig = windowFaceRig(mesh, profile, true, g.figure.head), face = new WindowFace();
  face.attach(rig); g.body.bindFace(slotBindings(rig, face.blushMorph())); face.setCard(card(script.sleepCard ? ['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture', 'sleepPose'] : ['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
  let picked: boolean | undefined;
  if (script.stand) {
    const blocks = faceBlocks(clips, false, mesh, rig.slots.a ?? -1, g.figure.head?.name ?? null);
    face.setBlocks(blocks);
    picked = headPicked(motionBlocks(clips, script.stand === 'default', blocks, isChatGestureTrack));
  }
  let s = 41; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), scene = new Scene();
  scene.add(mesh);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  lively.sleep.attach({ mesh, profile, baseY: 0, hasNeck: true });
  const baseView = faceView({ primary: 'happy', characterId: 'perf-test', ...(script.values ? { values: script.values } : {}) });
  const viewAt = (t: number) => { const phase = script.phase?.(t); return phase ? faceView({ primary: 'happy', characterId: 'perf-test', phase, F: phase === 'awake' ? 0.2 : 0.9, ...(script.values ? { values: script.values } : {}) }) : baseView; };
  let view = baseView;
  let clock = 1_000_000; const now = () => clock;
  let beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: now, random, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => g.body.idle.quickBusy });
  arbiter.start();
  script.setup?.({ face, lively });
  const bones = PERF_BONES.map(name => mesh.skeleton.bones.find(b => b.name === name)!);
  const centre = mesh.skeleton.bones.find(b => b.name === 'センター')!, perMm = g.figure.heightUnits / g.figure.heightM / 1000;
  const frames: PerfFrame[] = [];
  let preparing = false, speakingWas = false, key = 0;
  try {
    const total = Math.round(fps * seconds);
    for (let i = 0; i <= total; i++) {
      const t = i / fps, prev = i ? (i - 1) / fps : 0, dt = i ? t - prev : 0;
      clock = 1_000_000 + t * 1000;
      if (Math.floor((clock - dt * 1000) / 1000) !== Math.floor(clock / 1000)) beat?.();
      const at = (when: number) => when > prev - 1e-9 && when <= t + 1e-9 && (i > 0 || when === 0);
      view = viewAt(t);
      face.setMood(view);
      const prep = inside(script.preparing, t);
      if (prep !== preparing) { preparing = prep; face.setPreparing(prep); }
      for (const a of script.ahead ?? []) if (at(a.at)) face.speechCue({ kind: 'levels', key: `perf#${key}`, aheadMs: a.aheadMs, stepMs: 20, levels: [0.4, 0.5, 0.6, 0.5] });
      const speaking = inside(script.speaking, t);
      if (speaking !== speakingWas) {
        speakingWas = speaking; g.body.setSpeaking(speaking);
        if (speaking) face.speechCue({ kind: 'start', key: `perf#${key}`, text: '今天真好', voiced: true });
        else { face.speechCue({ kind: 'stop' }); face.speechBeatsRelease(); key++; }
      }
      for (const show of script.shows ?? []) if (at(show.at)) face.show(show.name);
      for (const word of script.beats ?? []) if (at(word.at)) face.speechBeat(word.word, true, false, true);
      const pulled = inside(script.pulled, t);
      arbiter.situation({ shown: true, typing: false, waiting: false, speaking, playing: false, view });
      const ownLife = arbiter.frame(dt, { sense: null, heightM: g.figure.heightM }, ownLifeSuppressed({ asleep: false, pulled, adjusting: false, still: false }));
      const pointer = script.pointer?.(t) ?? { x: 0.35, y: 0.1 };
      const goals = lively.frame(dt, g.body, face, { view, rig, env: { shown: true, adjusting: pulled, voiced: speaking, speaking, armsHeld: pulled }, pointer, eyes: { x: 0, y: 0.3 },
        follow: true, pat: false, breath: 0.5, pulled, handHeld: false, adjusting: false, thinking: false, camera: g.camera, lift: g.figure.floorUnits,
        width: WINDOW.width, height: WINDOW.height, scene, ownLife, ...(picked === undefined ? {} : { headPicked: picked }) });
      mesh.updateMatrixWorld(true);
      frames.push({ t, turns: bones.map(b => b.getWorldQuaternion(new Quaternion())), centre: centre.getWorldPosition(new Vector3()).divideScalar(perMm),
        morphs: [...(mesh.morphTargetInfluences ?? [])], expr: { ...goals.expr } as Record<string, number>, head: { ...goals.head }, torso: { ...goals.torso },
        lateral: goals.pelvis?.lateral ?? 0, sleepPitch: lively.lastSleep ? lively.lastSleep.neck.pitch + lively.lastSleep.head.pitch : 0,
        faceHead: { ...((face as unknown as { last: { head: { pitch: number; yaw: number; roll: number } } | null }).last?.head ?? { pitch: 0, yaw: 0, roll: 0 }) },
        tilt: (() => { const t = JSON.parse(lively.life.diagnostics(clock) ?? 'null')?.primitives?.tilt; return { weight: t?.weight ?? 0, yielding: t?.yielding ?? [] }; })() });
    }
  } finally { arbiter.halt(); g.close(); }
  return frames;
}

/** One frame's bytes as a short hash (every bone turn, her centre, every morph): two runs that differ anywhere differ here. */
export function frameHash(frame: PerfFrame): string {
  const values = [...frame.turns.flatMap(q => q.toArray()), ...frame.centre.toArray(), ...frame.morphs];
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const b of bytes) { h1 = Math.imul(h1 ^ b, 16777619) >>> 0; h2 = Math.imul(h2 + b, 2246822519) >>> 0; }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
