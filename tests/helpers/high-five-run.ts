// Codex T-820 (docs/claude/2026-12-14-codex-c520-t820.md): her reach for your hand in the companion window on Unbound's engine, on the
// bundled models (Gene and Mumi as PMX, One as the VRM through its standard body), in the window stage's own frame order: the games'
// clocks (window-games.ts WindowGames, the same layer full screen uses through out-games.ts), her body with the games' arms laid over her
// face's goals (window-body.ts), then the games' anchors. Records what the user would see: the palm's centre against her shoulder, which way
// the palm faces against the camera, where the click target sits against the palm on the window, the arm's realized weight, and every bone
// of her skeleton (to check that the other games are frame-identical before and after a change). Read only: no model file is touched.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Box3, PerspectiveCamera, Quaternion, Vector3, type Camera } from 'three';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowGames } from '../../src/unbound/window-mode/window-games';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { cameraBasis, framingCamera, framingTopBand } from '../../src/stage';
import type { HandReachCue } from '../../src/initiative/hand-reach';
import { buildHandRig } from '../../src/initiative/hand-rig';
import { PALM_TARGET } from '../../src/initiative/touch-target';
import { UNITS_PER_M, type UnboundFigure } from '../../src/unbound/figure';
import type { HandTarget, HandTargets } from '../../src/unbound/arm-reach';
import { NEUTRAL_HAND_STYLE } from '../../shared/behaviors/hands/knobs';
import { RPS_TIMING as T, type RpsHand, type RpsPhase, type RpsView } from '../../shared/initiative/rps';
import { geneFigure, type GeneEdit } from './unbound-gene';
import { shippedIdle } from './unbound-idle-stream';
import { windowVrm } from './unbound-vrm';

export type HighFiveModel = 'gene' | 'mumi' | 'one';
export type HighFiveScene = 'high-five' | 'hold' | 'pinky' | 'rps' | 'give' | 'wave';
const WINDOW = { width: 420, height: 640 } as const;
const DEG = 180 / Math.PI;

export interface HighFiveFrame {
  t: number;
  phase: string | null;
  /** The click target on the window (CSS px), null while it is not offered. */
  anchor: { x: number; y: number; r: number } | null;
  /** The reaching hand's palm centre on the window (CSS px), as the click target measures it from the wrist. */
  palm: { x: number; y: number };
  /** The palm's centre above her shoulder joint (m; negative: below). */
  palmUpM: number;
  /** Between the palm's pads and the way to the camera (°; 0 = the palm faces you square on, 180 = its back does). */
  facingDeg: number;
  /** Between the hand (wrist → middle knuckle) and straight up (°). */
  fingersUpDeg: number;
  /** The figure's raised hand weight (0..1). */
  raised: number;
}
export interface HighFiveRun {
  model: HighFiveModel; fps: number; scene: HighFiveScene;
  /** startHands' answer (scenes of her reach), startGive's (the offer). */
  started: boolean | null;
  /** What the offer's performer reported (the give scene): taken / not-taken / interrupted. */
  outcomes: string[];
  side: 'left' | 'right' | null;
  frames: HighFiveFrame[];
  /** sha256 of every bone's local rotation and position on every frame (frame identity). */
  digest: string;
  /** Every bone's world rotation per frame (for the largest difference when two digests differ). */
  rotations: Quaternion[][];
  armsCan: boolean;
}

async function bodyOf(model: HighFiveModel, edit?: GeneEdit) {
  if (model === 'one') {
    const w = await windowVrm(new Uint8Array(readFileSync(new URL('../../assets/bundled/one/one.vrm', import.meta.url))));
    return { figure: w.figure, body: w.body, camera: w.camera as Camera, close: () => w.close() };
  }
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, edit,
    modelPath: model === 'mumi' ? fileURLToPath(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url)) : undefined });
  const idle = await shippedIdle();
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  // The window stage's framing (as tests/helpers/unbound-window.ts builds it for Gene).
  const mesh = fixture.mesh, y = mesh.position.y; mesh.position.y = 0; mesh.updateMatrixWorld(true);
  const box = new Box3().setFromObject(mesh); mesh.position.y = y; mesh.updateMatrixWorld(true);
  const bounds = { height: figure.heightUnits, width: box.max.x - box.min.x, baseY: -figure.floorUnits, centerX: 0 };
  const config = framingCamera('full', bounds, { aspect: WINDOW.width / WINDOW.height, fov: 32, topBand: framingTopBand(WINDOW.height, 0) });
  const camera = new PerspectiveCamera(config.fov, WINDOW.width / WINDOW.height, 0.1, 3000);
  const { forward } = cameraBasis(config), lift = figure.floorUnits;
  camera.position.set(config.targetX - forward.x * config.distance, config.targetY + lift - forward.y * config.distance, (config.targetZ ?? 0) - forward.z * config.distance);
  camera.lookAt(config.targetX, config.targetY + lift, config.targetZ ?? 0);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return { figure, body, camera: camera as Camera, close: () => { body.dispose(); fixture.close(); } };
}

