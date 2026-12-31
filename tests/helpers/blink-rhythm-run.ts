// I-301 (docs/claude/2026-12-15-i301-blink-rhythm.md): her blinks through the real modules with a fake clock, in both stages.
//  - the window: WindowFace + WindowProceduralLife (her mood's tempo) + WindowLife (the rhythm, its holds and shapes);
//  - full screen: HerOutFace (the same WindowLife) under the speech actor (unboundSpeechBeats, its performer sending the face its moments)
//    on a small rig through the IntentLayer, a reply per phrase as T-1127 sent them.
// Speech is neutral: no words, only when her voice sounds (streamed reading's raw flag, 250 ms on, 100 ms off, inside phrases of 1.2–3.6 s;
// real pauses of 0.35–1 s between). The metrics: closures (up through 0.9, then down through 0.1), blink onsets, and how many onsets fall
// within ±0.25 s of a pause's start against what chance would give.
import { WindowProceduralLife, withLife } from '../../src/unbound/window-mode/window-proc-life';
import { WindowLife } from '../../src/unbound/window-mode/window-life';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { ProceduralLife, lifeRig } from '../../src/stage/procedural-life';
import { syntheticRig, faceView } from './window-face-fixture';
import { armBody } from './arm-body';
import { laptopLens } from './unbound-peek';
import { unboundSpeechBeats, speechBeatGatesOf } from '../../src/unbound/speech-beat-player';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { UnboundIdleLayer } from '../../src/unbound/motion/unbound-idle';
import { REST_TARGETS, type PoseTargets } from '../../src/unbound/motion/generator';
import { HerOutFace } from '../../src/unbound/her/out-face';
import { IntentLayer } from '../../src/unbound/intent-layer';
import { substeps } from '../../src/unbound/dynamics';
import { SpeechHold } from '../../src/voice/speech-hold';
import type { UnboundBubble } from '../../shared/unbound/scene';

