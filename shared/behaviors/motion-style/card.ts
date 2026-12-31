/**
 * I-302 (docs/claude/2026-12-25-more-i302.md): the numbers her card itself gives her way of moving, beside her dispositions: how big her
 * card says she moves (intensity.posture), how playful, and what her mood rests at (baseline). Any character's card, the bundled ones
 * and the user's own alike; a default card (or none) gives exactly 1 everywhere. Pure.
 */
import type { MotionAxis, MotionStyleKnobs, CardTrait } from './knobs';

/** The part of the card's mood parameters that is read. */
export interface MotionCard {
  readonly baseline?: Readonly<Partial<Record<'D' | 'N' | 'E' | 'C', number>>> | null;
  readonly intensity?: Readonly<{ posture?: number; playful?: number }> | null;
}

/** A card number as its distance from the default 50, -1..1; unreadable: 0. */
const off = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? Math.max(-1, Math.min(1, (n - 50) / 50)) : 0;

export function cardTraits(card: MotionCard | null | undefined): Readonly<Record<CardTrait, number>> {
  const b = card?.baseline, i = card?.intensity, D = off(b?.D);
  return { posture: off(i?.posture), playful: off(i?.playful), vigour: (D + off(b?.E)) / 2, quickness: (D + off(b?.N)) / 2, tension: off(b?.C) };
}

/** One axis of her card: 1 plus each trait times its slope (not yet kept in range: the dispositions multiply first). */
export function cardFactor(axis: MotionAxis, traits: Readonly<Record<CardTrait, number>>, knobs: MotionStyleKnobs): number {
  let f = 1;
  for (const [trait, slope] of Object.entries(knobs.card[axis]) as [CardTrait, number][]) f += slope * traits[trait];
  return f;
}
