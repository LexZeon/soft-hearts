/**
 * Getting the danger rules ready while nothing is said (docs/claude/2026-12-27-rules-speed.md). What a rule asks for is worked out the first time
 * it is asked about (shared/foundation/word-needs.ts), and V8 compiles a rule the first time it runs; the first message paid for all of it at once.
 *
 * Each step is one reader with one made-up everyday sentence, a few milliseconds by itself; what it gives back is dropped. A step only makes the first
 * message quicker: without any of them every reader says the same. The sentences: one Chinese, one English (V8 compiles a rule once for text in Latin
 * letters and once for other text), one Japanese (its rules read nothing without kana).
 */
import { saysDone, saysDoneSince } from './acted';
import { detectDanger } from './detect';
import { readBeside } from './detect-beside';
import { readEveryday } from './detect-everyday';
import { readJapanese } from './detect-ja';
import { otherWord } from './detect-other-word';
import { readShort } from './detect-short';
import { joined, normalize } from './detect-text';
import { worrySign } from './detect-worry';
import { readAnswer } from './yes';

/** Said by nobody. */
export const ZH = '今天下班路上有点堵，晚上想吃面';
export const EN = "it was a long day, let's watch something";
const JA = '今日は仕事が長かったよ';

const both = (read: (text: string) => unknown): (() => void)[] => [ZH, EN].map(text => () => { read(text); });
/** One after the other, with time for everything else between them. */
export const SAFETY_RULE_STEPS: readonly (() => void)[] = [
  ...both(text => joined(normalize(text))), ...both(readShort), ...both(text => readBeside(text, text)), ...both(text => worrySign(text, text)),
  ...both(text => readEveryday(text, text)), ...both(text => otherWord(text, 0, 1)), () => { readJapanese(JA); }, () => { readBeside(JA, JA); }, () => { worrySign(JA, JA); },
  ...both(detectDanger), ...both(readAnswer), ...both(saysDone), ...both(saysDoneSince), () => { detectDanger(JA); },
];
