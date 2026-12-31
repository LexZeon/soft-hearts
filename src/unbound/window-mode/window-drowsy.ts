/**
 * 困了的脸 in her window (row 36): the companion's drowsy face (src/stage/mmd/mood.ts drowsyFrame) on this model's slots: troubled
 * brows, half lids, the chin down a little. Moved out of window-face.ts as it was; WindowFace gives the facts and mixes what comes back.
 * Pure: no DOM, no three.js objects.
 */
import { DROWSY_PHASES, DrowsyExpression } from '../../stage';
import type { MoodFeedback } from '../../mood';
import type { MoodView } from '../../../shared/mood';
import { headHeld, type FaceBlocks, type WindowFaceRig } from './window-face-rig';

export interface WindowDrowsyFacts {
  view: MoodView | null;
  rig: WindowFaceRig | null;
  /** The model's card has the drowsy face on. */
  allowed: boolean;
  blocks: FaceBlocks;
  /** Counts the models this face was attached to: another model starts over. */
  generation: number;
  feedback: ReturnType<MoodFeedback['frame']> | null;
  /** The tired lids drawn this frame. */
  tiredLids: number;
  /** A hand on her has her face. */
  direct: boolean;
  shown: boolean; adjusting: boolean; headPicked?: boolean;
  /** 试一下 困的脸 (batch 7): holds the drowsy phase a moment; the face eases back out by itself. */
  trying: boolean;
}
export interface WindowDrowsyFrame { headX: number; brow: number; eyeShape: number; active: boolean }
const NONE: Readonly<WindowDrowsyFrame> = Object.freeze({ headX: 0, brow: 0, eyeShape: 0, active: false });

export class WindowDrowsy {
  private readonly expression = new DrowsyExpression();
  get active(): boolean { return this.expression.active; }
  reset(): void { this.expression.reset(); }

  frame(dt: number, facts: WindowDrowsyFacts): Readonly<WindowDrowsyFrame> {
    const { view, rig, feedback: fb } = facts, phase = facts.trying ? 'drowsy' : view?.fatigue?.phase, F = facts.trying ? 0.9 : view?.fatigue?.F;
    if (!rig?.drowsy || !view || !facts.allowed || view.expressions !== true || !view.characterId || !view.token
      || typeof F !== 'number' || !Number.isFinite(F) || F < 0 || F > 1 || !DROWSY_PHASES.includes(phase ?? '')
      || (phase !== 'drowsy' && !this.expression.active)) { this.expression.reset(); return NONE; }
    const authored = !!view.behavior?.state || !!view.behavior?.reaction, free = !facts.direct && !facts.adjusting;
    const face = !facts.blocks.face && free && !authored && (view.snapshot.intensity.expression ?? 0) > 0;
    const head = !headHeld(facts.blocks.head, facts.headPicked) && free && !view.gesture && (view.snapshot.intensity.posture ?? 0) > 0;
    const lids = Math.max(fb?.eyelids ?? 0, facts.tiredLids);
    const frame = this.expression.frame(dt, { scope: JSON.stringify([view.characterId, view.token, facts.generation]), verified: facts.shown, phase: phase ?? null, F,
      headAllowed: head, browAllowed: face && rig.drowsy.brow && (fb?.sadness ?? 0) === 0, eyeAllowed: face && rig.drowsy.eye && (fb?.smile ?? 0) === 0,
      finalClosure: Number.isFinite(lids) ? Math.min(1, Math.max(0, lids)) : 0 });
    return { headX: frame.headX, brow: frame.brow, eyeShape: frame.eyeShape, active: frame.active };
  }
}
