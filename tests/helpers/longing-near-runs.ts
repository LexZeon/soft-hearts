/**
 * How close she comes and how much she looks at you, measured on a mood view as the host sends it, through the app's own steps
 * (docs/claude/2026-12-23-longing-near.md). Shares of time and chances 0..1. Everything seeded: the same view gives the same numbers.
 */
import { CloseMomentsHost, type CloseMomentPorts } from '../../electron/unbound/close-moments';
import { peekMoodFrom } from '../../electron/unbound/peek';
import { GazeAttention, gazeMoodFrom } from '../../shared/behaviors/gaze-attention/choose';
import type { MoodView } from '../../shared/mood/mood-runtime';
import { HeadRhythm, headTemper, type HeadTemper } from '../../src/stage/head-rhythm';
import { ProceduralLife, lifeParameters, type LifeGates } from '../../src/stage/procedural-life';
import { WindowHeadRhythm, type WindowHeadRhythmInput } from '../../src/unbound/window-mode/window-head-rhythm';

/** mulberry32: a fair seeded random. */
export function seeded(seed: number): () => number {
  let a = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const BASE = { shown: true, asleep: false, inCall: false, speaking: false, pulled: false, armsHeld: false };
/** The chance of a kiss and of a hug: when you pulled her close and held her there, and when she comes up by herself (every random asked once, evenly). */
export function comesClose(view: MoodView, asks = 2000): { pulledKiss: number; pulledHug: number; ownKiss: number; ownHug: number } {
  let random = 0;
  const host = new CloseMomentsHost({ clock: () => 1_700_000_000_000, random: () => random, day: () => 'today', mood: () => peekMoodFrom(view as never),
    view: () => view as never, typing: () => false, moment: () => true } as CloseMomentPorts);
  const out = { pulledKiss: 0, pulledHug: 0, ownKiss: 0, ownHug: 0 };
  for (let i = 0; i < asks; i++) {
    random = (i + 0.5) / asks;
    const pulled = host.pulled(BASE, 60_000), own = host.own(BASE);
    if (pulled === 'kiss') out.pulledKiss += 1 / asks; else if (pulled === 'hug') out.pulledHug += 1 / asks;
    if (own === 'kiss') out.ownKiss += 1 / asks; else if (own === 'hug') out.ownHug += 1 / asks;
  }
  return out;
}

const GATES: LifeGates = { expressive: true, contact: false, manualPose: false, manualGesture: false, manualHead: false, manualExpression: false, manualMouth: false,
  chatGesture: false, music: false, bodyMotion: false, headOwned: false, authoredFace: false, preview: false, adjusting: false, speaking: false, gazeAllowed: true };
const OWNER = {};
/** Her body's own small life (the camera off): the share of the time her eyes are on you, over `hours` with a still cursor. */
export function lifeLooks(view: MoodView, hours = 8, dt = 0.1): number {
  const life = new ProceduralLife<object>();
  let on = 0, n = 0;
  for (let i = 0; i < hours * 3600 / dt; i++) {
    life.frame(dt, { enabled: true, owner: OWNER, seedKey: 'longing-near', rig: null, mood: view.snapshot, fatigue: view.fatigue, pointerX: 0, pointerY: 0, breathStrength: 0.5, hasEyes: true, gates: GATES });
    if (i * dt > 5) { on += life.out.gazeBlend; n++; }
  }
  return on / n;
}
/** With the camera on: the share of the time she looks at you while you sit there and the mouse lies still. */
export function attends(view: MoodView, hours = 4, dt = 0.1): number {
  const chooser = new GazeAttention(seeded(11)), mood = gazeMoodFrom(view as never);
  let on = 0, n = 0;
  for (let i = 0; i < hours * 3600 / dt; i++) { on += chooser.frame({ dt, user: { present: true, facing: 'toward', energy: 0.1, looking: true }, mouse: true, allowed: true, mood }).user; n++; }
  return on / n;
}
/** Nobody came for a while and she knows where you are: the share of the time her head's rhythm rests on you. */
export function rests(view: MoodView, hours = 8, dt = 0.1): number {
  const rhythm = new HeadRhythm(), temper = headTemper(lifeParameters(view.snapshot, view.fatigue), view.snapshot, view.parameters.weights);
  let on = 0, n = 0;
  for (let i = 0; i < hours * 3600 / dt; i++) {
    const out = rhythm.frame(dt, { level: 'mid', seedKey: 'longing-near', busy: null, talking: false, temper, pointer: null, cursor: null, user: { x: 0.4, y: 0.3 }, atUser: 0, occupied: false, userFocus: 0 });
    if (i * dt > 20) { if (out.place === 'user') on++; n++; }
  }
  return on / n;
}
/** What her mood does to the head's rhythm, as the engine works it out from the view (both windows run this one). */
export function restsWith(view: MoodView): HeadTemper {
  const head = new WindowHeadRhythm(); let temper: HeadTemper | null = null;
  head.set('mid');
  const frame = head.rhythm.frame.bind(head.rhythm);
  head.rhythm.frame = (dt, input) => { temper = { ...input.temper }; return frame(dt, input); };
  head.frame(1 / 60, OWNER, { view, lifeOn: true, temper: lifeParameters(view.snapshot, view.fatigue), owners: { contact: false, head: false, gazeAllowed: true, fatigueFace: false },
    adjusting: false, pulled: false, games: false, music: false, show: false, performing: false, asleep: false, activity: null, ownLife: null, face: { head: { pitch: 0, yaw: 0, roll: 0 } }, talking: false,
    pointer: null, eyes: null, user: { x: 0.4, y: 0.3 }, atUser: 0, eyesShown: null } as unknown as WindowHeadRhythmInput);
  return temper!;
}
