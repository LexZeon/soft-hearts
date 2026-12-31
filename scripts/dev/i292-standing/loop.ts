/**
 * I-292 (docs/claude/2026-12-21-i292-standing-plan.md): one frame loop for measuring and for rendering how she stands, in the window stage's
 * order (window-stage.ts tick): the graded listening (its clock reaches her figure) → her small things with the listening laid over them →
 * her face, liveliness and body. Pure of node and of the DOM: the node runner (./run.ts) and the browser renderer (./observe.ts) hand it a
 * body they built and call `step` per frame, so the numbers and the pictures are the same motion.
 * A script gives the chat by time: you type, you send, she waits for her first word (thinking), her voice loads, she speaks.
 */
import { Quaternion, Vector3, type Bone, type Object3D, type PerspectiveCamera, type Scene, type SkinnedMesh } from 'three';
import type { WindowBody } from '../../../src/unbound/window-mode/window-body';
import type { UnboundFigure } from '../../../src/unbound/figure';
import type { StandardBody } from '../../../src/unbound/model/standard-body';
import type { StageModelProfile } from '../../../src/stage/model-profile';
import { figureBone } from '../../../src/unbound/model/figure-bones';
import { WindowArbiter } from '../../../src/unbound/window-mode/window-arbiter';
import { WindowFace } from '../../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../../src/unbound/window-mode/window-face-rig';
import { WindowListening, listenAnswering } from '../../../src/unbound/window-mode/window-listening';
import { WindowLiveliness, type WindowLivelyInput } from '../../../src/unbound/window-mode/window-liveliness';
import { ownLifeSuppressed } from '../../../src/unbound/window-mode/window-stand-still';
import { loadLivelinessForEngine } from '../../../src/stage';
import { motionStyleOf } from '../../../shared/behaviors/motion-style';
import type { Dispositions } from '../../../shared/behaviors/motion-style/knobs';
import { card, faceView } from '../../../tests/helpers/window-face-fixture';
import type { MoodView } from '../../../shared/mood';
import { createFatigue, fatigueSnapshot, type FatiguePhase } from '../../../shared/mood/fatigue';

export type Span = readonly [number, number];
export interface StandScript {
  seconds: number;
  pointer?: (t: number) => { x: number; y: number };
  /** You type between these times (a key every 0.35 s), and send at these. */
  typing?: readonly Span[]; sent?: readonly number[];
  /** You empty the box at these times without sending. */
  cleared?: readonly number[];
  /** Your message is out, her first word is not here yet. */
  waiting?: readonly Span[];
  preparing?: readonly Span[]; speaking?: readonly Span[];
  beats?: readonly { at: number; word: string }[];
  /** Something holds her body (a pull) between these times. */
  pulled?: readonly Span[];
  /** Her hand is held (the games' hands), or a gesture of hers plays, between these times. */
  handHeld?: readonly Span[]; performing?: readonly Span[];
  /** Her mood by time: numbers and label (absent: calm). */
  mood?: (t: number) => { primary: string; values: Record<string, number> };
  /** Her sleep by time, and which character she is (her id and tendencies: a switch on the same body). */
  fatigue?: (t: number) => FatiguePhase;
  /** true: a character who cannot do the sleeping poses: she dozes on her feet. */
  noSleepPose?: boolean;
  who?: (t: number) => { characterId: string; dispositions: Dispositions };
  /** Anything else the stage hands in this frame (a pat, a dance, a game's hands, the camera), over what the script gives. */
  extra?: (t: number) => Partial<WindowLivelyInput>;
  /** Her whole mood view by time as the host would send it, instead of `mood` and `fatigue` (I-263: a hurt made by the mood engine; I-306: the face, her small things and the liveliness all get it). */
  view?: (t: number) => MoodView;
  /** Called before each frame (a test turns the switch here). */
  before?: (t: number, face: WindowFace) => void;
}
export interface StandParts {
  mesh: SkinnedMesh; figure: UnboundFigure; body: WindowBody; camera: PerspectiveCamera; scene: Scene;
  profile: StageModelProfile | null; standard: StandardBody | null; reviewed: boolean;
}
export interface StandOptions { dispositions?: Dispositions; characterId?: string; seed?: number; width?: number; height?: number }
/** What she shows this frame: angles in degrees (her left +, forward +), lengths in mm at 1.6 m of height. */
export interface StandFrame {
  t: number;
  /** Her hips from the middle of her feet: toward her left, forward, up (from where they started). */
  hipX: number; hipZ: number; hipY: number;
  /** Lines and turns: the hip line (+ = her left hip higher), the shoulder line (+ = her left shoulder higher), her chest's lean forward, the head's tilt (+ = toward her left shoulder), the head's turn and nod. */
  pelvisTilt: number; shoulderTilt: number; pelvisYaw: number; chestYaw: number; lean: number; headTilt: number; headYaw: number; headPitch: number;
  /** Where the top of her head is on the screen plane (x: her left, y: up): what a hand on her head lies on. */
  crownX: number; crownY: number;
  /** Knee bend. */
  kneeL: number; kneeR: number;
  /** Wrists from the hips' middle (x her left, y up, z forward). */
  handL: [number, number, number]; handR: [number, number, number];
  /** Her weight over her feet (weightOver): `leg` the one that carries her (1 her left), `inside` how far within her two ankles head, chest and hips together stand (mm, − outside), `hull` the measured centre of mass from the edge of her soles (mm; null: a foot is in the air), `left` and `right` each leg from upright, across (hip over ankle, + = hip toward her left). */
  weight: { leg: number; inside: number; hull: number | null; left: number; right: number; /** How far within her two ankles her head is (mm, − outside): over the edge of them she looks about to go over. */ head: number };
  /** Ankles and toes (world, mm): do her feet stay. */
  feet: number[];
  /** Where her left eye points (world, degrees: + = her left, + = down); NaN without an eye bone. */
  eyeYaw: number; eyePitch: number;
  /** World turns of the tracked bones, for the unexpected step (normalized: the clips are 32-bit, and an angle between quaternions a hair off unit length reads 0.2° where nothing moved). */
  turns: Quaternion[];
  goals: { lateral: number; torso: { pitch: number; yaw: number; roll: number }; head: { pitch: number; yaw: number; roll: number } };
  rate: number; phase: string;
  /** Why she last moved her weight, and when (the proposal; null: as she is now, nothing says). */
  why: { t: number; why: string } | null;
}
export const STAND_TRACKED = ['センター', '下半身', '上半身', '上半身2', '首', '頭', '左肩', '右肩', '左腕', '右腕', '左ひじ', '右ひじ', '左手首', '右手首', '左足', '右足', '左ひざ', '右ひざ', '左足首', '右足首'] as const;

