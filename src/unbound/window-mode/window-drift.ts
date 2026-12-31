/**
 * I-078 step 4 (docs/claude/2026-12-23-falling-asleep.md): the window's side of how she goes under and comes round
 * (src/stage/drift-off.ts, made by window-sleep.ts only while 「慢慢睡过去」 is on). It tells the layer who she is now (mood against her
 * usual, her way of moving, 睡相, where you are), and lays its lids and its small face over hers: goals, eased by the figure's own slots.
 * Small window and full screen share it. A model without a slot simply does not show that part; lids need 能闭眼.
 */
import type { Bone, Camera } from 'three';
import { herMoodNow, type MoodView, type SleeperStyle } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import type { DriftOff } from '../../stage';
import type { WindowFace, WindowFaceFrame } from './window-face';
import type { WindowFaceRig } from './window-face-rig';

/** What her face lets this layer do now. */
export interface DriftFaceGates {
  /** Her lids may close (能闭眼, 自动表现, no picked face). */
  lids: boolean;
  /** Her face may show something small (自动表现, no picked face). */
  shows: boolean;
  /** She speaks or is about to: the smile leaves her mouth to her voice. */
  speaking: boolean;
  /** You two are talking: you type, she thinks, prepares or speaks. */
  talking: boolean;
  rig: Pick<WindowFaceRig, 'slots' | 'scales'> | null;
}
/** Those gates from her face as both modes have it. */
export function driftGates(face: Pick<WindowFace, 'fatigueEyelidsAllowed'>, rig: WindowFaceRig | null, view: MoodView | null, picked: boolean, speaking: boolean, talking: boolean): DriftFaceGates {
  const shows = view?.expressions === true && !picked;
  return { lids: shows && face.fatigueEyelidsAllowed(), shows, speaking, talking, rig };
}
export interface DriftFrame { readonly drift: DriftOff; readonly gates: DriftFaceGates }

const MIDDLE: SleeperStyle = Object.freeze({ size: 1, speed: 1 });
export function tellDrift(drift: DriftOff, now: { view: MoodView | null; style?: SleeperStyle | null; /** Her 睡相, -1..1. */ habit: number; camera: Camera; head: Bone | null; eyes: readonly Bone[]; talking: boolean; /** I-308: how deep her sleepy body nods. */ heavy?: number }): void {
  const { view } = now;
  drift.context = { mood: herMoodNow(view), style: now.style ?? MIDDLE, habit: now.habit, hurt: !!view?.snapshot?.hurt, who: view?.characterId, camera: now.camera, head: now.head, eyes: now.eyes, talking: now.talking, ...(now.heavy ? { heavy: now.heavy } : {}) };
}

/** What a face too sleepy for it lets go of: corners up, eyes smiling or wide. */
const AWAKE = ['mouthSmile', 'smileEyes', 'surprise', 'browUp'] as const satisfies readonly MorphSlot[];
/** I-308: her smile gone, her lids as heavy as the rest of her on the way to bed, and her mouth open over a yawn (the shapes the showcase yawns with), not while she speaks. */
export function withSleepy(face: WindowFaceFrame, { lids, yawn: open, slack, gates }: { lids: number; yawn: number; slack: number; gates: DriftFaceGates }): WindowFaceFrame {
  const softLids = Math.max(face.softLids, lids), expr = { ...face.expr };
  if (gates.shows) for (const slot of AWAKE) if (expr[slot]) expr[slot] = expr[slot]! * (1 - slack);
  if (!(open > 0.002) || !gates.shows || gates.speaking || !gates.rig) return { ...face, softLids, expr };
  for (const [slot, share] of [['a', 0.55], ['o', 0.35]] as const) {
    const index = gates.rig.slots[slot];
    if (index !== undefined) expr[slot] = Math.max(expr[slot] ?? 0, open * share * (gates.rig.scales.get(index) ?? 1));
  }
  return { ...face, softLids, expr };
}

/** Her face with this layer's lids and small face on it. */
export function withDrift(face: WindowFaceFrame, { drift, gates }: DriftFrame): WindowFaceFrame {
  const softLids = drift.lids(face.softLids, gates.lids), shows = drift.face, expr = { ...face.expr };
  const put = (slot: MorphSlot, value: number) => {
    const index = gates.rig?.slots[slot];
    if (!gates.shows || index === undefined || !(value > 0.002)) return;
    expr[slot] = Math.max(expr[slot] ?? 0, Math.min(1, value * (gates.rig!.scales.get(index) ?? 1)));
  };
  put('mouthSmile', shows.smile * (gates.speaking ? 0.3 : 1)); put('sad', shows.brow); put('browUp', shows.browUp);
  return { ...face, softLids, expr };
}
