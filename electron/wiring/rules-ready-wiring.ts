// The word rules of a chat turn, got ready while nothing is said (docs/claude/2026-12-27-rules-speed.md). Every message is read by a row of word rules in
// the main process before her brain gets it; the first one paid for getting them all ready. Here each reader is used once on a made-up sentence,
// a few milliseconds at a time with time for everything else between, a little after the start. Nothing is stored, sent or changed by it, and a
// reader that is not ready yet says the same, only later. A rule keeps what was compiled for it as long as the app runs, so once is enough.
// - Only readers that take a text and give back what it says. One that throws is left out; the next one runs.
// - The timers never keep the app from quitting.
import { EN, SAFETY_RULE_STEPS, ZH } from '../../shared/safety/rules-ready';
import { matchTakeMeThere } from '../../shared/initiative/take-me-there';
import { timedCancelRanges } from '../../shared/behaviors/moments/said-when';
import { listenWatchRefuses, matchListenAsk } from '../../shared/senses/listen-ask';
import { scanLookRequest } from '../../shared/senses/look-request';
import { turnSettingsMentioned } from '../brain/chat-settings';
import { askedSenses } from '../senses/sense-cards';

const READERS: readonly ((text: string) => unknown)[] = [matchTakeMeThere, timedCancelRanges, scanLookRequest, listenWatchRefuses, matchListenAsk, askedSenses, turnSettingsMentioned];
export const ruleSteps = (): readonly (() => void)[] => [...SAFETY_RULE_STEPS, ...READERS.flatMap(read => [ZH, EN].map(text => () => { read(text); }))];

/** How long after the start, and how long between two of them. */
const FIRST_MS = 2_500, GAP_MS = 60;
type Later = (run: () => void, ms: number) => { unref?(): void } | number;

/** Runs `steps` one at a time, each on its own timer. */
export function readyRules(steps: readonly (() => void)[] = ruleSteps(), later: Later = setTimeout): void {
  const next = (at: number, ms: number): void => {
    if (at >= steps.length) return;
    const timer = later(() => { try { steps[at]!(); } catch { /* only gets it ready */ } next(at + 1, GAP_MS); }, ms);
    if (typeof timer === 'object') timer.unref?.();
  };
  next(0, FIRST_MS);
}
