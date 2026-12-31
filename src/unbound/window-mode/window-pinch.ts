/**
 * I-154 batch 3, row 22 捏脸: the companion's cheek pinch (src/mood/cheek-pinch-feedback.ts CheekPinchMotion) on Unbound's engine in the
 * companion window. The same layer with the same inputs (the pinch from the companion's own touch input, her mood, the card's strengths,
 * her picked pinch face), so she answers a pinch the way she does on the old stage: her head follows your fingers (turns, tilts, shifts),
 * her body a little more the farther you pull, and the face she picked for this pinch (a smile, a squint).
 *
 * What is different, on purpose: nothing here writes a bone. CheekPinchMotion's own critically damped springs (ω 18) already ease every
 * channel, and its frame becomes goals: the head's turn → the head goal, the body's turn → the upper body goal, the head's shift on screen
 * → a neck bend that carries her head the same way, the body's shift → her hips (lateral, vertical; she never walks here). The figure's
 * springs then carry those. So letting go eases back, a new pinch starts from where she is, and nothing can jump.
 * Pure: no DOM, no three.js objects.
 */
import { CheekPinchMotion, cheekSessionOf, pinchFacePick, readTouchFace, type MoodContact } from '../../mood';
import type { MoodView } from '../../../shared/mood';
import { PERFORMANCE_KNOBS } from '../../../shared/behaviors/performance';
import { earlyOn } from '../../../shared/foundation/early-features';
import type { Rot } from '../motion/generator';

/**
 * How far her head moves per radian of neck bend, as a share of her height (measured on the bundled Gene in the window: a 0.2 rad neck roll
 * moves her head 6.9 px of a ~430 px figure): a head shift on screen becomes a neck bend of shift / this.
 */
export const PINCH_NECK_REACH = 0.08;

export interface WindowPinchFrame {
  head: Rot; torso: Rot; neck: Rot;
  /** Her hips (m, her frame: lateral + = her left = your right as she faces you; vertical + = up). */
  pelvis: { lateral: number; forward: number; vertical: number };
  /** The picked pinch face (0..1, after the card's expression strength): a smile and a squint. */
  smile: number; lids: number;
  /** Anything of the pinch still shows (held, or easing back): the idle and the drowsy face step aside, as the companion's do. */
  active: boolean;
}
const ZERO: Rot = Object.freeze({ pitch: 0, yaw: 0, roll: 0 }) as Rot;
export const NO_PINCH: Readonly<WindowPinchFrame> = Object.freeze({ head: ZERO, torso: ZERO, neck: ZERO, pelvis: Object.freeze({ lateral: 0, forward: 0, vertical: 0 }),
  smile: 0, lids: 0, active: false });

// T-1004: a reversible study. The switch and its numbers are PERFORMANCE_KNOBS.cheekPeek (default off); tests may override the switch (null: back to the knob). No setting or mood state is written.
const KNOB = PERFORMANCE_KNOBS.cheekPeek;
let peekOverride: boolean | null = null;
export const cheekPeekStudyOn = (): boolean => peekOverride ?? (KNOB.enabled || earlyOn('cheek-peek'));
export function setCheekPeekStudyEnabled(on: boolean | null): void { peekOverride = on === null ? null : on === true; }

type Press = NonNullable<MoodContact['pinch']>;
/**
 * One held press. `id`/`at`: its own answer once seen. `other`: the latest pick time of another touch's answer seen before that (judged
 * against `at`). Its identity is the tracked hit point's session (`spot`): a press without one is never relaxed (DeepSeek c597 items 3 and 4).
 */
type Peek = { id: string; at: number; other: number; spot: Press['spot']; side: 'left' | 'right'; x: number; y: number; elapsed: number; spent: boolean };

