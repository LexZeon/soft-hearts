/**
 * One wrist, one owner out in full-screen Unbound (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1764, T-1765): the page's own frame
 * order with the bundled public Gene, as src/unbound/main.ts runs it: the director (with the opening beat that holds her words while she
 * turns to you) → the bubble gate → 边说边演's beats (their hands through her one registry) → her frame (HerOut: her motions, her face) →
 * the idle → the figure (her clip layer, then the arm reach) → her afterBody. Her reply comes as the page gets it (bubbleLink): its beats,
 * then its words; her action's cue names the same reply (the bubble id is the reply's id on both paths).
 *
 * Read per frame as tests/helpers/turn-hands-run.ts reads the small window (the same frame record, so its measures apply), plus the frame
 * her first words passed the gate. `gate: false`: the page before one wrist, one owner (no registry on the beats, no wait for her words).
 */
import { PerspectiveCamera, Quaternion, Scene, Vector3, type Bone } from 'three';
import { HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionCue, type HerActionOutcome } from '../../shared/actions/her-actions';
import type { UnboundBubble } from '../../shared/unbound/scene';
import { UNITS_PER_M } from '../../src/unbound/figure';
import { applyWorldCamera } from '../../src/unbound/camera';
import { bubbleLink } from '../../src/unbound/bubble-link';
import { Director } from '../../src/unbound/director/director';
import { SpeechBeat, SpeechBubbleGate } from '../../src/unbound/director/speech-beat';
import { HerOut } from '../../src/unbound/her/out-page';
import { herMotionHost } from '../../src/unbound/her/out-motions';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { UnboundIdleLayer, idleWanted } from '../../src/unbound/motion/unbound-idle';
import { unboundSpeechBeats } from '../../src/unbound/speech-beat-player';
import type { WindowStageHost } from '../../src/unbound/window-mode/host-ports';
import { measureWindowModel } from '../../src/unbound/window-mode/window-model';
import { catalogMotionFile } from './frame-stats';
import { settledVmdBytes } from './settled-vmd';
import { MM_PER_UNIT, type TurnHandsFrame, type TurnHandsRun } from './turn-hands-run';
import { geneFigure, type GeneEdit } from './unbound-gene';
import { shippedIdle } from './unbound-idle-stream';
import { LAPTOP, laptopView } from './unbound-peek';
import { faceView } from './window-face-fixture';

const DEG = 180 / Math.PI;
const DIP = { width: LAPTOP.workArea.width / LAPTOP.scaleFactor, height: LAPTOP.workArea.height / LAPTOP.scaleFactor };
const HOME = { xM: 0.3, depthM: 4 };
const LENS = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
/** Her reply reaches the page this long after the first frame (she stands settled first, so the opening beat may begin). */
export const REPLY_AT_S = 0.5;

