/**
 * One wrist, one owner (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1734, T-1736): the small window's real frame loop with her
 * reply's hand beat (边说边演: a hand at her cheek, a V) and her own action (the bundled hello-wave) asked in the same reply. Real pieces in
 * the stage's order: WindowMotions.frame → WindowFace.frame (the beats, then the stage's hand gate) → WindowBody.frame (her clip layer, then
 * the arm reach) → WindowMotions.afterBody; a fake clock, the bundled public Gene (or Mumi, the synthetic-free One VRM for the beat).
 *
 * Read per frame: the clip's own change of her right wrist (local angle, °) and the arm reach's (local angle, °) as each layer wrote it,
 * whether the reach wrote a positive right-hand request (receipts.wrote), and the wrist's final world point (mm, 80 mm per model unit,
 * T-1734's scale). `turn`: both asks carry the same reply (the stage then sequences them); absent: as an older app sent them (no turn).
 */
import { Quaternion, Vector3, type Bone } from 'three';
import { HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionCue, type HerActionOutcome } from '../../shared/actions/her-actions';
import { StageModelProfile } from '../../src/stage/model-profile';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { NO_MOTION_BLOCKS, slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../../src/unbound/window-mode/host-ports';
import { WindowMotions, type WindowMotionEnv } from '../../src/unbound/window-mode/window-motions';
import { catalogMotionFile } from './frame-stats';
import { MUMI_PMX, ONE_VRM } from './pout-talk-run';
import { windowVrm } from './unbound-vrm';
import { readFile } from 'node:fs/promises';
import { settledVmdBytes } from './settled-vmd';
import { geneFigure, type GeneEdit } from './unbound-gene';
import { shippedIdle } from './unbound-idle-stream';
import { faceView } from './window-face-fixture';
import { surprises } from './unbound-window';
import type { MoodView } from '../../shared/mood';

/** A fake rig's hidden bone: its name with this in front (no model reads it as the part it was). */
export const FAKE_RIG_PREFIX = 'hidden_';
/** 80 mm per model unit (Codex T-1734's scale). */
export const MM_PER_UNIT = 80;
const DEG = 180 / Math.PI;

export interface TurnHandsCase {
  model?: 'Gene' | 'Mumi' | 'One';
  fps: 120 | 60 | 30;
  /** Her reply's hand beat at t = 0 (null: none). 'hug': the hug where she stands (only with `closeMoments`; off, the window plays nothing for it). */
  beat: 'hand-cheek' | 'v' | 'hug' | null;
  /** Round 3D (Codex T-1960): the window's kiss / hug switched on in memory only (WindowBeats.closeMoments; the shipped knob stays off). */
  closeMoments?: boolean;
  /** When her action's cue arrives (s; 0: with the beat, before the first frame). null: none. */
  waveAt: number | null;
  /** The reply both carry; absent on either: that ask carries none (independent, or an older app). */
  beatTurn?: string;
  waveTurn?: string;
  /** T-790 as the stage hands it in (window-listening.ts): her action's clock stops from frame `from` until frame `until` (not included). */
  held?: { from: number; until: number };
  /** How long to run (s). */
  seconds?: number;
  /** The scope the wave cue arrives in, if not the beat's (a new conversation token: the stage's own generation). */
  waveScopeToken?: string;
  /** false: the stage without its hand gate, and the cue without its reply (the app before one wrist, one owner). */
  gate?: boolean;
  /** The cue's life (ms; default HER_ACTION_CUE_MS): a short one leaves no time to wait. */
  cueLifeMs?: number;
  /** A new reply begins at this time (s): the stage releases the old reply's beats as a new reply does (the wave then names `waveTurn`). */
  newReplyAt?: number;
  /** A second hand beat of the same reply at this frame (Codex T-1769: a V after the cheek; T-1774: the cheek again). */
  beat2?: { word: 'hand-cheek' | 'v'; frame: number };
  /** The host answers each request for the wave's clip this many frames later (Codex T-1778: a slow load; 0 or unset: at once). */
  loadFrames?: number;
  /** Gene with her parsed bones changed first (a model-general fake rig: a hand without fingers, a body with one arm). */
  edit?: GeneEdit;
  /**
   * Third round (Codex T-1822): a newer reply begins at `at` s (the window's chat start names it: WindowStageFace.speechBeatsRelease('new',
   * turn)), with its own hand beat `beatAfter` s later and its own wave `waveAfter` s later (cue 'cue-wave-b'). A `waveAt` past `at` is the
   * older reply's cue arriving late.
   */
  next?: { at: number; turn: string; beat?: 'hand-cheek' | 'v' | null; beatAfter?: number; waveAfter?: number | null };
  /** Called before each frame's step (and once after the last), with the stage's own parts: a touch, a hidden window, another model, who holds a hand. */
  watch?: (at: { f: number; motions: WindowMotions; env: WindowMotionEnv; wav: number; attach(): void }) => void;
  /** Finger ownership round 4 (Codex T-1952, T-1956): at this frame another model is asked for: her beats let go as WindowStageFace.leaveModel(true) does. */
  leaveAt?: number;
  /** Codex T-1957, T-1958: your 能做手势 switch turned off for this model (her card in use says so, as the host's broadcast sets it). */
  gestureOff?: boolean;
  /**
   * Round 3D (Codex T-1962): her view names its conversation ('conv-1'; the reply `waveTurn` begins in it as the window's chat start begins
   * it), and at frame `frame` the scope changes:
   *  - 'user': the user starts a new conversation from the chat window (新对话: its chat is cleared, so her beats are cancelled at once:
   *    WindowStageFace.speechBeatsRelease('cancelled')), and the host's view naming the new conversation comes `viewLag` frames later
   *    (default 2: after the archive is sealed);
   *  - 'direct': the companion's newConversation called directly (nothing in the window is cleared): only the host's view naming the new
   *    conversation, at `frame`;
   *  - 'character': another character (her view's character and token change; the control);
   *  - 'reply': a new reply begins in the same conversation (the control).
   * `atLoad`: the change comes in frame `frame` after the wave's clip came back and before her frame (between loaded and the first write).
   */
  scope?: { frame: number; via: 'user' | 'direct' | 'character' | 'reply'; viewLag?: number; atLoad?: boolean };
}
export interface TurnHandsFrame {
  f: number;
  /** The clip's change of her right wrist this frame (°, local). */
  wav: number;
  /** The arm reach's change of her right wrist this frame (°, local). */
  arm: number;
  /** The arm reach wrote a positive right-hand request this frame. */
  wrote: boolean;
  /** The same for her left hand (finger ownership round 4: a hand beat goes to the free hand). */
  wroteLeft?: boolean;
  /** Her right wrist, world (mm). */
  wrist: Vector3;
  /** Every bone's local rotation, flat (the bit-identity digest). */
  pose: number[];
  /** Her right arm's bones (shoulder joint, elbow, wrist), world rotations: the R29c unexpected step reads these. */
  armRot: Quaternion[];
  /** Her right hand's world rotation (the palm's direction, Codex T-1767). */
  palm: Quaternion;
  /** The arm layer draws a hand after this frame (figure.hands.active). */
  drawn: boolean;
  /** The cue whose clip wrote her right wrist this frame (null: none). */
  act: string | null;
  /** Her left wrist as `arm` and `wav` read the right one (°, local; round 3D, Codex T-1960). */
  armL?: number; wavL?: number;
}
export interface TurnHandsRun {
  frames: TurnHandsFrame[]; reports: (HerActionOutcome & { f: number })[]; beatAccepted: boolean | null;
  /** The beat hands the stage left out (window-turn-hands.ts), and the frame the wave's clip first wrote (0: never). */
  dropped: { side: string; pose: string }[]; waveFrom: number;
  /** The frames the stage asked the host for a cue's clip (third round: a newer reply between this and the first write withdraws it). */
  requested?: { f: number; cueId: string }[];
  /** Hand requests the arm layer received with a pose (either hand, every frame counted): Codex T-1958's "no hand request at all". */
  handAsks?: number;
}

/** Same frame, both layers changed her right wrist while the reach was carrying a request (T-1734's "同时写入"). */
export const sharedWrites = (run: TurnHandsRun) => run.frames.filter(x => x.wrote && x.wav > 0).length;
/** Frames where both layers changed her right wrist at all (the reach easing out counted). */
export const bothLayers = (run: TurnHandsRun) => run.frames.filter(x => x.arm > 0 && x.wav > 0).length;
/** The wrist's speed per frame (mm/s). */
export const wristSpeeds = (run: TurnHandsRun, fps: number) => run.frames.slice(1).map((x, i) => x.wrist.distanceTo(run.frames[i].wrist) * fps);
/** The largest change of the wrist's speed from one frame to the next (mm/s), the point's "unexpected step". */
export const wristJerk = (run: TurnHandsRun, fps: number) => { const v = run.frames.slice(1).map((x, i) => x.wrist.clone().sub(run.frames[i].wrist).multiplyScalar(fps)); return Math.max(0, ...v.slice(1).map((x, i) => x.distanceTo(v[i]))); };
/** R29c: the largest unexpected step of her right arm's bones over the run (°; tests/helpers/unbound-window.ts surprises). */
export const armSurprise = (run: TurnHandsRun) => Math.max(0, ...surprises(run.frames.map(x => x.armRot)).perFrame);
/** The distance of two runs' wrists at a frame (mm). */
export const wristApart = (a: TurnHandsRun, b: TurnHandsRun, f: number) => a.frames[f - 1].wrist.distanceTo(b.frames[f - 1].wrist);
/**
 * Codex T-1767: the wave's first swing against the wave alone, the two aligned on each one's first written frame: over the first `seconds`
 * the largest wrist distance (mm) and palm direction difference (°). (A run's own idle phase differs by the wait: the alone run is a run of
 * the wave started at the same moment, so this reads what the earlier motion left in the swing.)
 */
export function firstSwing(run: TurnHandsRun, alone: TurnHandsRun, fps: number, seconds = 0.6): { mm: number; deg: number } {
  let mm = 0, deg = 0;
  if (!run.waveFrom || !alone.waveFrom) return { mm: NaN, deg: NaN };
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const a = run.frames[run.waveFrom - 1 + i], b = alone.frames[alone.waveFrom - 1 + i];
    if (!a || !b) break;
    mm = Math.max(mm, a.wrist.distanceTo(b.wrist)); deg = Math.max(deg, a.palm.angleTo(b.palm) * DEG);
  }
  return { mm, deg };
}

