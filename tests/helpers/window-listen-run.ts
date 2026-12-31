/**
 * T-790 prototype 分级倾听 (docs/claude/2026-12-13-t790-graded-listening.md) in the real Gene frame loop, in the window stage's order
 * (window-stage.ts tick): the listening frame (its clock reaches the figure's mixer and her action's player) → her own life and the music
 * on `delta × rate` → her motions → her small things (WindowArbiter) with the listening laid over them → her liveliness and body.
 * A script gives cues, music, her action, an outside owner and a hidden gap by time; per frame out: the tracked bones' world turns, the
 * right wrist's place (mm), the listening frame, her action's and the dance's own clocks.
 * `model`: the public Gene (default, as the stage has it: reviewed), or the bundled Mumi (an MMD model through the motion retarget) or One (a
 * VRM through the standard body), each measured the way the window stage measures a model (window-model.ts measureWindowModel).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Box3, PerspectiveCamera, Quaternion, Scene, Vector3, type AnimationClip, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { parseVmdWith, type VmdDataTransform } from '../../src/foundation/vmd';
import { withKeyframeInterpolation } from '../../src/stage/keyframe-interpolation';
import { cameraBasis, framingCamera, framingTopBand } from '../../src/stage';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { measureWindowModel } from '../../src/unbound/window-mode/window-model';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { standardSleepBones } from '../../src/unbound/model/standard-face';
import type { GradedListeningKnobs } from '../../shared/behaviors/graded-listening/knobs';
import type { BodyMotionPlan } from '../../shared/actions';
import { HER_ACTION_CUE_MS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionCue, type HerActionId } from '../../shared/actions/her-actions';
import type { ListenCue, ListenFrame } from '../../shared/behaviors/graded-listening/interface';
import { loadLivelinessForEngine, loadMusicForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { WindowArbiter } from '../../src/unbound/window-mode/window-arbiter';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { NO_MOTION_BLOCKS, slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { WindowGames } from '../../src/unbound/window-mode/window-games';
import { WindowListening, listenAnswering, listenBlocked } from '../../src/unbound/window-mode/window-listening';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { WindowMotions, loadLibraryClip, type WindowMotionEnv } from '../../src/unbound/window-mode/window-motions';
import { WindowOwnLife } from '../../src/unbound/window-mode/window-own-life';
import { ownLifeSuppressed } from '../../src/unbound/window-mode/window-stand-still';
import type { WindowStageHost } from '../../src/unbound/window-mode/host-ports';
import { card, faceView } from './window-face-fixture';
import { WINDOW, windowGene } from './unbound-window';
import { STAND_VMD, geneFigure, standClip, type GeneEdit } from './unbound-gene';
import { shippedIdle } from './unbound-idle-stream';
import { windowVrm } from './unbound-vrm';
import { TRACKED_BONES, catalogMotionFile } from './frame-stats';
import { settledVmdBytes } from './settled-vmd';
import { beatSong } from './window-music-run';
import { SpeechOwner } from '../../src/unbound/mouth';
import { EarTilt } from '../../src/unbound/window-mode/window-ear-tilt';
import type { EarCue } from '../../shared/voice';
import { NEUTRAL_HAND_STYLE } from '../../shared/behaviors/hands/knobs';

/** One of the bundled three, or a model file on this machine (a path ending in .vrm or .pmx: a development measure on somebody else's model). */
export type ListenModel = 'gene' | 'mumi' | 'one' | `${string}.vrm` | `${string}.pmx`;
export interface ListenScript {
  /** null: no listening module at all (today's stage); false: the module there, switched off; true: on. */
  listening: boolean | null;
  /** The body (default the public Gene). */
  model?: ListenModel;
  /** The listening's numbers (default GRADED_LISTENING_KNOBS): a before/after measure runs both. */
  knobs?: GradedListeningKnobs;
  /** Cues at these times (s). */
  cues?: readonly { at: number; cue: ListenCue }[];
  /** She is answering (her reply waits for its first word or her voice sounds) between these times (s). */
  answering?: readonly [number, number][];
  /** Her voice is about to speak (loading: synthesis, the device; WindowFaceEnv preparing) between these times (s): the stage counts it as answering (listenAnswering). */
  preparing?: readonly [number, number][];
  /** One of her actions at this time. */
  action?: { at: number; id: HerActionId };
  /** 和她一起听 on with a steady song from this time (she dances: alwaysDance). */
  music?: number;
  /** She chooses for herself whether she moves to it (一直跟着跳 off). */
  ownChoice?: boolean;
  /** Read the body as this frame shows it (millimetres per world unit: 1 / perMm). */
  each?(mesh: SkinnedMesh, t: number, perMm: number): void;
  /** An outside owner (a pull) has her body from this time. */
  blockedFrom?: number;
  /** The pull also reaches her liveliness (lively's `pulled`, as the stage passes it) from `blockedFrom`: the performance layer's owner. */
  pullReachesLayer?: boolean;
  /** No frame is drawn between these times (hidden): the loop skips them, the clock jumps. */
  hidden?: [number, number];
  /**
   * Her answer as her voice (the stage's own reading: the raw "she is speaking" held by the motion gates' SpeechOwner, a gap under 0.4 s is
   * one utterance); 'flicker': the raw flag also drops for 120 ms every 0.45 s, as streamed reading does. Absent: `answering` is fed as is
   * (a typed reply waiting for its first word and its words coming).
   */
  voice?: 'steady' | 'flicker';
  /** I-250: in a call she fell silent for you / goes on / was stopped, at these times (s). */
  ear?: readonly { at: number; cue: EarCue }[];
  /** Another owner in the games takes her arm at this time (window-games.ts, as the stage runs them): an offer (the snack) or her reach to hold your hand. */
  games?: { at: number; kind: 'give' | 'hold' };
  /** A picked head motion holds her head from this time (the stage's headPicked: lively.frame's `headPicked`, window-liveliness.ts headOwner). */
  headPickedFrom?: number;
}
export interface ListenRunFrame {
  t: number; turns: Quaternion[]; wrist: Vector3; listen: ListenFrame;
  /** Her action's own elapsed time (ms). */
  actionMs: number; actionActive: boolean;
  /** The music has her dancing (what the listening reads as absorbed). */
  dancing: boolean;
  /** The games hold her arm (an offer, a reach); the arm's own weight per side as the games design it (their own clock). */
  armsBusy: boolean; armWeight: { left: number; right: number };
  /** The performance layer's weight (0..1, eased) and the torso/head pitch goals it handed her body (rad). */
  layer: number; torsoPitch: number; headPitch: number;
  /** Early feature music-body: the beat she moves by and how much of her body is in it (null: off). */
  song: { beat: number; body: number; face: number } | null;
}

