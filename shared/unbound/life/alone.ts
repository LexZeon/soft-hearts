/** Two small parts of the life host (host.ts): the ledger of one that is on its own, and the scripted day of the developer panel's 「快进」. */
import { BodyHoldLedger } from '../../actions';

/** I-279: a life host on its own (a test, another character on the stage) keeps its own ledger: her sleep, your pull and her peek hold it. */
export function ownBody(asleep: () => boolean, pulled: () => boolean, peek: () => boolean): BodyHoldLedger {
  const body = new BodyHoldLedger();
  body.probe('sleep', asleep); body.probe('pull', pulled); body.probe('peek', peek);
  return body;
}
export const FAST_PHASES = Object.freeze([
  { words: '快进：你在忙', doing: 'busy' as const, idle: 3, A: null },
  { words: '快进：你停下来了', doing: 'paused' as const, idle: 120, A: null },
  { words: '快进：她困了', doing: 'paused' as const, idle: 200, A: 0.85 },
  { words: '快进：平常', doing: 'unknown' as const, idle: null, A: null },
]);