const rpsView = (phase: RpsPhase, round: number, extra: Partial<RpsView> = {}): RpsView => ({ id: 'm1', revision: 1, phase, round, score: { her: 0, user: 0 }, firstTo: 2,
  accepting: phase === 'ready' || phase === 'count' || phase === 'wait', commitment: null, revealed: null, userHand: null, outcome: null, line: null, face: 'nervous',
  tease: null, beatMs: T.beatMs, phaseMs: 0, elapsedMs: 0, result: null, ...extra } as RpsView);
const revealed = (hand: RpsHand) => ({ hand, intent: 'fair' as const, nonce: 'n' });

/** Each scene's calls on the games by time (s); `hands` overrides the games' arms (the wave: a beat's hand, not a game). */
function script(scene: HighFiveScene, onGive: (started: boolean | null, outcome?: string) => void) {
  const done = new Set<number>();
  const at = (games: WindowGames, t: number, list: [number, (g: WindowGames) => void][]) => list.forEach(([when, call], i) => { if (!done.has(i) && t >= when) { done.add(i); call(games); } });
  const reveal = 1.8 + (T.leadMs + 2 * T.beatMs) / 1000;
  return {
    seconds: scene === 'rps' ? 9 : scene === 'give' ? 8 : scene === 'wave' ? 5 : 4.5,
    calls: (games: WindowGames, t: number, start: (g: WindowGames) => void) => {
      if (scene === 'rps') at(games, t, [[0.5, g => g.setRps(rpsView('ready', 1, { phaseMs: T.readyMs }))], [1.8, g => g.setRps(rpsView('count', 1))],
        [reveal, g => g.setRps(rpsView('reveal', 1, { revealed: revealed('paper'), userHand: 'rock', outcome: 'her', face: 'smug' }))],
        [reveal + T.reactMs / 1000, g => g.setRps(rpsView('end', 1, { revealed: revealed('paper'), face: 'happy' }))], [reveal + T.reactMs / 1000 + 2.4, g => g.setRps(null)]]);
      else if (scene === 'give') at(games, t, [[1, g => onGive(g.startGive({ id: 'g1', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 }, (_, outcome) => onGive(null, outcome)) ?? null)],
        [4, g => { g.takeGive(); }]]);
      else if (scene !== 'wave') at(games, t, [[0.5, start]]);
    },
    hands: (t: number): HandTargets | null => {
      if (scene !== 'wave') return null;
      const w = Math.min(1, Math.max(0, Math.min(t - 0.5, 3.5 - t)));
      const right: HandTarget | null = w > 0 ? { pose: 'wave-big', weight: w, wave: Math.sin(2 * Math.PI * 1.2 * t) } : null;
      return { left: null, right };
    },
  };
}

