/**
 * Her eyes while she talks with an expression held (docs/claude/2026-12-21-eyes-shut-while-talking.md): a bundled model through the real frame
 * loop of either stage, at any frame rate.
 *  - 'window': WindowLiveliness → WindowFace (its beats) → WindowBody → figure → mouth, as the small window's stage drives them;
 *  - 'full': the speech actor (UnboundSpeechBeats, its own bubble events) → HerOutFace → the idle layer → figure → mouth, as full screen's page.
 * The line is made up: beats at given seconds, a stand-in character every 220 ms, her voice as streamed reading's raw flag. What is read is the
 * lids as drawn (IntentLayer.lids.shown: the blink plus the lid shape's own share of a shut eye), so one number means the same on every model.
 */
import { PerspectiveCamera, Scene } from 'three';
import { loadLivelinessForEngine } from '../../src/stage';
import { SPEECH_BEAT_TIMING } from '../../shared/brain';
import { HerOutFace } from '../../src/unbound/her/out-face';
import { UnboundMouth } from '../../src/unbound/mouth';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { UnboundIdleLayer, idleWanted } from '../../src/unbound/motion/unbound-idle';
import { speechBeatGatesOf, unboundSpeechBeats } from '../../src/unbound/speech-beat-player';
import type { WindowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { StageModelProfile } from '../../src/stage/model-profile';
import type { UnboundBubble } from '../../shared/unbound/scene';
import { reading, type PoutRig } from './pout-talk-run';
import { laptopLens } from './unbound-peek';
import { card, faceView } from './window-face-fixture';

export type TalkStage = 'window' | 'full';
export interface TalkBeat { readonly at: number; readonly word: string; readonly how?: 'once' }
export interface TalkScene {
  readonly stage: TalkStage; readonly beats: readonly TalkBeat[];
  /** She talks from 0.5 s for this long (s); the run goes on for `after` s. */
  readonly talkS: number; readonly after?: number;
  readonly mood?: 'calm' | 'happy'; readonly seed?: number;
  /** Her mood view changed by a test (null: as `mood`). */
  readonly each?: (t: number, k: number, rig: PoutRig, frame: TalkFrame) => void;
  /** A test's own moment each frame, before the frame (a pat, a stop). */
  readonly before?: (t: number, tools: { rig: PoutRig; her: HerOutFace | null }) => void;
}
export interface TalkFrame { readonly t: number; readonly closure: number; readonly blink: number; readonly natural: number; readonly talking: boolean; readonly shapes: Readonly<Record<string, number>> }

export const TALK_FROM = 0.5, MS_PER_CHAR = SPEECH_BEAT_TIMING.voiceMsPerChar;
const MOODS = { calm: { D: 25, O: 40, E: 40, N: 30, C: 45 }, happy: { D: 75, O: 72, E: 66, N: 45, C: 50 } } as const;
const seeded = (seed: number) => { let s = seed * 7919 + 13; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const SHAPES = ['blink', 'smileEyes', 'jitome', 'mouthSmile', 'browUp'] as const;

interface Lids { readonly shown: number; readonly closure: number }
const lidsOf = (rig: PoutRig) => (rig.body.figure as unknown as { intent: { lids: Lids; slotSprings: Map<string, { value: number }> } }).intent;

export async function talkEyesRun(rig: PoutRig, fps: number, scene: TalkScene): Promise<TalkFrame[]> {
  const lib = await loadLivelinessForEngine(), dt = 1 / fps, frames: TalkFrame[] = [], end = TALK_FROM + scene.talkS;
  const view = { ...faceView({ primary: scene.mood ?? 'calm', companion: null, values: MOODS[scene.mood ?? 'calm'] }), characterId: `talk-eyes-${scene.seed ?? 1}` };
  const cards = card(['closeEyes', 'blush', 'mouth', 'drowsyFace']), total = Math.round(fps * (end + (scene.after ?? 2)));
  const step = scene.stage === 'window' ? windowStage(rig, view, cards, lib, scene) : fullStage(rig, view, cards, lib, scene);
  for (let k = 0; k <= total; k++) {
    const t = k / fps, raw = reading(t, TALK_FROM, scene.talkS);
    const natural = step(t, k ? dt : 0, raw, k), read = lidsOf(rig);
    const shapes = Object.fromEntries(SHAPES.map(slot => [slot, read.slotSprings.get(slot)?.value ?? 0]));
    const frame = { t, closure: read.lids.shown, blink: read.lids.closure, natural, talking: t >= TALK_FROM && t < end, shapes };
    frames.push(frame);
    scene.each?.(t, k, rig, frame);
  }
  return frames;
}

type Step = (t: number, dt: number, raw: boolean, k: number) => number;
type View = ReturnType<typeof faceView>;
type Lib = Awaited<ReturnType<typeof loadLivelinessForEngine>>;

function windowStage(rig: PoutRig, view: View, cards: ReturnType<typeof card>, lib: Lib, scene: TalkScene): Step {
  const lively = new WindowLiveliness(() => {}, seeded(scene.seed ?? 1)), world = new Scene(), camera = new PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  lively.life.load(lib); lively.sleep.load(lib);
  rig.face.setMood(view); rig.face.setCard(cards);
  const waiting = [...scene.beats], end = TALK_FROM + scene.talkS + SPEECH_BEAT_TIMING.spanGraceMs / 1000;
  let ended = false;
  return (t, dt, raw) => {
    scene.before?.(t, { rig, her: null });
    while (waiting.length && t >= TALK_FROM + waiting[0].at) { const b = waiting.shift()!; rig.face.speechBeat(b.word, true, false, b.how !== 'once'); }
    if (!ended && t >= end) { ended = true; rig.face.speechBeatsRelease('ended'); }
    rig.body.setSpeaking(raw);
    lively.frame(dt, rig.body, rig.face, { view, rig: (rig.face as unknown as { rig: WindowFaceRig | null }).rig, env: { shown: true, adjusting: false, voiced: rig.body.mouth?.voiced === true, speaking: raw },
      pointer: { x: 0, y: 0.3 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false,
      camera, lift: rig.body.figure.floorUnits, width: 420, height: 640, scene: world } as Parameters<WindowLiveliness['frame']>[3]);
    return rig.body.life.naturalBlink;
  };
}

function fullStage(rig: PoutRig, view: View, cards: ReturnType<typeof card>, lib: Lib, scene: TalkScene): Step {
  const figure = rig.body.figure, mesh = figure.mesh, her = new HerOutFace(seeded(scene.seed ?? 1)), idle = new UnboundIdleLayer(async () => null);
  idle.attach(figure, figure.heightM);
  her.attach({ body: figure, mesh, profile: rig.standard ? null : new StageModelProfile(mesh, { reviewed: rig.model === 'Gene' }), painter: null, reviewed: rig.model === 'Gene', standard: !!rig.standard, url: '', vrm: rig.standard } as never);
  her.loadLife(lib); her.setMood(view); her.setCard(cards);
  const player = unboundSpeechBeats(new ProceduralGenerator(), { dropWaitingMouth() {}, blinkCues: her.blinkCues }, null), mouth = UnboundMouth.forMesh(mesh);
  const p = figure.placement, home = { x: p.xM, z: -p.depthM }, lens = { ...laptopLens(), camera: { x: home.x, y: (figure.sense?.head?.y ?? 1.45) + 0.02, z: home.z + 1.4 } };
  const at = (s: number) => Math.round(s * 1000 / MS_PER_CHAR), beats = scene.beats.map(b => ({ word: b.word, at: at(b.at), ...(b.how ? { how: b.how } : {}) }));
  const send = (event: Record<string, unknown>) => player.receive({ id: 'r1', ...event } as unknown as UnboundBubble);
  let chars = 0, started = false, done = false;
  return (t, dt, raw) => {
    scene.before?.(t, { rig, her });
    if (!started && t >= TALK_FROM) { started = true; send({ type: 'beats', speechBeats: { beats } }); }
    while (started && !done && chars <= at(Math.min(t, TALK_FROM + scene.talkS) - TALK_FROM)) { chars++; send({ type: 'delta', text: '字' }); }
    if (!done && t >= TALK_FROM + scene.talkS) { done = true; send({ type: 'done', text: '' }); }
    mouth?.speaking(raw);
    player.frame(dt, lens, home, her.wrap(idle.wrap(figure)), true, speechBeatGatesOf(view, true, false));
    const faced = her.frame(dt, idle.wrap(figure), { shown: true, adjusting: false, voiced: mouth?.voiced === true, speaking: raw, walking: figure.walking, nowMs: t * 1000 });
    idle.frame(dt, idleWanted({ performing: player.active || faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }));
    mouth?.restore(); figure.frame(dt); mouth?.apply(dt, faced.mouth, figure); rig.standard?.present(dt);
    return her.naturalBlink;
  };
}

/** Shut from here on, half shut from here on (shares of a shut eye), as the evening's report counted them. */
export const SHUT = 0.7, HALF = 0.4;
export interface TalkSummary { readonly shut: number; readonly half: number; readonly longestShutS: number; readonly longestLowS: number }
/** Shares of the speaking time shut and half shut (between the two marks), and the longest stretch over each. */
export function talkSummary(frames: readonly TalkFrame[], fps: number): TalkSummary {
  const talking = frames.filter(f => f.talking), n = Math.max(1, talking.length);
  const longest = (over: number) => { let best = 0, run = 0; for (const f of frames) { run = f.closure > over ? run + 1 : 0; best = Math.max(best, run); } return best / fps; };
  const shut = talking.filter(f => f.closure > SHUT).length;
  return { shut: shut / n, half: talking.filter(f => f.closure > HALF).length / n - shut / n, longestShutS: longest(SHUT), longestLowS: longest(HALF) };
}