export async function listenRun(fps: number, seconds: number, script: ListenScript) {
  const bytes = settledVmdBytes(url => {
    const match = /^mmd-asset:\/\/([d])[d]{31}\/(.+)\.vmd$/.exec(url);
    return match ? catalogMotionFile(HER_ACTION_PACK, match[2]) : new URL(url);
  });
  const g = await listenBody(script.model ?? 'gene'), mesh = g.mesh, profile = g.profile;
  const actionCues = new Map<string, HerActionCue>();
  const host: WindowStageHost = { isBehaviorModelSupported: async () => true,
    resolveChatGesture: async () => { throw Error('none'); },
    resolveHerAction: async cueId => {
      const live = actionCues.get(cueId)!;
      return { cueId, action: live.action, packId: HER_ACTION_PACK, motionId: live.action, sha256: HER_ACTION_SPECS[live.action].sha256,
        durationMs: HER_ACTION_SPECS[live.action].durationFrames / 30 * 1000, url: `mmd-asset://${'d'.repeat(32)}/${live.action}.vmd` };
    },
    reportHerAction: async () => {}, getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }) as BodyMotionPlan,
    resolveBehaviorBody: async () => { throw Error('none'); }, resolveBehaviorMotion: async () => { throw Error('none'); }, resolveHerLifeMotion: async () => { throw Error('none'); } };
  g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false);
  const rig = windowFaceRig(mesh, g.standard ? null : profile, g.reviewed && !g.standard, g.figure.head, g.standard), face = new WindowFace();
  face.attach(rig); g.body.bindFace(slotBindings(rig, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
  let s = 41; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), scene = new Scene(), games = new WindowGames(scene, () => g.figure), speech = new SpeechOwner();
  let gamesStarted: boolean | null = null;
  scene.add(mesh);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  lively.sleep.attach({ mesh, profile: g.standard ? standardSleepBones(g.standard) : profile, baseY: 0, hasNeck: true });
  const view = { ...faceView({ primary: 'calm', companion: null, characterId: 'listen-test' }) };
  let clock = 1_000_000; const now = () => clock;
  let beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: now, random, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => g.body.idle.quickBusy });
  arbiter.situation({ shown: true, typing: false, waiting: false, speaking: false, playing: false, view }); arbiter.start();
  let env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false,
    view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const motions = new WindowMotions(host, () => env, now);
  motions.attach({ figure: g.figure, mesh, reviewed: g.reviewed, retarget: g.retarget, transform: g.transform, profile, standard: !!g.standard });
  motions.setMood(view);
  const own = new WindowOwnLife({ face: () => face.musicFace(), hasFace: () => face.hasSpeechFace, now, wall: now, danceStarts: () => motions.gatesChanged(true, false) });
  own.herLife.load(lib); own.music.load(await loadMusicForEngine());
  // As in the app: the settings come, then 一直跟着跳 (tests/window-dance-default-stand.test.ts).
  own.music.setSettings({ alwaysDance: false, strength: 0.7 }); if (!script.ownChoice) own.music.setSettings({ alwaysDance: true });
  own.attach({ figure: g.figure, clips: motions.clips, resolve: () => { throw Error('none'); }, token: () => view.token,
    load: (url, owner) => loadLibraryClip(url, owner, g.transform), unfit: () => false });
  const listening = script.listening === null ? null : new WindowListening(script.listening, script.knobs);
  const bones = TRACKED_BONES.map(name => mesh.skeleton.bones.find(b => b.name === name)!);
  const wrist = mesh.skeleton.bones.find(b => b.name === '右手首')!, perMm = g.figure.heightUnits / g.figure.heightM / 1000;
  const frames: ListenRunFrame[] = [];
  const ear = new EarTilt(); let lifeRoll = 0;
  let sampleFrame = 0, songFrame = 0, musicOn = false;
  const pointer = { x: 0.35, y: 0.1 };
  try {
    const total = Math.round(fps * seconds);
    for (let i = 0; i <= total; i++) {
      const t = i / fps;
      if (script.hidden && t > script.hidden[0] && t < script.hidden[1]) continue;
      const prev = frames.at(-1)?.t ?? 0, dt = i ? t - prev : 0;
      clock = 1_000_000 + t * 1000;
      if (Math.floor((clock - dt * 1000) / 1000) !== Math.floor(clock / 1000)) beat?.();
      const at = (when: number | undefined) => when !== undefined && when > prev - 1e-9 && when <= t + 1e-9 && (i > 0 || when === 0);
      for (const c of script.cues ?? []) if (at(c.at)) listening?.cue(c.cue);
      for (const c of script.ear ?? []) if (at(c.at)) ear.cue(c.cue);
      for (const c of script.cues ?? []) if (at(c.at) && (c.cue === 'voice-turn' || c.cue === 'reply-start')) ear.heard();
      if (script.action && at(script.action.at)) {
        const cue: HerActionCue = { id: `listen${i}`, action: script.action.id, at: now(), expiresAt: now() + HER_ACTION_CUE_MS };
        actionCues.set(cue.id, cue); void motions.playHerAction(cue);
      }
      const hearing = script.music !== undefined && t >= script.music;
      if (hearing && !musicOn) { musicOn = true; own.music.setEnabled(true); }
      if (hearing) while (sampleFrame < Math.floor(t * 30) + 1) { own.music.setSample({ ...beatSong(songFrame), time: 1000 + sampleFrame / 30 }); sampleFrame++; songFrame++; }
      else sampleFrame = Math.floor(t * 30) + 1;
      const pulled = script.blockedFrom !== undefined && t >= script.blockedFrom;
      const told = (script.answering ?? []).some(([a, b]) => t >= a && t < b);
      const raw = told && !(script.voice === 'flicker' && (t % 0.45) > 0.33);
      // The stage: speechOwner.frame(delta, raw) first, the gates and the listening read the held value (window-stage-listening.ts env.speaking).
      const voiced = script.voice ? speech.frame(dt, raw) || raw : told;
      // The stage's own composition (window-stage-listening.ts): her words or her voice, or her voice about to start (DeepSeek C-578 item 3).
      const answering = listenAnswering({ thinking: false, speaking: voiced, preparing: (script.preparing ?? []).some(([a, b]) => t >= a && t < b) });
      if (script.games && at(script.games.at)) gamesStarted = script.games.kind === 'give'
        ? games.startGive({ id: 'listen-give', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 })
        : games.startHands({ use: 'hold', style: NEUTRAL_HAND_STYLE });
      env = { ...env, pulled, music: own.music.moving, speaking: voiced, give: games.giveActive, hands: games.hands.active, rps: games.rpsActive };
      // The stage's tick: the listening frame first (window-stage-listening.ts listenFrame), her own life on its clock.
      const dancing = own.music.moving;
      const tilt = script.ear ? ear.frame(dt, view, listenBlocked(env), lifeRoll) : null; // window-stage-listening.ts listenFrame, listenOver
      const lf = listening?.frame(dt, { activity: { dancing, nodding: !dancing && own.music.beat !== null, showing: false, herLife: null,
        acting: motions.clips?.action.active === true }, answering: answering || ear.on, nowMs: clock, owner: mesh, character: view.characterId ?? null,
        blocked: listenBlocked(env), clocks: [g.figure, motions.clips] });
      const rate = lf?.rate ?? 1;
      face.setMood(view);
      const ownFrame = own.frame(dt * rate, { owner: mesh, env, clock: { delta: dt, rate, eyes: listening?.frameNow.eyes ?? 0 }, lifeGates: motions.lifeGates(env), reactionHoldsBody: false, armsHeld: games.armsHeld(false), nowMs: clock });
      const gf = script.games ? games.frame(dt, { mesh, pointer, follow: true, camera: g.camera, base: ownFrame.activity }) : null;
      motions.frame();
      const life = arbiter.frame(dt, { sense: null, heightM: g.figure.heightM }, ownLifeSuppressed({ asleep: false, pulled, adjusting: false, still: false }));
      const under = listening ? listening.over(life) : life; lifeRoll = under.headRoll;
      const ownLife = tilt ? { ...under, headRoll: under.headRoll + tilt.head, neckRoll: under.neckRoll + tilt.neck } : under;
      const goals = lively.frame(dt, g.body, face, { view, rig, env: { shown: true, adjusting: false, voiced, speaking: voiced, armsHeld: games.armsHeld(false) }, pointer, eyes: { x: 0, y: 0.3 },
        follow: true, pat: false, breath: 0.5, pulled: script.pullReachesLayer === true && pulled, handHeld: games.busy, ...(gf ? { games: gf } : {}), adjusting: false, thinking: false, camera: g.camera, lift: g.figure.floorUnits,
        width: WINDOW.width, height: WINDOW.height, scene, ownLife, music: ownFrame.music,
        ...(script.headPickedFrom !== undefined ? { headPicked: t >= script.headPickedFrom } : {}) });
      motions.afterBody(dt);
      if (gf) games.after(g.camera);
      mesh.updateMatrixWorld(true);
      const action = motions.clips?.action.getState();
      frames.push({ t, turns: bones.map(b => b.getWorldQuaternion(new Quaternion())), wrist: wrist.getWorldPosition(new Vector3()).divideScalar(perMm),
        listen: lf ?? { level: 0, phase: 'idle', eyes: 0, body: 0, rate: 1 }, actionMs: action?.elapsedMs ?? 0, actionActive: action?.active === true, dancing,
        armsBusy: games.busy, armWeight: { left: gf?.hands.left?.weight ?? 0, right: gf?.hands.right?.weight ?? 0 },
        layer: lively.performance.weight, torsoPitch: goals.torso.pitch, headPitch: goals.head.pitch,
        song: (s => s ? { beat: s.beat, body: s.body, face: s.face } : null)((own.music.readout() as { body?: { beat: number; body: number; face: number } }).body) });
      script.each?.(mesh, t, perMm);
      await bytes.settle();
    }
  } finally { bytes.restore(); motions.dispose(); own.music.dispose(); arbiter.halt(); games.dispose(); g.close(); }
  if (script.games && gamesStarted !== true) throw Error(`the ${script.games.kind} did not start on ${script.model ?? 'gene'}`);
  return frames;
}

