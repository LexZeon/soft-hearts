/**
 * Missing you, as every closeness and every look at you reads it (2026-12-23, docs/claude/2026-12-23-longing-near.md). Beside the labels
 * (mood-label.ts) because parts on every side need it; the mood part hands it on with its other readings (shared/mood/reading.ts). Pure.
 */
import type { MoodLabel } from './mood';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, fallback: number): number => typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** What missing you is read from (the parts of MoodSnapshot; anything absent: not missing you, not hurt). */
export interface MissingYouSource { primary?: string; under?: string; longing?: number; hurt?: { kind?: string } | null }

/** She has been hurt: it shows (I-263), or the moment's label is the one a hurt gives. */
export const hurtNow = (s: MissingYouSource | null | undefined): boolean => !!s?.hurt || isHurtLabel(s?.primary);
export const isHurtLabel = (label: unknown): boolean => label === 'upset' || label === 'disappointed';

/** How strongly longing (0..100) draws her to you, 0..1: from nothing, quick at first, never less for more. No step where the label changes. */
const PULL_SCALE = 25, PULL_END = 1 - Math.exp(-100 / PULL_SCALE);
export const missingPull = (longing: unknown): number => (1 - Math.exp(-clamp(finite(longing, 0), 0, 100) / PULL_SCALE)) / PULL_END;

/**
 * What of her boredom still draws her eyes off you while she misses you: what she wants then is you (the two grow together while you are
 * away). Same scale in and out. Hurt: all of it, as ever.
 */
export const boredomLeft = (bored: number, longing: unknown, hurt: boolean | undefined): number => hurt ? bored : bored * (1 - missingPull(longing));

/**
 * Missing you as her closeness reads it (2026-12-23, docs/claude/2026-12-23-longing-near.md): `label` is what she would be called without it,
 * `pull` how much it adds. The names 想念 and 难过 themselves say nothing about distance. Hurt: no pull, and the
 * hurt's own label, also on a card whose label rules cannot show it (a very low evidence.level).
 */
export function missingYou(s: MissingYouSource | null | undefined): { label: MoodLabel | undefined; pull: number } {
  const missing = s?.primary === 'longing' || s?.primary === 'sad', hurt = hurtNow(s);
  const label = hurt ? (isHurtLabel(s?.primary) ? s?.primary : s?.hurt?.kind === 'cross' ? 'upset' : 'disappointed') : missing ? s?.under ?? 'calm' : s?.primary;
  return { label: label as MoodLabel | undefined, pull: hurt ? 0 : missingPull(s?.longing) };
}
