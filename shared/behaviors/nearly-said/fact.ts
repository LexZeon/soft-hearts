/** What her window tells the host (noteJournalFact 'nearly-said'): closed words. Never what you wrote, nor how long it was. */
import type { PutAway } from './watch';
export type NearlyFact = 'once' | 'again' | 'long' | 'said';
const FACTS: readonly NearlyFact[] = ['once', 'again', 'long', 'said'];
export const nearlyFactOf = (away: PutAway): NearlyFact => away.times > 1 ? 'again' : away.long ? 'long' : 'once';
export function parseNearlyFact(value: unknown): NearlyFact | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1) return null;
  const event = (value as { event?: unknown }).event;
  return (FACTS as readonly unknown[]).includes(event) ? event as NearlyFact : null;
}
/** Her next chat turn hears it once, as what happened (UnboundHistory.bodyFact); what she makes of it is hers. */
export const NEARLY_TURN_FACT: Readonly<Record<Exclude<NearlyFact, 'said'>, string>> = Object.freeze({
  once: '用户刚才在输入框里写了一句话，又删掉了，没给你看。',
  again: '用户刚才在输入框里写了又删、删了又写，最后没给你看。',
  long: '用户刚才在输入框里写了一大段话，又全删掉了，没给你看。',
});