/** A stand clip on `mesh` through the model's motion transform (the window stage's default stand for a model that is not the reviewed Gene). */
function standFor(mesh: SkinnedMesh, transform: VmdDataTransform | undefined): AnimationClip {
  const bytes = readFileSync(STAND_VMD);
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, transform);
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  const clip = builder.build(vmd, mesh);
  clip.duration = Math.max(clip.duration, 120 / 30);
  return clip;
}

/** Her body on `model` as the window stage builds it: the figure at the origin, the window body with the shipped idle, the window camera. */
export async function listenBody(model: ListenModel, edit?: GeneEdit) {
  if (model === 'gene') {
    const g = await windowGene(7, 11, edit), mesh = g.fixture.mesh;
    return { mesh, figure: g.figure, body: g.body, camera: g.camera, stand: await standClip(mesh), profile: new StageModelProfile(mesh, { reviewed: true }),
      reviewed: true, retarget: null, transform: undefined, standard: null, close: () => g.close() };
  }
  if (model === 'one' || model.endsWith('.vrm')) {
    const w = await windowVrm(new Uint8Array(readFileSync(model === 'one' ? new URL('../../assets/bundled/one/one.vrm', import.meta.url) : model)));
    const mesh = w.standard.mesh;
    return { mesh, figure: w.figure, body: w.body, camera: w.camera, stand: standFor(mesh, w.measure.transform), profile: w.measure.profile,
      reviewed: false, retarget: w.measure.retarget, transform: w.measure.transform, standard: w.standard, close: () => w.close() };
  }
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, modelPath: model === 'mumi' ? fileURLToPath(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url)) : model });
  const mesh = fixture.mesh, measure = measureWindowModel(mesh, null, false);
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const idle = await shippedIdle(), body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve)); // the idle is made
  // The window stage's framing (as tests/helpers/unbound-window.ts builds it for Gene).
  const y = mesh.position.y; mesh.position.y = 0; mesh.updateMatrixWorld(true);
  const box = new Box3().setFromObject(mesh); mesh.position.y = y; mesh.updateMatrixWorld(true);
  const bounds = { height: figure.heightUnits, width: box.max.x - box.min.x, baseY: -figure.floorUnits, centerX: 0 };
  const config = framingCamera('full', bounds, { aspect: WINDOW.width / WINDOW.height, fov: 32, topBand: framingTopBand(WINDOW.height, 0) });
  const camera = new PerspectiveCamera(config.fov, WINDOW.width / WINDOW.height, 0.1, 3000);
  const { forward } = cameraBasis(config), lift = figure.floorUnits;
  camera.position.set(config.targetX - forward.x * config.distance, config.targetY + lift - forward.y * config.distance, (config.targetZ ?? 0) - forward.z * config.distance);
  camera.lookAt(config.targetX, config.targetY + lift, config.targetZ ?? 0);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return { mesh, figure, body, camera, stand: standFor(mesh, measure.transform), profile: measure.profile, reviewed: false, retarget: measure.retarget,
    transform: measure.transform, standard: null, close: () => { body.dispose(); fixture.close(); } };
}