export const seeded = (seed: number) => { let s = seed * 7919 + 13; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

export interface Span { from: number; to: number }
/** Phrases of her voice with real pauses between; `raw(t)`: the voice's raw flag (it flickers inside a phrase, as streamed reading does). */
export function speechPlan(seed: number, seconds: number, talk: boolean) {
  const r = seeded(seed + 100), phrases: Span[] = [];
  if (talk) { let t = 1; while (t < seconds) { const len = 1.2 + 2.4 * r(); phrases.push({ from: t, to: Math.min(seconds, t + len) }); t += len + 0.35 + 0.65 * r(); } }
  const raw = (t: number) => phrases.some(p => t >= p.from && t < p.to && ((t - p.from) * 1000) % 350 < 250);
  return { phrases, pauses: phrases.slice(0, -1).map((p, i) => ({ from: p.to, to: phrases[i + 1].from })), raw };
}
export type BlinkPlan = ReturnType<typeof speechPlan>;

export const BLINK_MOODS = {
  calm: () => faceView({ primary: 'calm', companion: null, values: { D: 25, O: 40, E: 40, N: 30, C: 45 } }),
  excited: () => faceView({ primary: 'excited', companion: null, values: { D: 80, O: 60, E: 55, N: 85, C: 60 } }),
  drowsy: () => faceView({ primary: 'calm', companion: null, values: { D: 25, O: 40, E: 40, N: 30, C: 45 }, phase: 'drowsy', F: 0.8 }),
} as const;
export type BlinkMoodName = keyof typeof BLINK_MOODS;

/** Closures: the frame each one crossed 0.9 (then fell under 0.1). */
export function closures(curve: readonly number[]): number[] {
  const done: number[] = []; let at = -1;
  for (let i = 0; i < curve.length; i++) { if (at < 0 && curve[i] >= 0.9) at = i; if (at >= 0 && curve[i] <= 0.1) { done.push(at); at = -1; } }
  return done;
}
/** Onsets: the frame a closure began (over 0.05 after under 0.01). */
export function onsets(curve: readonly number[]): number[] {
  const out: number[] = []; let low = true;
  for (let i = 0; i < curve.length; i++) { if (low && curve[i] >= 0.05) { out.push(i); low = false; } if (curve[i] < 0.01) low = true; }
  return out;
}

export interface BlinkRun { curve: number[]; plan: BlinkPlan; fps: number; smiling?: boolean[] }

/** The window: her face, her procedural life and the window's life (the rhythm) for `seconds`. */
export function windowBlinks(seed: number, mood: BlinkMoodName, talk: boolean, fps: number, seconds = 60): BlinkRun {
  const dt = 1 / fps, proc = new WindowProceduralLife({ ProceduralLife, lifeRig }), life = new WindowLife(seeded(seed)), face = new WindowFace(), rig = syntheticRig();
  face.attach(rig);
  const view = { ...BLINK_MOODS[mood](), characterId: `blink-${seed}` };
  face.setMood(view);
  const plan = speechPlan(seed, seconds, talk), hold = new SpeechHold(), owner = {}, curve: number[] = [];
  let voiced = false;
  for (let k = 0; k < seconds * fps; k++) {
    const t = k * dt, raw = plan.raw(t), speaking = raw || voiced;
    const shown = face.frame(dt, { shown: true, adjusting: false, voiced, speaking: raw, heightM: 1.6, naturalBlink: life.naturalBlink });
    const own = proc.frame(dt, { owner, rig, view, pointer: { x: 0, y: 0 }, breath: 0.5, hasEyes: true, mouthBusy: speaking,
      gates: { contact: false, face: false, head: false, mouth: false, adjusting: false, speaking, gazeAllowed: true, fatigueFace: false, talking: speaking } });
    const laid = withLife(shown, own);
    curve.push(life.frame({ dt, pointer: null, eyes: null, follow: false, pat: false, tempo: proc.blinkTempo(), speaking, voice: raw,
      face: { lids: laid.lids, softLids: laid.softLids, blink: laid.blink, cues: laid.cues, ownsPat: laid.ownsPat, gaze: laid.gaze } }).blink);
    voiced = hold.frame(dt, raw).owner;
  }
  return { curve, plan, fps };
}

/** Full screen: her face under the speech actor, through the IntentLayer; `words`: the beat each reply carries, in turn. */
export function fullBlinks(seed: number, mood: BlinkMoodName, talk: boolean, fps: number, words: readonly string[] = ['tilt', 'look-away-left', 'smile-small'], seconds = 60): BlinkRun {
  const dt = 1 / fps, mesh = armBody(), lens = laptopLens(), home = { x: 0, z: -0.85 }, head = { ...home, y: 1.45 };
  mesh.morphTargetDictionary = { 'まばたき': 8, 'あ': 1, 'smile': 2 };
  mesh.morphTargetInfluences = Array(16).fill(0);
  const layer = new IntentLayer(mesh), out = new HerOutFace(seeded(seed));
  let target: PoseTargets = REST_TARGETS;
  const body = { heightM: 1.6, head: null, intentIdle: true, setSlotMorphs: (s: never) => layer.setSlotMorphs(s),
    sense: { root: { ...home, heading: 0 }, moving: false, eyes: { left: head, right: head }, head, frame: null, offsets: { lateral: 0, forward: 0, up: 0 }, eyeSizeM: null, tiptoeRise: 0.05 },
    setPoseTargets: (v: PoseTargets) => { target = v; layer.set(v); } };
  const idle = new UnboundIdleLayer(async () => null);
  idle.attach(body as never, body.heightM);
  out.attach({ body, mesh, profile: null, painter: null, reviewed: false, standard: false, url: '' } as never);
  out.loadLife({ ProceduralLife, lifeRig });
  const view = { ...BLINK_MOODS[mood](), characterId: `blink-${seed}` };
  out.setMood(view);
  const beats = unboundSpeechBeats(new ProceduralGenerator(), { dropWaitingMouth() {}, blinkCues: out.blinkCues }, null);
  const plan = speechPlan(seed, seconds, talk), hold = new SpeechHold(), curve: number[] = [], smiling: boolean[] = [];
  let voiced = false, reply = 0, phrase = -1;
  try {
    for (let k = 0; k < seconds * fps; k++) {
      const t = k * dt, raw = plan.raw(t), now = plan.phrases.findIndex(p => t >= p.from && t < p.to);
      if (now >= 0 && now !== phrase) {
        phrase = now; reply++;
        beats.receive({ type: 'beats', id: `r${reply}`, speechBeats: { beats: [{ word: words[reply % words.length], at: 0 }] } } as unknown as UnboundBubble);
        beats.receive({ type: 'delta', id: `r${reply}`, text: '嗯' } as unknown as UnboundBubble);
      } else if (now >= 0 && k % Math.round(0.15 * fps) === 0) beats.receive({ type: 'delta', id: `r${reply}`, text: '好' } as unknown as UnboundBubble);
      if (now < 0 && phrase >= 0 && t >= plan.phrases[phrase].to && t - dt < plan.phrases[phrase].to) beats.receive({ type: 'done', id: `r${reply}`, text: '' } as unknown as UnboundBubble);
      beats.frame(dt, lens, home, out.wrap(idle.wrap(body as never)), true, speechBeatGatesOf(view, true, false));
      out.frame(dt, idle.wrap(body as never), { shown: true, adjusting: false, voiced, speaking: raw, walking: false, nowMs: t * 1000 });
      idle.frame(dt, !beats.active);
      layer.restore(); const { h, count } = substeps(dt); for (let j = 0; j < count; j++) layer.advance(h); layer.apply(() => {});
      curve.push(target.blink ?? 0);
      smiling.push(beats.active && (target.expr?.smileEyes ?? 0) > 0.4);
      voiced = hold.frame(dt, raw).owner;
    }
  } finally { mesh.geometry.dispose(); mesh.skeleton.dispose(); }
  return { curve, plan, fps, smiling };
}

/** Over several runs: closures a minute, and the share of onsets (while she speaks) within ±0.25 s of a pause's start against chance. */
export function blinkSummary(runs: readonly BlinkRun[], within = 0.25) {
  let frames = 0, count = 0, nearPause = 0, spoken = 0, chance = 0, smileFrames = 0, smileClosures = 0;
  for (const run of runs) {
    const c = closures(run.curve);
    frames += run.curve.length / run.fps; count += c.length;
    const { phrases, pauses } = run.plan;
    if (pauses.length) {
      const during = onsets(run.curve).map(i => i / run.fps).filter(t => t >= phrases[0].from && t <= phrases[phrases.length - 1].to);
      spoken += during.length; nearPause += during.filter(t => pauses.some(p => Math.abs(t - p.from) <= within)).length;
      chance += pauses.length * 2 * within / (phrases[phrases.length - 1].to - phrases[0].from);
    }
    if (run.smiling) { smileFrames += run.smiling.filter(Boolean).length / run.fps; smileClosures += c.filter(i => run.smiling![i]).length; }
  }
  const withPauses = runs.filter(r => r.plan.pauses.length).length;
  return { perMin: count / (frames / 60), aligned: spoken ? nearPause / spoken : 0, chance: withPauses ? chance / withPauses : 0,
    smilingPerMin: smileFrames > 0 ? smileClosures / (smileFrames / 60) : 0, smileSeconds: smileFrames };
}