const inside = (spans: readonly Span[] | undefined, t: number) => (spans ?? []).some(([a, b]) => t >= a && t < b);
const DEG = 180 / Math.PI;
/** Where a person's upper body weighs (shares of head, chest with the arms, hips and belly: Dempster's segments, the legs left out: they stand under her). */
const WEIGHS = { head: 0.12, chest: 0.52, hips: 0.36 } as const;
/** How far within her two ankles her upper body's weight stands (mm; − outside), and how far each leg leans across. Points in one unit, x toward her left. */
export function weightOver(p: Record<'head' | 'chest' | 'hipL' | 'hipR' | 'ankleL' | 'ankleR', { x: number; y: number }>): { inside: number; left: number; right: number; head: number } {
  const x = WEIGHS.head * p.head.x + WEIGHS.chest * p.chest.x + WEIGHS.hips * (p.hipL.x + p.hipR.x) / 2, lean = (h: { x: number; y: number }, a: { x: number; y: number }) => Math.atan2(h.x - a.x, h.y - a.y) * DEG;
  return { inside: Math.min(p.ankleL.x - x, x - p.ankleR.x), left: lean(p.hipL, p.ankleL), right: lean(p.hipR, p.ankleR), head: Math.min(p.ankleL.x - p.head.x, p.head.x - p.ankleR.x) };
}

