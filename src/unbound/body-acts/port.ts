/**
 * I-128: the door her replies' body words go through (speech-beat-player.ts): `spin` turns her once where she stands, `point` points at a
 * spot on your screen. How big, how quick and how near is hers (character.ts, from her card and her mood); which way she turns alternates.
 * What came of it goes back to the host (`report`): her mood, her next turn and her place follow from there (electron/unbound/body-acts.ts).
 * Full-screen only: the host offers these words only there, with the experimental switch on.
 */
import type { PerspectiveCamera } from 'three';
import type { MoodView } from '../../../shared/mood';
import type { BodyActReport } from '../../../shared/unbound/body-acts';
import { DEFAULT_DEPTH_M, MMD_UNIT_M } from '../../../shared/unbound/world';
import type { HandSide } from '../arm-ability';
import type { UnboundFigure } from '../figure';
import { bodyStyleOf, type BodyStyle } from './character';
import { PointAt, pointStyleFor, screenPoint } from './point';
import { pointInReach } from './point-goal';
import { TURN_KNOBS, turnSpecFor } from './turn';

export interface BodyActPort {
  /** Her mood view changed (her own character and mood pick how she does it). */
  mood(view: MoodView | null): void;
  /** False: not now (walking, a foot off the floor, no leg IK). */
  spin(): boolean;
  /** `across`, `down`: percent of your screen from the left and the top; `held`: hands something else of hers has now. False: not now (walking, the hand it takes is busy). */
  point(across: number, down: number, held?: readonly HandSide[]): boolean;
  /** Her hand down now (a stop, a new reply, something else takes her); a turn finishes. */
  lower(): void;
  /** True while a turn or a point plays. */
  readonly busy: boolean;
  /** The hand a point has or is about to take; null: none, or going down. */
  readonly pointing: HandSide | null;
}

const UNITS_PER_M = 1 / MMD_UNIT_M;
/** How far toward you from where she stands the plane lies that a screen spot is put on (m). */
const PLANE_TOWARD_YOU_M = 0.3;
/** Turning never brings her nearer than this share of her usual depth, however often you ask. */
const NEAREST_SHARE = 0.7;

/** How far a turn carries her toward you (m on her floor): more the closer she feels, nothing at her baseline. */
export function nearerBy(style: Readonly<BodyStyle>, from: { x: number; z: number }, eye: { x: number; z: number }): { x: number; z: number } {
  const dx = eye.x - from.x, dz = eye.z - from.z, away = Math.hypot(dx, dz), room = -from.z - DEFAULT_DEPTH_M * NEAREST_SHARE;
  const m = style.mood.close * (1 - style.reluctant) * Math.max(0, Math.min(TURN_KNOBS.nearM, TURN_KNOBS.nearShare * away, room));
  return away > 1e-6 && m > 0 ? { x: dx / away * m, z: dz / away * m } : { x: 0, z: 0 };
}

export function bodyActPort(figure: () => UnboundFigure | null, camera: PerspectiveCamera, report: ((result: BodyActReport) => void) | null = null): BodyActPort {
  let view: MoodView | null = null, dir: 1 | -1 = 1;
  const eyeM = () => ({ x: camera.position.x / UNITS_PER_M, y: camera.position.y / UNITS_PER_M, z: camera.position.z / UNITS_PER_M });
  const listen = (her: UnboundFigure) => {
    her.acts.onDone = act => queueMicrotask(() => { // after this frame: her place is the one she ended on
      const at = her.rootM, to = her.goalM; // a walk asked while she turned has its own place: she is not there yet
      report?.({ bodyAct: act, done: true, ...(act === 'spin' ? { place: { xM: at.x, depthM: -at.z }, ...(Math.hypot(to.x - at.x, to.z - at.z) > 0.01 ? { onward: true as const } : {}) } : {}) });
    });
  };
  /** She was asked and could not start; already busy with one is no failure, a body that never can is told anyway. */
  const refused = (act: BodyActReport['bodyAct'], never = false) => { const her = figure(); if (her && (never || !her.acts.turning)) report?.({ bodyAct: act, done: false, ...(never ? { never: true } : {}) }); return false; };
  return {
    mood: next => { view = next; },
    spin() {
      const her = figure(), style = bodyStyleOf(view);
      if (!her || !her.turnAround({ ...turnSpecFor(style.energy, dir, style), near: nearerBy(style, her.rootM, eyeM()) })) return refused('spin', her?.canTurn === false);
      listen(her);
      dir = dir > 0 ? -1 : 1;
      return true;
    },
    point(across, down, held = []) {
      const her = figure(), able = (['left', 'right'] as const).filter(hand => her && !her.hands.noHand(hand));
      if (her && !able.length) return refused('point', true); // first: walking or turning, this body still never can
      if (!her || (her.walking && !her.acts.turning)) return refused('point'); // asked during a turn: right after it
      const root = her.rootM, at = screenPoint(camera, across / 100, down / 100, (root.z + PLANE_TOWARD_YOU_M) * UNITS_PER_M);
      if (!at) return refused('point');
      const near: HandSide = at.x >= root.x * UNITS_PER_M ? 'left' : 'right'; // the spot on her left side: her left hand
      const side = able.includes(near) ? near : able[0]; // a body without that hand points with the one it has
      if (held.includes(side)) return refused('point'); // busy: not now. Her far hand would reach across her own face, or be seen going somewhere else
      listen(her);
      const eye = camera.position.clone(), aim = () => { const shoulder = her.hands.shoulder(side); return shoulder ? pointInReach(at, eye, shoulder, her.heading, side === 'left' ? 1 : -1) : at; };
      her.acts.pointAt(new PointAt(side, aim, eyeM(), pointStyleFor(bodyStyleOf(view))));
      return true;
    },
    lower: () => figure()?.acts.lower(),
    get busy() { const her = figure(); return !!her && (her.acts.turning || her.acts.pointing); },
    get pointing() { return figure()?.acts.pointingHand ?? null; },
  };
}