export interface FullTurnCase {
  fps: 60 | 30;
  /** Her reply's hand beat at its first character (null: none). */
  beat: 'hand-cheek' | 'v' | 'hug' | null;
  /** I-128: the body word her reply carries instead, a point at this spot of your screen (percent), after `at` characters of its words. */
  point?: { percent: number; down: number; at?: number };
  /** When her action's cue arrives (s after her reply's first words reached the page, at REPLY_AT_S; 0: with them). null: none. */
  waveAt: number | null;
  /** The opening beat (she turns to you, her words held back ≤ 1.1 s): on by default, as shipped. */
  opening?: boolean;
  /** The cue names her reply (default) or none (the try button). */
  waveTurn?: boolean;
  seconds?: number;
  gate?: boolean;
  /** The host answers each request for the wave's clip this many frames later (0 or unset: at once). */
  loadFrames?: number;
  /** The wave's cue arrives at this frame instead (before the frame's step), overriding `waveAt`. */
  waveFrame?: number;
  /** Her reply's words (default a sentence). */
  text?: string;
  /**
   * Third round (Codex T-1834, T-1841, T-1848, T-1860): a newer reply reaches the page before frame `frame`'s step (its beats if any, then its
   * words), and its own wave's cue (cue 'cue-wave-b') `waveAfter` s later. A `waveFrame` past it is the older reply's cue arriving late.
   */
  next?: { frame: number; beat?: 'hand-cheek' | 'v' | null; text?: string; waveAfter?: number | null; done?: boolean };
  /** Her reply's 'done' reaches the page at this frame (unset: only when `next` comes). */
  doneFrame?: number;
  /** A change to Gene's bones before her mesh is built (a fake rig: a hand without fingers, no forearm). */
  edit?: GeneEdit;
  /** The older reply's words reach the page again at this frame (Codex T-1856: a local command's answer comes before the older reply's text). */
  lateOld?: number;
  /** One long frame (a hitch: the page was busy): frame `frame` takes `ms` of the clock; the animation advances at most its own cap (100 ms) of it. */
  longFrame?: { frame: number; ms: number };
  /** More long frames (a stall spread over several frames, Codex T-1959): each `frame` takes `ms` of the clock. */
  longFrames?: readonly { frame: number; ms: number }[];
  /**
   * The page's animation stops (Codex T-1959: the page really stops, e.g. its animation scale at 0): from `from` to `to` (frames) the clock runs at
   * the frame rate but every part's animation step is 0 (her frame still runs on the clock, as the page's tick does).
   */
  freeze?: { from: number; to: number };
  /** Something with priority has her for this one frame (the beats' `allowed` false: a peek, a pull; Codex T-1930's "优先接管一帧"). */
  blockFrame?: number;
  /** Her reply ends in an error at this frame (its bubble's 'error', Codex T-1930's "回复出错"). */
  errorFrame?: number;
  /** Called before each frame's step with the page's own parts: a wave of yours to answer, another cue, who holds a hand. */
  watch?: (at: { f: number; her: HerOut; mood: ReturnType<typeof faceView>; send(cue: HerActionCue): Promise<void>; clock: number; link(value: UnboundBubble): void }) => void | Promise<void>;
}
/** `armL` per frame: the arm layer's change of her left wrist (°, local), as `arm` reads the right one. */
/** `closePhase` per frame: the lighter hug's phase as the player left it (null: none). */
/** `clipL` per frame: her action clip's change of her left wrist (°, local; finger ownership round 4: the wave on her left hand). */
/** `beats`: what the beats' player recorded ('point', 'point:no', …). */
export interface FullTurnRun extends TurnHandsRun { beats: string[]; wordsAt: number; armL: number[]; closePhase: (string | null)[]; clipL: number[] }

