/** What the small window tells the host (noteJournalFact 'caught-looking'): one closed word, nothing about you or your cursor. */
export const CAUGHT_FACTS = ['met', 'blush'] as const;
export type CaughtFact = typeof CAUGHT_FACTS[number];
export function parseCaughtFact(value: unknown): CaughtFact | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1) return null;
  const event = (value as { event?: unknown }).event;
  return (CAUGHT_FACTS as readonly unknown[]).includes(event) ? event as CaughtFact : null;
}

/** I-309 B19: her next chat turn hears it once, as a fact (UnboundHistory.bodyFact). */
export const CAUGHT_TURN_FACT = '你刚才偷看用户，被用户的鼠标逮到了。';