/** `probe`: called after every frame (her pose final, the anchors measured) with the games, the window camera and her figure. */
export async function runHighFive(model: HighFiveModel, fps: number, scene: HighFiveScene, options: { edit?: GeneEdit;
  probe?: (games: WindowGames, t: number, camera: Camera, figure: UnboundFigure) => void;
  /** 半个暗号 (tests/half-gesture-stage.test.ts): the cue's extras, where the mouse is, more calls by time (s), and how long. */
  cue?: Partial<HandReachCue>; pointer?: { x: number; y: number }; then?: readonly [number, (g: WindowGames) => void][]; seconds?: number } = {}): Promise<HighFiveRun> {
  const b = await bodyOf(model, options.edit);
  const figure: UnboundFigure = b.figure, mesh = figure.mesh, camera = b.camera;
  const games = new WindowGames(null, () => figure);
  let started: boolean | null = null;
  const outcomes: string[] = [];
  const plan = script(scene, (answer, outcome) => { if (outcome) outcomes.push(outcome); else started = answer; }), hash = createHash('sha256');
  const use = scene === 'high-five' || scene === 'hold' || scene === 'pinky' ? scene : null;
  const start = (g: WindowGames) => { started = g.startHands({ use: use!, style: NEUTRAL_HAND_STYLE, ...options.cue }); };
  const frames: HighFiveFrame[] = [], rotations: Quaternion[][] = [];
  const zero = { pitch: 0, yaw: 0, roll: 0 };
  let rig: ReturnType<typeof buildHandRig> = null;
  const palmNow = new Vector3(), toCamera = new Vector3(), q = new Quaternion();
  const later = [...options.then ?? []];
  try {
    for (let i = 0; i <= Math.round((options.seconds ?? plan.seconds) * fps); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0;
      plan.calls(games, t, start);
      while (later.length && t >= later[0][0]) later.shift()![1](games);
      const g = games.frame(dt, { mesh, pointer: options.pointer ?? { x: 0, y: 0 }, follow: !!options.pointer, camera });
      const hands = plan.hands(t) ?? g.hands;
      b.body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false,
        face: { head: zero, torso: g.torso, expr: {}, exprNamed: {}, hands, lids: 0, softLids: 0, blink: 0, performing: false } as never }, dt);
      games.after(camera);
      mesh.updateMatrixWorld(true);
      for (const bone of mesh.skeleton.bones) hash.update(`${bone.quaternion.toArray().join(',')};${bone.position.toArray().join(',')}|`);
      rotations.push(mesh.skeleton.bones.map(bone => bone.getWorldQuaternion(new Quaternion())));
      options.probe?.(games, t, camera, figure);
      rig = games.hands.reach.rigForTest() ?? rig ?? buildHandRig(mesh); // the arm her reach raises (the right one unless it picked the left)
      if (!rig?.wrist || !rig.upper) continue;
      const state = games.handsState();
      const wristQ = rig.wrist.getWorldQuaternion(q);
      const hand = rig.restHand.clone().applyQuaternion(wristQ), pads = rig.restPalm.clone().applyQuaternion(wristQ);
      rig.wrist.getWorldPosition(palmNow).addScaledVector(hand, rig.handLength * PALM_TARGET.centreAt);
      toCamera.copy(camera.getWorldPosition(new Vector3())).sub(palmNow).normalize();
      const shown = palmNow.clone().project(camera);
      frames.push({ t, phase: state?.phase ?? null, anchor: games.handsAnchor(camera, WINDOW.width, WINDOW.height),
        palm: { x: (shown.x + 1) / 2 * WINDOW.width, y: (1 - shown.y) / 2 * WINDOW.height },
        palmUpM: (palmNow.y - rig.upper.getWorldPosition(new Vector3()).y) / UNITS_PER_M,
        facingDeg: pads.angleTo(toCamera) * DEG, fingersUpDeg: hand.angleTo(new Vector3(0, 1, 0)) * DEG, raised: figure.handsUp });
    }
  } finally { games.dispose(); b.close(); }
  return { model, fps, scene, started, outcomes, side: rig?.side ?? null, frames, digest: hash.digest('hex'), rotations, armsCan: figure.armsCan };
}

/** The first frame the click target shows (the button frame), and the frame her hand is all the way out. */
export function buttonFrame(run: HighFiveRun): HighFiveFrame | null { return run.frames.find(f => !!f.anchor) ?? null; }
export function outFrame(run: HighFiveRun): HighFiveFrame | null { return run.frames.find(f => f.phase === 'out') ?? null; }
/** The largest world-rotation difference of any bone on any frame between two runs (°). */
export function largestDifference(a: HighFiveRun, b: HighFiveRun): number {
  let worst = 0;
  for (let i = 0; i < Math.min(a.rotations.length, b.rotations.length); i++)
    for (let k = 0; k < a.rotations[i].length; k++) worst = Math.max(worst, a.rotations[i][k].angleTo(b.rotations[i][k]) * DEG);
  return worst;
}
