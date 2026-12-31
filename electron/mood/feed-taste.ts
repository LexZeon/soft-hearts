import { FEED_MOOD_REASONS } from '../../shared/senses';
import type { FeedTaste } from '../../shared/initiative';

/**
 * #32: I-019 recognized what she was fed (electron/senses/feed-recognition/host.ts: id feed-taste-<session>): the next snack's sounds may lean
 * on it for a while (shared/behaviors/feed-cue/knobs.ts tasteMinutes). Only the category, never the food or the picture. Null: another lift.
 */
export function feedTasteOf(lift: { id: string; reason: string }): FeedTaste | null {
  if (typeof lift?.id !== 'string' || !lift.id.startsWith('feed-taste-')) return null;
  return lift.reason === FEED_MOOD_REASONS.loved ? 'loved' : lift.reason === FEED_MOOD_REASONS.disliked ? 'disliked' : lift.reason === FEED_MOOD_REASONS.notFood ? 'notFood' : null;
}