export class WindowPinch {
  private peek: Peek | null = null;
  /** The answer shown for the held press, and the session it named. */
  private shown: { spot: NonNullable<Press['spot']>; session: string; face: NonNullable<MoodView['touchFace']> } | null = null;
  private readonly motion = new CheekPinchMotion();
  /** The pinch layer's own frame and the input it was given (the developer readout, window-readouts.ts). */
  latest: Record<string, unknown> | null = null;

  /** Another conversation or character, a lost scope, another model: the old pinch is gone (what shows eases back through the figure's springs). */
  reset(): void { this.motion.reset(); this.latest = null; this.shown = null; this.resetStudy(); }

  /** Observe every contact, including a hard pull and return between two animation frames. */
  observe(input: MoodContact['pinch']): void {
    if (!cheekPeekStudyOn()) { this.resetStudy(); return; }
    if (!input?.pinching || (input.side !== 'left' && input.side !== 'right')) {
      this.peek = null;
      return;
    }
    const { side, spot, x, y } = input;
    if (!this.peek || this.peek.side !== side || this.peek.spot !== spot) {
      this.peek = { side, spot, x, y, id: '', at: 0, other: -Infinity, elapsed: 0, spent: false };
    }
    const p = this.peek;
    // Frozen head widths. Leave margin below the first rounded strength change (~0.222).
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x, y) > KNOB.maxHead) p.spent = true;
    if (Math.hypot(x - p.x, y - p.y) > KNOB.moveHead) {
      if (p.elapsed > KNOB.stillS) p.spent = true;
      p.x = x; p.y = y; p.elapsed = 0;
    }
  }

  private resetStudy(): void { this.peek = null; }
  cancelPeek(): void { if (this.peek) this.peek.spent = true; }

  /**
   * The host's answer for the press held now. The hold went on in another context (CheekPinchTracker.renew: the same hit point, another
   * session): until the host answers the new session the last answer stands, so her face does not let go under a hand that never did.
   */
  private answer(view: MoodView, pinch: MoodContact['pinch']): unknown {
    const spot = pinch?.pinching ? pinch.spot : null, session = spot ? cheekSessionOf(spot) : undefined;
    if (!spot || !session) { this.shown = null; return view.touchFace; }
    const face = readTouchFace(view.touchFace);
    if (face?.kind === 'pinch' && face.session === session) { this.shown = { spot, session, face }; return face; }
    return this.shown?.spot === spot && this.shown.session !== session ? { ...this.shown.face, session } : view.touchFace;
  }

  /** Relax only a chosen beam. Never override a blink, retarget eyes or add a smile. */
  private heldSquint(dt: number, view: MoodView, answer: unknown, faceBlocked: boolean): number {
    const p = this.peek, face = readTouchFace(answer);
    if (!p || p.spent) return 1;
    // An answer nobody can read: what it belongs to is unknown, so it counts as something new on her face.
    if (faceBlocked || (answer && !face) || !view.expressions || view.snapshot.intensity.expression <= 0 ||
      view.fatigue?.sleeping || (view.fatigue?.phase && view.fatigue.phase !== 'awake')) {
      p.spent = true;
      return 1;
    }
    // DeepSeek c597 items 3 and 4: only a press with a tracked hit point has an identity to tell its own answer by (every press the companion's
    // touch input makes has one). Without it, what an answer belongs to is a guess: the press is never relaxed (less relaxing, never wrong).
    const session = p.spot ? cheekSessionOf(p.spot) : undefined;
    if (!session) return 1;
    if (!face || face.kind !== 'pinch' || face.face !== 'beam') {
      // Her beam was replaced or cleared: this response is over. DeepSeek c597 item 2: an answer picked before the press's own is an earlier
      // touch's, arriving late; it does not spend the press, before or after the press's own answer was recognised.
      if (p.id) { if (!face || face.at >= p.at) p.spent = true; }
      else if (face && face.kind !== 'pinch') p.other = Math.max(p.other, face.at); // another touch's answer: judged once this press's own comes
      return 1;
    }
    if (!p.id) {
      // Only this press's own answer. A new press can precede the reply to its predecessor: never take that one.
      if (face.id !== 'touch-pinch-' + session) return 1;
      p.id = face.id; p.at = face.at;
      // DeepSeek c596 item 4: another touch's answer belongs to when it was picked. Picked before this press's own answer (the host's first word
      // on this press), it is an earlier touch's, arriving late; picked at or after it, a new touch during the press, which spends it.
      if (p.other >= p.at) { p.spent = true; return 1; }
    }
    if (p.id !== face.id || p.at !== face.at) { if (face.at >= p.at) p.spent = true; return 1; } // a new pick spends it; an earlier one is late
    p.elapsed = Math.min(KNOB.stillS + KNOB.easeS, p.elapsed + Math.min(0.1, dt));
    const u = Math.max(0, (p.elapsed - KNOB.stillS) / KNOB.easeS);
    return 1 - KNOB.relax * u * u * (3 - 2 * u);
  }

  /**
   * `heightM`: her height (m), for the shifts. Without a mood view she is not answered (the companion's animateCheekPinch needs one too);
   * a picked expression owns her face (`faceBlocked`: the pinch face is not shown, the head still follows), a picked head motion her head.
   */
  frame(dt: number, contact: MoodContact, view: MoodView | null, heightM: number, blocks: { face: boolean; head: boolean }): WindowPinchFrame {
    if (!view) { this.reset(); return NO_PINCH; }
    const s = view.snapshot, pinch = contact.pinch, answer = this.answer(view, pinch);
    // The host can still be answering press A while the hand already holds press B: an answer is used only for the press it names.
    const pick = pinchFacePick(answer, pinch?.pinching && pinch.spot ? cheekSessionOf(pinch.spot) : undefined);
    if (cheekPeekStudyOn()) {
      if (dt > 0 && Number.isFinite(dt)) {
        this.observe(pinch);
        const weight = this.heldSquint(dt, view, answer, blocks.face);
        if (pick && weight < 1) pick.eyelids *= weight;
      }
    } else if (this.peek) this.resetStudy();
    const f = this.motion.frame(dt, pinch ?? { pinching: false, x: 0, y: 0, side: null }, {
      mood: s.primary, posture: s.intensity.posture, face: view.expressions ? s.intensity.expression : 0,
      playful: s.intensity.playful, sensitivity: view.parameters.sensitivity.O,
      pick, // I-136: her face for this pinch is the pick from her mood numbers and character
    });
    this.latest = { ...f, pinching: pinch?.pinching ?? false, side: pinch?.side ?? null, inputX: pinch?.x ?? 0, inputY: pinch?.y ?? 0 };
    const active = Object.values(f).some(value => value !== 0);
    if (!active) return NO_PINCH;
    const h = Number.isFinite(heightM) && heightM > 0 ? heightM : 1.6, head = !blocks.head;
    // The head's shift on screen (right +, up +; height ratios) as a neck bend that carries it there (a roll to your right moves it right;
    // down is the chin a little down), and the head turns back by the same, so the shift reads as a shift and not as more tilt.
    const neckRoll = f.headOffsetX / PINCH_NECK_REACH, neckPitch = -f.headOffsetY / PINCH_NECK_REACH * 0.5;
    // The companion's local Euler (x pitch, y yaw, z roll) → the figure's goals (roll's sign as window-face.ts maps the mood's head).
    return {
      head: head ? { pitch: f.headX - neckPitch, yaw: f.headY, roll: -f.headZ - neckRoll } : ZERO,
      torso: { pitch: f.bodyX, yaw: f.bodyY, roll: -f.bodyZ },
      neck: head ? { pitch: neckPitch, yaw: 0, roll: neckRoll } : ZERO,
      pelvis: { lateral: f.bodyOffsetX * h, forward: 0, vertical: f.bodyOffsetY * h },
      smile: blocks.face ? 0 : f.smile, lids: blocks.face ? 0 : f.eyelids, active: true,
    };
  }
}