export async function turnHandsRun(c: TurnHandsCase): Promise<TurnHandsRun> {
  const reviewed = c.model === undefined || c.model === 'Gene', subject = await subjectOf(c.model ?? 'Gene', c.edit), { figure, body, mesh } = subject;
  const profile = subject.standard ? null : new StageModelProfile(mesh, { reviewed });
  const rig = windowFaceRig(mesh, profile, reviewed, figure.head, subject.standard ?? undefined), face = new WindowFace();
  const view: MoodView = c.scope ? { ...faceView({ primary: 'calm', companion: null }), conversation: 'conv-1' } : faceView({ primary: 'calm', companion: null });
  face.attach(rig); face.setMood(view); body.bindFace(slotBindings(rig, face.blushMorph()));
  const derived = face.capabilities();
  if (c.gestureOff && derived) face.setCard({ ...derived, gesture: { ...derived.gesture, choice: 'off', enabled: false } });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const action = 'hello-wave' as const, spec = HER_ACTION_SPECS[action];
  const reports: TurnHandsRun['reports'] = [], loading: { at: number; r: () => void }[] = [], requested: { f: number; cueId: string }[] = [];
  let f = 0;
  const host: WindowStageHost = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async cueId => { requested.push({ f, cueId }); if (c.loadFrames) await new Promise<void>(r => loading.push({ at: f + c.loadFrames!, r })); return { cueId, action, motionId: action, packId: HER_ACTION_PACK, sha256: spec.sha256, durationMs: spec.durationFrames / 30 * 1000,
      url: 'mmd-asset://' + 'd'.repeat(32) + '/' + action + '.vmd' }; },
    reportHerAction: async result => { reports.push({ ...result, f }); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw Error('unused'); }, resolveBehaviorMotion: async () => { throw Error('unused'); },
    resolveHerLifeMotion: async () => { throw Error('unused'); }, resolveChatGesture: async () => { throw Error('unused'); },
  };
  const bytes = settledVmdBytes(url => url.endsWith('/' + action + '.vmd') ? catalogMotionFile(HER_ACTION_PACK, action) : new URL(url));
  let clock = 10_000;
  const motions = new WindowMotions(host, () => env, () => clock);
  const stage = wireStage(face, motions, c.gate !== false);
  // A fake rig hides a bone by renaming it (FAKE_RIG_PREFIX): it is still read here, where it moves.
  const named = (name: string) => mesh.skeleton.bones.find(b => b.name === name || b.name === FAKE_RIG_PREFIX + name)!;
  const wrist = named('右手首'), wristL = named('左手首'), armBones = ['右腕', '右ひじ', '右手首'].map(named);
  const reach = (figure as unknown as { reach: { apply(r: (b: Bone) => void): void; receipts: { wrote(hand: string, pose: unknown): unknown } } }).reach;
  let wav = 0, arm = 0, wavL = 0, armL = 0, wrote = false, wroteLeft = false, act: string | null = null;
  const armApply = reach.apply.bind(reach), ack = reach.receipts.wrote.bind(reach.receipts);
  reach.apply = remember => { const q = wrist.quaternion.clone(), l = wristL.quaternion.clone(); armApply(remember); arm = q.angleTo(wrist.quaternion) * DEG; armL = l.angleTo(wristL.quaternion) * DEG; };
  let handAsks = 0;
  const receipts = reach.receipts as unknown as { request(hand: string, pose: unknown, ...rest: unknown[]): unknown }, asks = receipts.request.bind(receipts);
  receipts.request = (hand, pose, ...rest) => { if (pose) handAsks++; return asks(hand, pose, ...rest); };
  reach.receipts.wrote = (hand, pose) => { if (hand === 'right') wrote = true; if (hand === 'left') wroteLeft = true; return ack(hand, pose); };
  const frames: TurnHandsFrame[] = [];
  const dt = 1 / c.fps, total = Math.round((c.seconds ?? 3.4) * c.fps);
  const cue = (id = 'cue-wave', turn = c.waveTurn): HerActionCue & { turn?: string } => ({ id, action, at: Math.floor(clock), expiresAt: Math.floor(clock) + (c.cueLifeMs ?? 8000), ...(turn && c.gate !== false ? { turn } : {}) });
  let beatAccepted: boolean | null = null;
  try {
    const attach = () => motions.attach({ mesh, figure, profile, reviewed, standard: !!subject.standard, retarget: null, transform: subject.standard?.transform });
    attach();
    motions.setMood(view);
    let hooked = false;
    const hook = () => {
      const player = motions.clips?.action as unknown as { frame(...a: unknown[]): unknown; getState(): { active: boolean; weight: number; id?: string | null } } | undefined;
      if (hooked || !player) return;
      hooked = true;
      const apply = player.frame.bind(player);
      // Only while the action is drawn (the player's own restore of an empty frame moves nothing of it).
      player.frame = (...args: unknown[]) => { const q = wrist.quaternion.clone(), l = wristL.quaternion.clone(); const out = apply(...args); const st = player.getState(); wav = st.active && st.weight > 0 ? q.angleTo(wrist.quaternion) * DEG : 0; wavL = st.active && st.weight > 0 ? l.angleTo(wristL.quaternion) * DEG : 0; act = wav > 0 ? st.id ?? null : null; return out; };
    };
    hook();
    if (c.next && c.beatTurn) motions.speechBeatsReleased('new', c.beatTurn); // the first reply begins as the window's chat start begins it
    if (c.scope && c.waveTurn) motions.speechBeatsReleased('new', c.waveTurn); // round 3D: so does the reply whose wave is asked
    const sc = c.scope, lag = sc?.via === 'user' ? sc.viewLag ?? 2 : 0;
    const moveView = (next: MoodView) => { env.view = next; motions.setMood(next); face.setMood(next); };
    const scopeNow = () => {
      if (sc!.via === 'user') { motions.speechBeatsReleased('cancelled'); face.speechBeatsRelease('cancelled'); if (!lag) moveView({ ...view, revision: view.revision + 1, conversation: 'conv-2' }); } // as WindowStageFace.speechBeatsRelease('cancelled')
      else if (sc!.via === 'direct') moveView({ ...view, revision: view.revision + 1, conversation: 'conv-2' });
      else if (sc!.via === 'character') moveView({ ...faceView({ primary: 'calm', companion: null, characterId: 'someone-else', token: 'her-token' }), conversation: 'conv-other' });
      else { motions.speechBeatsReleased('new', 'reply-later'); face.speechBeatsRelease('new'); }
    };
    if (c.closeMoments) (face as unknown as { beats: { closeMoments: boolean } }).beats.closeMoments = true; // in memory only (round 3D, Codex T-1960)
    if (c.beat) beatAccepted = stage.speechBeat(c.beat, c.beatTurn);
    const send = async (asked0?: HerActionCue) => {
      if (!asked0 && c.waveScopeToken) { const next = faceView({ primary: 'calm', companion: null, token: c.waveScopeToken }); env.view = next; motions.setMood(next); face.setMood(next); }
      const asked = motions.playHerAction(asked0 ?? cue());
      if (!c.loadFrames) await asked; // a slow load answers on a later frame of this loop
      await bytes.settle();
    };
    if (c.waveAt === 0) await send();
    const waveFrame = c.waveAt && c.waveAt > 0 ? Math.round(c.waveAt * c.fps) : -1, newFrame = c.newReplyAt ? Math.round(c.newReplyAt * c.fps) : -1;
    const n = c.next, nextFrame = n ? Math.round(n.at * c.fps) : -1, nextBeat = n?.beat ? nextFrame + Math.round((n.beatAfter ?? 0) * c.fps) : -1;
    const nextWave = n && n.waveAfter != null ? nextFrame + Math.round(n.waveAfter * c.fps) : -1;
    for (f = 1; f <= total; f++) {
      if (f === newFrame) { motions.speechBeatsReleased('new'); face.speechBeatsRelease('new'); } // as WindowStageFace.speechBeatsRelease('new')
      if (f === nextFrame) { motions.speechBeatsReleased('new', n!.turn); face.speechBeatsRelease('new'); } // as WindowStageFace.speechBeatsRelease('new', turn)
      if (f === nextBeat) stage.speechBeat(n!.beat!, n!.turn);
      if (f === nextWave) await send(cue('cue-wave-b', n!.turn));
      if (f === waveFrame) await send();
      if (c.beat2 && f === c.beat2.frame) stage.speechBeat(c.beat2.word, c.beatTurn);
      if (f === c.leaveAt) face.beats.release(); // as WindowStageFace.leaveModel(true): another model was asked for
      if (sc && f === sc.frame && !sc.atLoad) scopeNow();
      for (const l of loading.filter(l => l.at <= f)) { loading.splice(loading.indexOf(l), 1); l.r(); await bytes.settle(); }
      if (sc && f === sc.frame && sc.atLoad) scopeNow(); // the clip came back (the player may have taken it); her next frame has not run
      if (sc?.via === 'user' && lag > 0 && f === sc.frame + lag) moveView({ ...view, revision: view.revision + 1, conversation: 'conv-2' }); // the host's view of the new conversation
      c.watch?.({ f, motions, env, wav, attach });
      wav = arm = wavL = armL = 0; wrote = false; wroteLeft = false; act = null;
      clock += 1000 * dt;
      if (c.held) motions.clips?.setActionClock(f >= c.held.from && f < c.held.until ? 0 : 1);
      motions.frame();
      const shown = face.frame(dt, { shown: true, adjusting: false, voiced: false, speaking: false });
      body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false, face: shown });
      motions.afterBody(dt);
      await bytes.settle();
      mesh.updateMatrixWorld(true);
      const pose: number[] = [];
      for (const bone of mesh.skeleton.bones) pose.push(bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w);
      frames.push({ f, wav, arm, wrote, wroteLeft, wrist: wrist.getWorldPosition(new Vector3()).multiplyScalar(MM_PER_UNIT), pose, armRot: armBones.map(b => b.getWorldQuaternion(new Quaternion())),
        palm: wrist.getWorldQuaternion(new Quaternion()), drawn: figure.hands.active, act, armL, wavL });
    }
  } finally { bytes.restore(); motions.dispose(); subject.close(); }
  const waveFrom = frames.find(x => x.wav > 0)?.f ?? 0;
  return { frames, reports, beatAccepted, handAsks, dropped: c.gate === false ? [] : motions.turnHands.dropped.map(({ side, pose }) => ({ side, pose })), waveFrom, requested };
}

