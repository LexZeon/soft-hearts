// 「测试：待机定格」 holds her whole stance (docs/claude/2026-12-08-vrm-real-shots.md 「待机定格：整个站定」): the window's real Gene frame loop
// as the stage runs it (IdleHold → WindowLiveliness → WindowBody → figure; her own small things through WindowArbiter with the stage's
// suppression rule; one of her actions through WindowMotions), one script in, per-frame head and upper-body numbers out.
import { Quaternion, Scene, Vector3 } from 'three';
import catalog from '../../shared/actions/motion-catalog.json';
import { BEHAVIOR_RECIPES, BODY_START_AGE_MS, type BodyMotionCue, type BodyMotionPlan } from '../../shared/actions';
import { HER_ACTION_CUE_MS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionCue, type HerActionId } from '../../shared/actions/her-actions';
import { loadLivelinessForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { IdleHold } from '../../src/unbound/motion/unbound-idle';
import { WindowArbiter } from '../../src/unbound/window-mode/window-arbiter';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { NO_MOTION_BLOCKS, slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { WindowMotions, type WindowMotionEnv } from '../../src/unbound/window-mode/window-motions';
import { ownLifeSuppressed, stillEnv } from '../../src/unbound/window-mode/window-stand-still';
import type { WindowStageHost } from '../../src/unbound/window-mode/host-ports';
import { ownMotionHolds } from '../../src/unbound/window-mode/window-head-rhythm';
import { card, faceView } from './window-face-fixture';
import { WINDOW, windowGene } from './unbound-window';
import { standClip } from './unbound-gene';
import { catalogMotionFile } from './frame-stats';
import { settledVmdBytes } from './settled-vmd';

export interface StillScript {
  /** 待机定格 asked at this time (s), let go at `releaseAt`; developer mode on unless `developer` is false. */
  holdAt?: number; releaseAt?: number; developer?: boolean;
  /** One of her actions (a test command's) at this time. */
  action?: { at: number; id: HerActionId };
  /** false: the idle is held but the rest of her stance is not (what 待机定格 did before the whole stance was held; the "before" numbers). */
  layers?: boolean;
  /** C-493: the host issues her an automatic body motion (the 100style neutral idle, strength 0.2) at each of these times (s). */
  body?: readonly number[];
  /** C-493: a chat gesture is granted with her mood view at each of these times (s). */
  gesture?: readonly number[];
  /** C-493: 「看鼠标」 on, the cursor where this says at each time (s); absent: off, the cursor in the middle. */
  pointer?: (t: number) => { x: number; y: number };
}
export interface StillFrame {
  t: number;
  /** Her head bone and upper body in the world (mm), the head's world turn. */
  head: Vector3; upper: Vector3; headTurn: Quaternion;
  still: number;
  /** One of her actions is playing (the clip's own state). */
  acting: boolean;
  /** The arbiter's overlay this frame (its weight shift). */
  ownLateral: number;
  /** The tracked bones' world turns (R29's step and unexpected step). */
  turns: Quaternion[];
  /** C-493: an automatic body motion, a chat gesture, the hand-back bridge showing; the body player's last reason. */
  body: boolean; chat: boolean; bridge: boolean; /** Her talk move was let go and is running down by itself (no bridge). */ leaving: boolean; bodyReason: string;
  /** C-493: the playing stand's weight and the gait's standing-shift knob (both exactly 1 when nothing is held), 待机定格 holding them. */
  poseWeight: number | null; standShift: number; stanceHeld: boolean;
  /** C-493: the canvas readout of the hold this frame (IdleHold.readoutStill, what the real-shots tool polls). */
  readout: ReturnType<IdleHold['readoutStill']>;
}

export async function stillRun(fps: number, seconds: number, script: StillScript, options: { seed: number; idleSeed: number; character: string }) {
  const bytes = settledVmdBytes(url => {
    const match = /^mmd-asset:\/\/([abd])[abd]{31}\/(.+)\.vmd$/.exec(url), pack = match ? { a: BEHAVIOR_RECIPES['idle.neutral'].packId, b: 'genea-2022-gestures', d: HER_ACTION_PACK }[match[1] as 'a' | 'b' | 'd'] : '';
    return match ? catalogMotionFile(pack, match[2]) : new URL(url);
  });
  const g = await windowGene(options.seed, options.idleSeed), mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true });
  const actionCues = new Map<string, HerActionCue>();
  const host: WindowStageHost = { isBehaviorModelSupported: async () => true,
    resolveChatGesture: async cueId => {
      const entry = catalog.packs.find(p => p.id === 'genea-2022-gestures')!.motions.find(m => m.id === 'speaking-gesture-2')!;
      return { cueId, intent: 'explain', packId: 'genea-2022-gestures', motionId: 'speaking-gesture-2', sha256: entry.sha256, durationMs: entry.durationFrames / 30 * 1000,
        url: `mmd-asset://${'b'.repeat(32)}/speaking-gesture-2.vmd` };
    },
    resolveHerAction: async cueId => {
      const live = actionCues.get(cueId)!;
      return { cueId, action: live.action, packId: HER_ACTION_PACK, motionId: live.action, sha256: HER_ACTION_SPECS[live.action].sha256,
        durationMs: HER_ACTION_SPECS[live.action].durationFrames / 30 * 1000, url: `mmd-asset://${'d'.repeat(32)}/${live.action}.vmd` };
    },
    // The host answers an observation with the plan it has now (the one it pushed with the view).
    reportHerAction: async () => {}, getBehaviorBodyPlan: async () => view.body ?? ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }) as BodyMotionPlan,
    resolveBehaviorBody: async cueId => {
      const recipe = BEHAVIOR_RECIPES['idle.neutral'];
      return { cueId, recipeId: 'idle.neutral', packId: recipe.packId, motionId: recipe.motionId, sha256: recipe.sha256, maskId: recipe.mask, durationMs: recipe.durationMs,
        url: `mmd-asset://${'a'.repeat(32)}/${recipe.motionId}.vmd` } as never;
    }, resolveBehaviorMotion: async () => { throw Error('none'); }, resolveHerLifeMotion: async () => { throw Error('none'); } };
  g.figure.setClips({ pose: await standClip(mesh), gesture: null, expression: null }, false); // the bundled card's default stand (a 4 s loop of a slight sway)
  const rig = windowFaceRig(mesh, profile, true, g.figure.head), face = new WindowFace();
  face.attach(rig); g.body.bindFace(slotBindings(rig, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
  let s = options.seed * 31 + 5; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), scene = new Scene();
  scene.add(mesh);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  lively.headRhythm.set('mid'); // a channel that is not stable: the rhythm is on (shared/foundation/channel-defaults.ts)
  let view = { ...faceView({ primary: 'calm', companion: null, characterId: options.character }), developerMode: script.developer !== false };
  let clock = 1_000_000 + options.seed * 7_919; const now = () => clock;
  let beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: now, random, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => g.body.idle.quickBusy });
  arbiter.situation({ shown: true, typing: false, waiting: false, speaking: false, playing: false, view }); arbiter.start();
  const hold = new IdleHold();
  hold.attach(g.body.idle);
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false,
    view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const motions = new WindowMotions(host, () => env, now);
  motions.attach({ figure: g.figure, mesh, reviewed: true, retarget: null, transform: undefined, profile, standard: false });
  motions.setMood(view);
  const bone = (name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
  const upper = bone('上半身2'), headBone = g.figure.head!, perMm = g.figure.heightUnits / g.figure.heightM / 1000;
  const frames: StillFrame[] = [];
  try {
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0, at = (when: number | undefined) => when !== undefined && i === Math.round(when * fps);
      clock += dt * 1000;
      if (Math.floor((clock - dt * 1000) / 1000) !== Math.floor(clock / 1000)) beat?.(); // the arbiter's one-second beat
      if (at(script.holdAt)) hold.set(true, view.developerMode === true);
      if (at(script.releaseAt)) hold.set(false, true);
      if (script.action && at(script.action.at)) {
        const cue: HerActionCue = { id: `still${i}`, action: script.action.id, at: now(), expiresAt: now() + HER_ACTION_CUE_MS };
        actionCues.set(cue.id, cue); void motions.playHerAction(cue);
      }
      for (const when of script.body ?? []) if (at(when)) { // the host's idle plan with a cue now (window-motions.ts: BodyMotionController)
        const recipe = BEHAVIOR_RECIPES['idle.neutral'];
        const cue: BodyMotionCue = { id: `stillbody${i}`, token: view.token, recipeId: 'idle.neutral', at: now(), expiresAt: now() + recipe.durationMs + BODY_START_AGE_MS,
          durationMs: recipe.durationMs, strength: 0.2 };
        view = { ...view, body: { mode: 'idle-scheduler', reason: 'idle-issued', observationEpoch: 'still-epoch', cue } as BodyMotionPlan }; env.view = view; motions.setMood(view);
      }
      for (const when of script.gesture ?? []) {
        if (at(when)) view = { ...view, gesture: { id: `stillg${i}`, at: now(), expiresAt: now() + 60_000, intent: 'explain', strength: 0.55, reason: 'test' } };
        else if (at(when + 3)) view = { ...view, gesture: null }; // the reply is over: the grant leaves the view
        else continue;
        env.view = view; motions.setMood(view);
      }
      // The stage's motion environment (window-stage-env.ts): 待机定格's state, as its gates read it.
      if (script.layers !== false) Object.assign(env, stillEnv(hold));
      face.setMood(view);
      motions.frame();
      // The stage's own frame (window-stage.ts tick): her own small things, then her liveliness with the stand-still weight.
      const layers = script.layers !== false;
      const ownLife = arbiter.frame(dt, { sense: null, heightM: g.figure.heightM }, ownLifeSuppressed({ asleep: lively.lastSleep?.performing === true, pulled: false, adjusting: false, still: layers && hold.still }));
      const weight = hold.frame(dt), still = layers ? weight : 0;
      lively.frame(dt, g.body, face, { view, rig, env: { shown: true, adjusting: false, voiced: false, speaking: false, armsHeld: false }, pointer: script.pointer?.(t) ?? { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 },
        follow: !!script.pointer, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera: g.camera, lift: g.figure.floorUnits,
        width: WINDOW.width, height: WINDOW.height, scene, ownLife, performing: ownMotionHolds(motions, false), still });
      motions.afterBody(dt);
      mesh.updateMatrixWorld(true);
      frames.push({ t, head: headBone.getWorldPosition(new Vector3()).divideScalar(perMm), upper: upper.getWorldPosition(new Vector3()).divideScalar(perMm),
        headTurn: headBone.getWorldQuaternion(new Quaternion()), still, acting: motions.clips?.action.active === true, ownLateral: ownLife.lateral, turns: g.rotations(),
        body: (motions.clips?.bodyTracks().length ?? 0) > 0, chat: motions.clips?.chat.getState().active === true, bridge: motions.clips?.bridging === true, leaving: motions.clips?.chat.getState().phase === 'fading',
        bodyReason: motions.clips?.body?.getState().reason ?? '', poseWeight: g.figure.stanceHold.pose, standShift: g.figure.stanceHold.standShift, stanceHeld: lively.stanceHolding,
        readout: hold.readoutStill() });
      await bytes.settle();
    }
  } finally { bytes.restore(); motions.dispose(); arbiter.halt(); g.close(); }
  const span = (from: number, to: number) => frames.slice(Math.round(from * fps), Math.round(to * fps) + 1);
  return { frames, span, hold };
}
export type StillRun = Awaited<ReturnType<typeof stillRun>>;

/** The largest distance (mm) between two frames' head and upper body, and the largest difference of their head's or any tracked bone's turn (deg; arms too). */
export function apart(a: StillFrame, b: StillFrame): { mm: number; deg: number } {
  const turn = Math.max(a.headTurn.angleTo(b.headTurn), ...a.turns.map((q, i) => q.angleTo(b.turns[i])));
  return { mm: Math.max(a.head.distanceTo(b.head), a.upper.distanceTo(b.upper)), deg: turn * 180 / Math.PI };
}
/** Over a span: how far the head and upper body wander from the span's first frame (mm, deg). */
export function wander(frames: readonly StillFrame[]): { mm: number; deg: number } {
  let mm = 0, deg = 0;
  for (const f of frames) { const d = apart(f, frames[0]); mm = Math.max(mm, d.mm); deg = Math.max(deg, d.deg); }
  return { mm, deg };
}