export async function fullTurnRun(c: FullTurnCase): Promise<FullTurnRun> {
  Object.assign(globalThis, { innerWidth: Math.round(DIP.width), innerHeight: Math.round(DIP.height) }); // HerOut reads the window's size, as the page does
  const { fixture, figure } = await geneFigure({ xM: HOME.xM, depthM: HOME.depthM, ...(c.edit ? { edit: c.edit } : {}) });
  const mesh = fixture.mesh, gate = c.gate !== false;
  figure.faceToward({ x: 0, z: 0.55 });
  // The shipped idle is read once per process: read it before the 20 ms below, or the first run of a cold process (a busy machine) starts
  // without its idle while later runs have it (round 3D: two runs compared frame for frame differed at F1 only when one was the first).
  const shipped = await shippedIdle();
  const idle = new UnboundIdleLayer(async h => createBundledIdle(h, shipped, 7));
  idle.attach(figure, figure.heightM);
  await new Promise(resolve => setTimeout(resolve, 20));
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const world = new Scene(); world.add(mesh);
  const U = UNITS_PER_M, view = laptopView(), camera = new PerspectiveCamera(30, DIP.width / DIP.height, 0.05 * U, 400 * U);
  applyWorldCamera(camera, { screen: view.screen, display: LAPTOP.bounds, workArea: LAPTOP.workArea, window: LAPTOP.workArea, mapping: 'physical',
    viewerDistanceM: view.viewerDistanceM, eyeHeightM: view.eyeHeightM, placement: HOME } as never, 0.05);
  let clock = 10_000, f = 0;
  const her = new HerOut({} as HTMLElement, null, { camera, pixels: () => 0, canTouch: () => true, scene: world, home: () => HOME, now: () => clock, wallNow: () => clock }, random);
  const action = 'hello-wave' as const, spec = HER_ACTION_SPECS[action], reports: (HerActionOutcome & { f: number })[] = [];
  // Her action's host port as the Unbound window's api gives it (the page here has no api: the test hands in the two calls the wave makes).
  const loading: { at: number; r: () => void }[] = [], requested: { f: number; cueId: string }[] = [];
  (her.motions.motions as unknown as { host: WindowStageHost }).host = herMotionHost({
    resolveHerAction: async cueId => { requested.push({ f, cueId }); if (c.loadFrames) await new Promise<void>(r => loading.push({ at: f + c.loadFrames!, r })); return { cueId, action, motionId: action, packId: HER_ACTION_PACK, sha256: spec.sha256, durationMs: spec.durationFrames / 30 * 1000,
      url: 'mmd-asset://' + 'd'.repeat(32) + '/' + action + '.vmd' }; },
    reportHerAction: async result => { reports.push({ ...result, f }); },
  }, () => true);
  const bytes = settledVmdBytes(url => url.endsWith('/' + action + '.vmd') ? catalogMotionFile(HER_ACTION_PACK, action) : new URL(url));
  her.attach(figure, measureWindowModel(mesh, null, true), { reviewed: true, url: 'gene' }, null);
  const mood = faceView({ primary: 'calm', companion: null });
  (her as unknown as { view: unknown }).view = mood; her.face.setMood(mood); her.motions.setMood(mood);
  // The page's parts as main.ts wires them.
  const generator = new ProceduralGenerator(), speech = new SpeechBeat();
  speech.enabled = c.opening !== false;
  const director = new Director([], generator, () => {}, speech);
  const beats = unboundSpeechBeats(generator, gate ? her : { dropWaitingMouth: () => her.dropWaitingMouth() }, null, c.point ? () => figure : null, camera);
  let wordsAt = 0;
  // The gate's safety cap (SPEECH_BEAT.bubbleCapMs) runs on the page's clock, which here is this loop's: on the machine's own timer a busy
  // machine let her words out early, frames before the run it is compared with (2026-12-30: six failures in a full suite).
  const due: { at: number; run: () => void }[] = [];
  const speechGate = new SpeechBubbleGate(speech, value => { if (value.type === 'delta' && !wordsAt) wordsAt = f; beats.receive(value); }, {
    set: (run, ms) => { const t = { at: clock + ms, run }; due.push(t); return t; },
    clear: handle => { const i = due.indexOf(handle as (typeof due)[number]); if (i >= 0) due.splice(i, 1); },
  });
  if (gate) her.holdForWords(speech); // as main.ts
  const link = bubbleLink({ director, gate: speechGate, her, beats }); // as main.ts
  const wrist = mesh.skeleton.bones.find(b => b.name === '右手首')!, armBones = ['右腕', '右ひじ', '右手首'].map(name => mesh.skeleton.bones.find(b => b.name === name)!);
  const reach = (figure as unknown as { reach: { apply(r: (b: Bone) => void): void; receipts: { wrote(hand: string, pose: unknown): unknown } } }).reach;
  let wav = 0, arm = 0, wrote = false, act: string | null = null;
  const armApply = reach.apply.bind(reach), ack = reach.receipts.wrote.bind(reach.receipts);
  const wristL = mesh.skeleton.bones.find(b => b.name === '左手首')!, armL: number[] = [];
  reach.apply = remember => { const q = wrist.quaternion.clone(), l = wristL.quaternion.clone(); armApply(remember); arm = q.angleTo(wrist.quaternion) * DEG; armL[f - 1] = l.angleTo(wristL.quaternion) * DEG; };
  reach.receipts.wrote = (hand, pose) => { if (hand === 'right') wrote = true; return ack(hand, pose); };
  const player = her.motions.motions.clips?.action as unknown as { frame(...a: unknown[]): unknown; getState(): { active: boolean; weight: number; id?: string | null } };
  const playerFrame = player.frame.bind(player);
  const clipL: number[] = [];
  player.frame = (...args: unknown[]) => { const q = wrist.quaternion.clone(), l = wristL.quaternion.clone(); const out = playerFrame(...args); const st = player.getState(); wav = st.active && st.weight > 0 ? q.angleTo(wrist.quaternion) * DEG : 0; clipL[f - 1] = st.active && st.weight > 0 ? l.angleTo(wristL.quaternion) * DEG : 0; act = wav > 0 ? st.id ?? null : null; return out; };
  const R = 'reply-full', R2 = 'reply-next';
  const cue = (id = 'cue-wave', turn = R): HerActionCue => ({ id, action, at: Math.floor(clock), expiresAt: Math.floor(clock) + 8000, ...(c.waveTurn !== false && gate ? { turn } : {}) });
  const send = async (asked?: HerActionCue) => { const run = her.motions.motions.playHerAction(asked ?? cue()); if (!c.loadFrames) await run; await bytes.settle(); };
  const closePhase: (string | null)[] = [];
  const frames: TurnHandsFrame[] = [], step = 1 / c.fps, total = Math.round((REPLY_AT_S + (c.seconds ?? 5)) * c.fps);
  try {
    const replyFrame = Math.round(REPLY_AT_S * c.fps), waveFrame = c.waveFrame ?? (c.waveAt === null ? -1 : replyFrame + Math.round(c.waveAt * c.fps));
    const n = c.next, nextWave = n && n.waveAfter != null ? n.frame + Math.round(n.waveAfter * c.fps) : -1;
    const say = (id: string, beat: 'hand-cheek' | 'v' | 'hug' | null | undefined, text: string) => {
      if (beat) link({ id, type: 'beats', text: '', speechBeats: { beats: [{ word: beat, at: 0 }] } } as unknown as UnboundBubble);
      if (c.point && id === R) link({ id, type: 'beats', text: '', speechBeats: { beats: [{ word: 'point', at: c.point.at ?? 0, goTo: { percent: c.point.percent, down: c.point.down } }] } } as unknown as UnboundBubble);
      link({ id, type: 'delta', text, rev: 1 } as UnboundBubble);
    };
    for (f = 1; f <= total; f++) {
      if (f === replyFrame) say(R, c.beat, c.text ?? '你好呀，今天我们一起走走吧。');
      if (n && f === n.frame) { if (n.done !== false) link({ id: R, type: 'done', text: '' } as UnboundBubble); say(R2, n.beat, n.text ?? '好呀，我们走吧。'); }
      if (f === c.doneFrame) link({ id: R, type: 'done', text: '' } as UnboundBubble);
      if (f === c.lateOld) link({ id: R, type: 'delta', text: '还有一句。', rev: 2 } as UnboundBubble);
      if (f === c.errorFrame) link({ id: R, type: 'error', text: '' } as UnboundBubble);
      if (f === waveFrame) await send();
      if (f === nextWave) await send(cue('cue-wave-b', R2));
      for (const l of loading.filter(l => l.at <= f)) { loading.splice(loading.indexOf(l), 1); l.r(); await bytes.settle(); }
      await c.watch?.({ f, her, mood, send, clock, link });
      wav = arm = 0; wrote = false; act = null;
      const long = c.longFrame && f === c.longFrame.frame ? c.longFrame : c.longFrames?.find(l => l.frame === f);
      const frozen = !!c.freeze && f >= c.freeze.from && f <= c.freeze.to;
      clock += 1000 * (long ? long.ms / 1000 : step);
      for (const t of due.filter(t => t.at <= clock)) { due.splice(due.indexOf(t), 1); t.run(); }
      const dt = frozen ? 0 : long ? long.ms / 1000 : step;
      const owners = her.wrap(idle.wrap(figure)), lensWorld = { lens: LENS, home: { x: HOME.xM, z: -HOME.depthM } } as never;
      director.frame(dt, lensWorld, owners);
      speechGate.poll();
      if (beats.frame(dt, LENS as never, { x: HOME.xM, z: -HOME.depthM }, owners, !director.active && speechGate.holding === 0 && f !== c.blockFrame, her.beatGates())) figure.place(HOME as never);
      const faced = her.frame(dt, idle.wrap(figure), { shown: true, adjusting: director.active, voiced: false, speaking: wordsAt > 0, walking: figure.walking, pulled: false, breath: 0.5, pointer: null });
      idle.frame(dt, idleWanted({ performing: director.active || speech.active || beats.active || faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }), 1);
      figure.frame(dt);
      her.afterBody(dt);
      await bytes.settle();
      mesh.updateMatrixWorld(true);
      const pose: number[] = [];
      for (const bone of mesh.skeleton.bones) pose.push(bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w);
      frames.push({ f, wav, arm, wrote, wrist: wrist.getWorldPosition(new Vector3()).multiplyScalar(MM_PER_UNIT), pose, armRot: armBones.map(b => b.getWorldQuaternion(new Quaternion())),
        palm: wrist.getWorldQuaternion(new Quaternion()), drawn: figure.hands.active, act });
      closePhase.push((beats as unknown as { close: { phase: string } | null }).close?.phase ?? null);
    }
  } finally { bytes.restore(); her.dispose(); figure.dispose(); fixture.close(); }
  const waveFrom = frames.find(x => x.wav > 0)?.f ?? 0;
  return { beats: [...beats.played], frames, reports, beatAccepted: null, dropped: gate ? her.turnHands.dropped.map(({ side, pose }) => ({ side, pose })) : [], waveFrom, wordsAt, requested, armL: frames.map((_, i) => armL[i] ?? 0), closePhase, clipL: frames.map((_, i) => clipL[i] ?? 0) };
}