/** Her body in the window: Gene and Mumi (PMX) as the window loads them, One (the bundled VRM) on the standard body. */
async function subjectOf(model: 'Gene' | 'Mumi' | 'One', edit?: GeneEdit) {
  if (model === 'One') {
    const w = await windowVrm(new Uint8Array(await readFile(ONE_VRM)));
    return { figure: w.figure, body: w.body, mesh: w.standard.mesh, standard: w.standard, close: () => w.close() };
  }
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, ...(model === 'Mumi' ? { modelPath: MUMI_PMX } : {}), ...(edit ? { edit } : {}) });
  const idle = await shippedIdle();
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  return { figure, body, mesh: fixture.mesh, standard: null, close: () => { body.dispose(); fixture.close(); } };
}

/**
 * The stage's two calls this run makes, as the window stage makes them (window-stage.ts sets the face's hand gate; WindowStageFace.speechBeat
 * tags an accepted beat with its reply). `gate: false`: the stage as it was before the hand gate (for the before-and-after numbers).
 */
function wireStage(face: WindowFace, motions: WindowMotions, gate = true): { speechBeat(word: string, turn?: string): boolean } {
  if (gate) face.handGate = hands => motions.turnHands.gate(hands);
  return {
    speechBeat: (word, turn) => {
      const played = face.speechBeat(word, true, false, false, gate ? motions.turnHands.holding : []); // as WindowStageFace.speechBeat (T-1810: a hand her action holds)
      if (gate) motions.turnHands.beat(turn, played); // as WindowStageFace.speechBeat
      return played;
    },
  };
}
