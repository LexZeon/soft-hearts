/**
 * 尝出味道的脸: what she was fed is recognised a few seconds after the bite (shared/senses/feed-recognition.ts);
 * then her face and head answer it and come back. This is the one cue the host sends for it, on the reaction stage channel
 * (`desk:reaction`, shared/behaviors/reactions/stage.ts). Closed words and two numbers: never the food, its name or the picture.
 */
export const TASTES = ['loved', 'disliked', 'notFood'] as const;
export type Taste = typeof TASTES[number];

/** The ways each taste can show (choose.ts picks one by her character; curves.ts draws it). */
export const TASTE_WAYS = Object.freeze({
  loved: Object.freeze(['shine', 'beam', 'bashful'] as const),
  disliked: Object.freeze(['wince', 'wry', 'aside'] as const),
  notFood: Object.freeze(['tilt', 'double'] as const),
});
export type TasteWay = typeof TASTE_WAYS[Taste][number];

export interface TasteFaceCue {
  readonly id: string;
  readonly kind: 'taste';
  readonly taste: Taste;
  readonly way: TasteWay;
  /** Which side her head tilts or turns to: 1 her left, -1 her right. */
  readonly side: 1 | -1;
  /** How much of it shows, 0–1 (her character, mood and card; choose.ts). */
  readonly strength: number;
}

/** A taste cue from the host, or null when it is anything else. */
export function readTasteFaceCue(value: unknown): TasteFaceCue | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(',') !== 'id,kind,side,strength,taste,way' || v.kind !== 'taste') return null;
  if (typeof v.id !== 'string' || !/^[A-Za-z0-9._:-]{1,160}$/u.test(v.id)) return null;
  if (!(TASTES as readonly unknown[]).includes(v.taste)) return null;
  const taste = v.taste as Taste;
  if (!(TASTE_WAYS[taste] as readonly unknown[]).includes(v.way) || (v.side !== 1 && v.side !== -1)) return null;
  if (typeof v.strength !== 'number' || !Number.isFinite(v.strength) || v.strength <= 0 || v.strength > 1) return null;
  return { id: v.id, kind: 'taste', taste, way: v.way as TasteWay, side: v.side, strength: v.strength };
}
