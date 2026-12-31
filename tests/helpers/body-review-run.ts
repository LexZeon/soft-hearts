// c635 (docs/claude/2026-12-24-review-c634-636-body.md): her falling asleep on every kind of body, in the window's real frame loop
// (scripts/dev/i292-standing/loop.ts): the three bundled models and an odd one (the public Gene with no neck, one shoulder, no eye and no
// lower body of its own). A hand comes at a moment of the falling asleep, or her model is changed in the middle of it.
import { Quaternion, Scene } from 'three';
import type { FatiguePhase } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood/mood-runtime';
import { setFallingAsleepOn } from '../../shared/behaviors/falling-asleep';
import { EMPTY_CONTACT, type MoodContact } from '../../src/mood/mood-feedback';
import { standardSleepBones } from '../../src/unbound/model/standard-face';
import { standLoop } from '../../scripts/dev/i292-standing/loop';
import { listenBody, type ListenModel } from './window-listen-run';
import { faceView } from './window-face-fixture';

export type BodyModel = ListenModel | 'odd';
export const BODY_MODELS: readonly BodyModel[] = ['gene', 'mumi', 'one', 'odd'];
const LACKS: ReadonlySet<string> = new Set(['neck', 'shoulderLeft', 'eyeLeft', 'lowerBody']);

export interface SleepFrame { t: number; phase: FatiguePhase; stage: string; lids: number; turns: Quaternion[] }
export interface SleepAsk {
  seconds: number;
  /** Her fatigue phase by time; the hand's own waking (half awake for 12 s, two frames after it) goes over it. */
  phase: (t: number) => FatiguePhase;
  /** A hand on her head once she is in this stage of drifting off for `after` s, for `long` s. */
  hand?: { stage: string; after: number; long: number };
  /** Her model is loaded anew at this time (the same body stands in for the next one: the sleep layers start over, as the stage does it). */
  change?: number;
}

export async function sleepRun(model: BodyModel, fps: number, ask: SleepAsk): Promise<{ fps: number; frames: SleepFrame[]; handAt: number | null }> {
  setFallingAsleepOn(true);
  const g = await listenBody(model === 'odd' ? 'gene' : model), scene = new Scene(), frames: SleepFrame[] = [];
  let handAt: number | null = null, since: number | null = null;
  try {
    g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
    const bones = g.standard ? standardSleepBones(g.standard) : g.profile!;
    const profile = model !== 'odd' ? bones : { bone: ((slot: string) => LACKS.has(slot) ? undefined : (bones.bone as (s: string) => unknown)(slot)) as typeof bones.bone };
    const sleeper = { mesh: g.mesh, profile, baseY: -g.figure.floorUnits, hasNeck: model !== 'odd' };
    let view: MoodView | null = null, now: FatiguePhase = 'awake';
    const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed },
      { seconds: ask.seconds, fatigue: t => ask.phase(t), view: () => view! });
    loop.lively.sleep.attach(sleeper);
    try {
      for (let i = 0, changed = false; i <= Math.round(fps * ask.seconds); i++) {
        const t = i / fps, stage = loop.lively.sleep.driftState?.stage ?? 'none';
        if (ask.hand && handAt === null) { since = stage === ask.hand.stage ? since ?? t : null; if (since !== null && t - since >= ask.hand.after) handAt = t; }
        const touched = handAt !== null && t < handAt + ask.hand!.long;
        now = handAt !== null && t >= handAt + 2 / fps && t < handAt + 12 ? 'micro-awake' : ask.phase(t);
        const made = faceView({ primary: 'calm', companion: null, phase: now, F: now === 'awake' ? 0.2 : 0.9 });
        view = { ...made, fatigue: { ...made.fatigue!, phase: now, W: now === 'micro-awake' ? 0.1 : 0 } } as MoodView;
        loop.face.setContact(touched ? { ...EMPTY_CONTACT, contact: true, x: 0.1, y: 0.2 } as MoodContact : null);
        if (ask.change !== undefined && t >= ask.change && !changed) { changed = true; loop.lively.sleep.attach(sleeper); }
        const f = loop.step(t);
        frames.push({ t, phase: now, stage: loop.lively.sleep.driftState?.stage ?? 'none', lids: g.body.life.patLids, turns: f.turns });
      }
    } finally { loop.close(); }
  } finally { g.close(); setFallingAsleepOn(null); }
  return { fps, frames, handAt };
}
/** The most her lids move in one frame. */
export const lidStep = (frames: readonly SleepFrame[]): number => frames.slice(1).reduce((m, f, i) => Math.max(m, Math.abs(f.lids - frames[i].lids)), 0);