export async function standLoop(parts: StandParts, script: StandScript, options: StandOptions = {}) {
  const { mesh, figure, body, camera, scene, profile, standard, reviewed } = parts;
  const rig = windowFaceRig(mesh, standard ? null : profile, reviewed && !standard, figure.head, standard), face = new WindowFace();
  face.attach(rig); body.bindFace(slotBindings(rig!, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture', ...(script.fatigue && !script.noSleepPose ? ['sleepPose' as const] : [])]));
  let s = options.seed ?? 41; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  if (script.fatigue) lively.sleep.attach({ mesh, profile: profile as never, baseY: -figure.floorUnits, hasNeck: !!figureBone(mesh, ['首']) }); // ui-zh-ok: MMD bone names inside the model file, not interface text
  const characterId = options.characterId ?? 'stand-test';
  if (options.dispositions) lively.style = motionStyleOf({ derived: options.dispositions, characterId });
  const listening = new WindowListening();
  let clock = 1_000_000, beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: () => clock, random, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => body.idle.quickBusy });
  arbiter.start();
  const bone = (...names: string[]) => figureBone(mesh, names) as Bone | null;
  const b = { hipL: bone('左足'), hipR: bone('右足'), kneeL: bone('左ひざ'), kneeR: bone('右ひざ'), ankleL: bone('左足首'), ankleR: bone('右足首'), toeL: bone('左つま先', '左足先EX'), toeR: bone('右つま先', '右足先EX'),
    shoulderL: bone('左腕'), shoulderR: bone('右腕'), wristL: bone('左手首'), wristR: bone('右手首'), chest: bone('上半身2') ?? bone('上半身'), waist: bone('上半身'), neck: bone('首'), head: figure.head, eye: bone('左目') };
  const tracked = STAND_TRACKED.map(name => bone(name)).filter((x): x is Bone => !!x);
  const mm = 1000 / figure.heightUnits * 1.6;
  const at = (o: Object3D | null) => o ? o.getWorldPosition(new Vector3()).multiplyScalar(mm) : new Vector3(NaN, NaN, NaN);
  let i = 0, last = 0, key = 0, speakingWas = false, preparing = false, waitingWas = false, base: number | null = null, skull: number | null = null, view: MoodView | null = null, viewKey = '';
  const step = (t: number): StandFrame => {
    const dt = i ? t - last : 0, prev = last; clock = 1_000_000 + t * 1000;
    const when = (w: number) => i === 0 ? w === 0 : w > prev && w <= t;
    if (Math.floor((clock - dt * 1000) / 1000) !== Math.floor(clock / 1000)) beat?.();
    const mood = script.mood?.(t) ?? { primary: 'calm', values: {} };
    script.before?.(t, face);
    const phase = script.fatigue?.(t), who = script.who?.(t) ?? null, id = who?.characterId ?? characterId;
    if (who) lively.style = motionStyleOf({ derived: who.dispositions, characterId: id });
    const k = JSON.stringify([mood, phase, id]);
    if (k !== viewKey) {
      viewKey = k; const made = faceView({ primary: mood.primary, companion: null, characterId: id, ...(phase ? { phase, F: phase === 'awake' ? 0.2 : 0.9 } : {}) });
      // I-306: A, B and M go where the app's view keeps them (never into `values`, where nothing of the app would find them).
      const { A, B, M, ...five } = mood.values;
      view = { ...made, snapshot: { ...made.snapshot, values: { ...made.snapshot.values, ...five }, boredom: B ?? 0, longing: M ?? 0 },
        ...(phase || A === undefined ? {} : { fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A, F: 0.2, phase: 'awake' })), sleepEntryReady: true } }) } as MoodView;
    }
    if (script.view) view = script.view(t);
    face.setMood(view!);
    const prep = inside(script.preparing, t), speaking = inside(script.speaking, t), waiting = inside(script.waiting, t), typing = inside(script.typing, t), pulled = inside(script.pulled, t);
    if (typing && Math.floor(t / 0.35) !== Math.floor(prev / 0.35)) listening.cue('typing');
    for (const w of script.cleared ?? []) if (when(w)) listening.cue('typing-cleared');
    for (const w of script.sent ?? []) if (when(w)) listening.cue('sent');
    if (waiting && !waitingWas) { listening.cue('reply-start'); face.setThinking('stand#think'); }
    if (!waiting && waitingWas) face.setThinking(null);
    waitingWas = waiting;
    if (prep !== preparing) { preparing = prep; face.setPreparing(prep); }
    if (speaking !== speakingWas) {
      speakingWas = speaking; body.setSpeaking(speaking);
      if (speaking) face.speechCue({ kind: 'start', key: `stand#${key}`, text: '今天真好', voiced: true });
      else { face.speechCue({ kind: 'stop' }); face.speechBeatsRelease(); key++; if (!inside(script.speaking, t + 1.2)) listening.cue('reply-done'); }
    }
    for (const word of script.beats ?? []) if (when(word.at)) face.speechBeat(word.word, true, false, true);
    const thinking = face.thinkingActive;
    const lf = listening.frame(dt, { activity: { dancing: false, nodding: false, showing: false, herLife: null, acting: false }, answering: listenAnswering({ thinking, speaking, preparing: prep }), nowMs: clock,
      owner: mesh, character: id, blocked: pulled, clocks: [figure] });
    arbiter.situation({ shown: true, typing, waiting, speaking, playing: false, view });
    const ownLife = listening.over(arbiter.frame(dt, { sense: null, heightM: figure.heightM }, ownLifeSuppressed({ asleep: lively.caught.active, pulled, adjusting: false, still: false })));
    const goals = lively.frame(dt, body, face, { view, rig, env: { shown: true, adjusting: pulled, voiced: speaking, speaking, armsHeld: pulled }, pointer: script.pointer?.(t) ?? { x: 0.1, y: 0.15 },
      eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled, handHeld: inside(script.handHeld, t), performing: inside(script.performing, t), adjusting: false, thinking, typing, camera, lift: figure.floorUnits,
      width: options.width ?? 420, height: options.height ?? 640, scene, ownLife, headPicked: false, ...script.extra?.(t) });
    mesh.updateMatrixWorld(true);
    i++; last = t;
    const p = Object.fromEntries(Object.entries(b).map(([name, o]) => [name, at(o)])) as Record<keyof typeof b, Vector3>;
    const hips = p.hipL.clone().add(p.hipR).multiplyScalar(0.5), feet = p.ankleL.clone().add(p.ankleR).multiplyScalar(0.5);
    base ??= hips.y; skull ??= 1600 - p.head.y; // from the head bone to the top of her head
    const tilt = (l: Vector3, r: Vector3) => Math.atan2(l.y - r.y, Math.hypot(l.x - r.x, l.z - r.z)) * DEG;
    const yaw = (l: Vector3, r: Vector3) => -Math.atan2(l.z - r.z, l.x - r.x) * DEG;
    const bend = (h: Vector3, k: Vector3, a: Vector3) => 180 - h.clone().sub(k).angleTo(a.clone().sub(k)) * DEG;
    const headQ = b.head!.getWorldQuaternion(new Quaternion()), up = new Vector3(0, 1, 0).applyQuaternion(headQ), fwd = new Vector3(0, 0, 1).applyQuaternion(headQ);
    const eye = b.eye ? new Vector3(0, 0, 1).applyQuaternion(b.eye.getWorldQuaternion(new Quaternion())) : null;
    const spine = p.neck.clone().sub(hips), rel = (w: Vector3): [number, number, number] => [w.x - hips.x, w.y - hips.y, w.z - hips.z];
    return { t, crownX: p.head.x + up.x * skull, crownY: p.head.y + up.y * skull, hipX: hips.x - feet.x, hipZ: hips.z - feet.z, hipY: hips.y - base, pelvisTilt: tilt(p.hipL, p.hipR), shoulderTilt: tilt(p.shoulderL, p.shoulderR), pelvisYaw: yaw(p.hipL, p.hipR), chestYaw: yaw(p.shoulderL, p.shoulderR),
      lean: Math.atan2(spine.z, spine.y) * DEG, headTilt: Math.atan2(up.x, up.y) * DEG, headYaw: Math.atan2(fwd.x, fwd.z) * DEG, headPitch: -Math.asin(Math.max(-1, Math.min(1, fwd.y))) * DEG,
      eyeYaw: eye ? Math.atan2(eye.x, eye.z) * DEG : NaN, eyePitch: eye ? -Math.asin(Math.max(-1, Math.min(1, eye.y))) * DEG : NaN,
      kneeL: bend(p.hipL, p.kneeL, p.ankleL), kneeR: bend(p.hipR, p.kneeR, p.ankleR), handL: rel(p.wristL), handR: rel(p.wristR),
      weight: { leg: Math.sign(lively.stance.now.pelvis.lateral), hull: figure.report?.comMargin == null ? null : figure.report.comMargin * mm * figure.heightUnits / figure.heightM, ...weightOver(p) },
      feet: [p.ankleL, p.ankleR, p.toeL, p.toeR].flatMap(v => v.toArray()), turns: tracked.map(x => x.getWorldQuaternion(new Quaternion()).normalize()),
      goals: { lateral: goals.pelvis?.lateral ?? 0, torso: { ...goals.torso }, head: { ...goals.head } }, rate: lf.rate, phase: lf.phase,
      why: lively.stance.rules?.reasons.at(-1) ?? null };
  };
  return { step, lively, face, close: () => arbiter.halt() };
}

/** Every bone the loop could not find is a gap in the numbers: named, so a sparse model is read honestly. */
export const missingBones = (mesh: SkinnedMesh) => STAND_TRACKED.filter(name => !figureBone(mesh, [name]));
