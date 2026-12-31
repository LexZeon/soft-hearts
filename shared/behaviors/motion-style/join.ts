/**
 * I-302 round 1: the join for the layers that already read the card's numbers (docs/claude/2026-12-15-i302-motion-style.md). Their
 * formulas stay as they are; what they read passes through here, times the join's factors (set minus derived dispositions through the
 * table in knobs.ts). Every function hands back its input itself (the same object) when the factors are neutral, so a character nobody
 * dragged a slider for gets exactly what she got before, object for object, frame for frame.
 *
 *  - Her mood view (`joinedMoodView`): the card's intensity.expression and posture (continuous expression and procedural life read them:
 *    the face's amount, breath and sway and the head's small moves; the automatic body motion's gate reads posture > 0, kept), the chat
 *    gesture's strength (its own cap kept: chatGestureStrengthFor), the idle gesture's size and pace (its own bounds kept).
 *  - The head's rhythm reads `join.often` and `join.speed` itself (src/stage/head-rhythm.ts headTemper).
 * A move the model cannot do stays undone: these only scale amounts the layers then hand to the model's own parts. Pure.
 */
import type { MoodView } from '../../mood';
import { chatGestureStrengthFor } from '../../actions';
import { styledIdleGesture } from '../idle-gesture/perform';
import { isNeutral, motionStyleOf, storedFor, type MotionFactors, type MotionStyle } from './style';
import type { Dispositions } from './knobs';

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

/** The card's intensity numbers (0–100) a layer reads, times the join's size (still 0–100). Neutral: the same object. */
export function joinedIntensity<T extends { expression?: number; posture?: number }>(intensity: T, join: Pick<MotionFactors, 'size'>): T {
  if (!intensity || join.size === 1) return intensity;
  const scale = (n: number | undefined) => typeof n === 'number' && Number.isFinite(n) ? clamp(n * join.size, 0, 100) : n;
  return { ...intensity, expression: scale(intensity.expression), posture: scale(intensity.posture) };
}

let lastIn: MoodView | null = null, lastJoin: MotionFactors | null = null, lastOut: MoodView | null = null;
/**
 * Her mood view as the layers that read the card see it. Neutral factors (nobody dragged a slider, or the join knob off): `view` itself.
 * The same view and factors twice: the same object (the stage compares views by identity).
 */
export function joinedMoodView<V extends MoodView | null>(view: V, join: MotionFactors | null | undefined): V {
  if (!view || !join || isNeutral(join)) return view;
  if (view === lastIn && join === lastJoin && lastOut) return lastOut as V;
  const snapshot = view.snapshot, intensity = snapshot?.intensity ? joinedIntensity(snapshot.intensity, join) : snapshot?.intensity;
  const gesture = view.gesture ? { ...view.gesture, strength: chatGestureStrengthFor(view.gesture.strength, join.size) } : view.gesture;
  const idle = view.idleGesture ? styledIdleGesture(view.idleGesture, join.size, join.speed) : view.idleGesture;
  const out = { ...view, ...(snapshot ? { snapshot: { ...snapshot, intensity } } : {}), gesture, ...(view.idleGesture ? { idleGesture: idle } : {}) } as MoodView;
  lastIn = view; lastJoin = join; lastOut = out;
  return out as V;
}

/**
 * One mood view from the host and the owner's dispositions as the host keeps them: her way of moving (null without a view) and the view
 * joined for the layers that read the card (the stage's setMood; nothing dragged for this character: `hostView` itself). `derive` is
 * deriveDispositions (shared/mood), handed in by the caller (this folder does not import shared/mood: see knobs.ts).
 */
export function styleForMood<V extends MoodView | null>(hostView: V, dispositions: Parameters<typeof storedFor>[0],
  derive: (card: V extends null ? never : NonNullable<V>['parameters']) => Dispositions): { style: MotionStyle | null; view: V } {
  if (!hostView) return { style: null, view: hostView };
  const id = hostView.characterId ?? null;
  const style = motionStyleOf({ derived: derive(hostView.parameters as never), stored: storedFor(dispositions, id), characterId: id, card: hostView.parameters });
  return { style, view: joinedMoodView(hostView, style.join) };
}
