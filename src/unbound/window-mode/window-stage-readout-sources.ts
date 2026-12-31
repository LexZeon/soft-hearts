/**
 * What the window stage lends its canvas readouts (window-readouts.ts), split out of window-stage.ts so that file stays small. Every entry is a
 * getter that reads the stage's own part when developer mode (or a smoke) asks; nothing here holds state or writes anything.
 */
import type { PerspectiveCamera } from 'three';
import type { WindowFace } from './window-face';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowBody } from './window-body';
import type { WindowGames } from './window-games';
import type { WindowLiveliness } from './window-liveliness';
import type { WindowMotions } from './window-motions';
import type { WindowOwnLife } from './window-own-life';
import type { WindowPace } from './window-pace';
import type { WindowPhysics } from './window-physics';
import type { WindowBlushState } from './window-blush';
import type { WindowStageTools } from './window-stage-tools';
import type { IdleHold } from '../motion/unbound-idle';
import type { ReadoutSources } from './window-readouts';
import { cameraKey } from './window-region-readout';
import { readStageFlags, stageDiagnosticsForced } from '../../stage';

/** The stage's parts the readouts read; mutable ones are thunks, the readonly ones are the parts themselves. */
export interface ReadoutStageParts {
  region: NonNullable<ReadoutSources['region']>;
  camera(): PerspectiveCamera;
  size(): { width: number; height: number };
  presence(): number;
  speaking(): boolean;
  inputBlocked(): boolean;
  body(): WindowBody | null;
  faceRig(): WindowFaceRig | null;
  idleHold(): IdleHold;
  tools: WindowStageTools; face: WindowFace; pace: WindowPace; motions: WindowMotions; physics: WindowPhysics; ownLife: WindowOwnLife;
  blush: WindowBlushState; lively: WindowLiveliness; games: WindowGames;
}

/** The canvas readouts are written for developer mode, the URL's diagnostics flag (the smokes and the pretrial) or a test that asks, as the old stage's were. */
export function windowDiagnosticsOn(developerMode: () => boolean): () => boolean {
  let flags: ReturnType<typeof readStageFlags> | null = null;
  return () => stageDiagnosticsForced() || developerMode() || (flags ??= readStageFlags(typeof location === 'undefined' ? '' : location.search)).diagnostics;
}

export function windowReadoutSources(s: ReadoutStageParts): ReadoutSources {
  return { region: () => s.region(), cameraKey: () => cameraKey(s.camera(), s.size().width, s.size().height),
    presence: () => s.presence(), guard: () => s.tools.guard, mood: () => s.face.moodReadout, pinch: () => s.face.pinchReadout, soft: () => s.body()?.figure.softState ?? null, clips: () => s.motions.readouts(),
    clock: () => ({ speaking: s.speaking(), waitingForReply: s.face.thinkingActive, inputBlocked: s.inputBlocked(), pace: s.pace.getState() }),
    blink: () => { const slot = s.faceRig()?.slots.blink, mesh = s.body()?.figure.mesh; return slot !== undefined && mesh ? mesh.morphTargetInfluences?.[slot] ?? 0 : 0; },
    closure: () => { const rig = s.faceRig(), influences = s.body()?.figure.mesh.morphTargetInfluences; return rig && influences ? Math.min(1, (['blink', 'smileEyes', 'jitome'] as const).reduce((sum, slot) => sum + (rig.slots[slot] !== undefined ? influences[rig.slots[slot]!] ?? 0 : 0), 0)) : 0; },
    physics: () => s.physics.readout(s.camera(), s.size()),
    crying: () => ({ frame: s.ownLife.crying.latest as Record<string, unknown> | null, support: s.blush.painter?.tearsReason ?? '', surface: s.blush.painter?.tearsSurface ?? null }),
    poseTime: () => performance.now() / 1000, proceduralLife: () => s.lively.life.diagnostics(performance.now()), headRhythm: () => s.lively.headRhythm.diagnostics(), herLife: () => s.ownLife.herLife.diagnostics(performance.now()),
    rps: () => s.games.rpsState(), music: () => s.ownLife.music.readout(), idleHold: () => s.idleHold().readoutStill() };
}
