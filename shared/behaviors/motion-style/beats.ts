/**
 * I-302: the how-often that spaces her speech beats (src/wiring/motion-style-wiring.ts). It takes both halves of her way of moving, as the
 * stage does: her dispositions as the host keeps them and her card's numbers from the mood view. Each arrives on its own; a card of
 * another character is not used. Pure but for what it remembers.
 */
import type { ReactionDispositionsView } from '../../mood';
import type { MotionCard } from './card';
import { motionStyleOf, storedFor, styleOwn } from './style';

export class BeatsOften {
  private kept: ReactionDispositionsView | null = null;
  private mood: { characterId?: string | null; parameters?: MotionCard | null } | null = null;
  dispositions(view: ReactionDispositionsView | null): number { this.kept = view; return this.value(); }
  seen(mood: { characterId?: string | null; parameters?: MotionCard | null } | null): number { this.mood = mood; return this.value(); }
  /** 1 while the switch is off, or before her dispositions are here. */
  private value(): number {
    const view = this.kept;
    if (!view?.values) return 1;
    const card = this.mood && this.mood.characterId === view.characterId ? this.mood.parameters : null;
    return styleOwn(motionStyleOf({ derived: view.derived, stored: storedFor(view, view.characterId), characterId: view.characterId, card })).often;
  }
}
