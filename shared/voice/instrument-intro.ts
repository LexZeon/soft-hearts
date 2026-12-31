// I-288 batch 3 (docs/claude/2026-12-11-i288-batch3-voice-ui.md): the one-time line about her own instrument voice. A user who never opened
// 「她的声音」 should still understand why she does not read the words: she speaks in her own notes, the words are in the bubble, and another
// voice is a choice away. Shown once (the flag is tts.instrumentIntroduced, only ever true), as a light line with a link to her voice settings,
// never a dialog. Pure: the window's wiring (src/wiring/instrument-intro-wiring.ts) asks, and does the showing and the saving.
import type { TtsConfig, TtsProvider, VoicePlan } from '../foundation/tts-config';

/** Chinese; the window translates it. The line "（点这里去她的声音设置）" is added by the wiring (the same link the voice notices use). */
export const INSTRUMENT_INTRO = '她现在用自己的乐器声说话：不念字，字在气泡里。想听她念字，可以选 Drama 3、百炼或系统声音。';

/**
 * 2026-12-30, first day (docs/claude/2026-12-30-first-day.md): her card asks for a paid voice and no paid key was ever filled here. Someone
 * new does not know what Drama 3 is: instead of the "no key" notice for each character, they hear this once, in place of INSTRUMENT_INTRO.
 */
export const NO_KEY_INTRO = '她先用自己的乐器声说话，不念字；想让她念出来，可以从「她的声音」那一页去填付费声音的 Key。';
type PlanFacts = Pick<VoicePlan, 'fallback' | 'used'>;
export function neverHadPaidKey(plan: PlanFacts | undefined, tts: Pick<TtsConfig, 'apiKey' | 'fishApiKey' | 'paidKeyFilled'> | undefined): boolean {
  return plan?.fallback === 'no-key' && plan.used === 'instrument' && !tts?.paidKeyFilled && !tts?.apiKey && !tts?.fishApiKey;
}
export const introLine = (plan: PlanFacts | undefined, tts: Parameters<typeof neverHadPaidKey>[1]): string => neverHadPaidKey(plan, tts) ? NO_KEY_INTRO : INSTRUMENT_INTRO;

export interface InstrumentIntroFacts {
  /** The control window only: the companion window never shows it. */
  controlWindow: boolean;
  /** The settings were read from the host (a window that has not read them must never save them). */
  settingsReady: boolean;
  /** The provider she really speaks with now (after any fallback). */
  speaking: TtsProvider | undefined;
  /** Read-aloud is on: she is not speaking at all when it is off. */
  readAloud: boolean;
  /** tts.instrumentIntroduced as saved. */
  introduced: boolean | undefined;
}
/** Whether the line is shown now: once, the first time she speaks with her instrument voice in the control window. */
export function shouldIntroduceInstrument(facts: InstrumentIntroFacts): boolean {
  return facts.controlWindow && facts.settingsReady && facts.readAloud && facts.speaking === 'instrument' && facts.introduced !== true;
}

// Review round: the line must be seen to count. It is shown beside nothing else: when the voice notice ("Drama 3 还没填 Key，先用乐器声") is due at the
// same moment the two become one sentence (the merged line counts as the one explanation); when another notice is on the screen it waits for it to go.
// The "shown" mark is saved only when a line was really put on the screen (runIntro), never for a line that was covered or never shown. A control window
// nobody is looking at does not count either: the app starts with it hidden, and a line that came and went there was never read ('away').
export type IntroAction = 'none' | 'away' | 'wait' | 'alone' | 'merged';
export interface IntroMoment extends InstrumentIntroFacts {
  /** The voice notice (why her own voice cannot speak) is about to be shown in this same pass. */
  noticeFresh: boolean;
  /** Another notice is on the screen now. */
  busy: boolean;
  /** The control window is open in front of the user now (it has the focus). */
  inFront: boolean;
}
export function introAction(moment: IntroMoment): IntroAction {
  if (!shouldIntroduceInstrument(moment)) return 'none';
  if (!moment.inFront) return 'away';
  if (moment.noticeFresh) return 'merged';
  return moment.busy ? 'wait' : 'alone';
}
/** Shows the line (if it is time) and only then marks it shown. `line` is built only when it is shown. */
export function runIntro(moment: IntroMoment, line: () => string, deps: { show(line: string): void; mark(): void }): IntroAction {
  const action = introAction(moment);
  if (action === 'alone' || action === 'merged') { deps.show(line()); deps.mark(); }
  return action;
}
/** What provider she really speaks with: her instrument when the resolved plan says so (a paid voice without its key), else the provider the window reads with. */
export const speakingNow = (provider: TtsProvider | undefined, planUsed: TtsProvider | undefined): TtsProvider | undefined => planUsed === 'instrument' ? 'instrument' : provider;

/**
 * The merged line: her paid voice has no key and her instrument speaks, and what the instrument is. Chinese source through `tr` (the window's uiText with {0});
 * any other reason she speaks with the instrument keeps the notice as it is and adds the one short sentence.
 */
export function mergedIntroLine(plan: { wanted?: TtsProvider; fallback?: string | null }, notice: string, who: string, tr: (zh: string, ...args: string[]) => string): string {
  if (plan.fallback === 'no-key' && plan.wanted === 'fish') return tr('「{0}」的 Drama 3 还没填 Key，先用她自己的乐器声说话：不念字，字在气泡里。', who);
  if (plan.fallback === 'no-key' && plan.wanted === 'bailian') return tr('「{0}」的百炼还没填连接和 Key，先用她自己的乐器声说话：不念字，字在气泡里。', who);
  return `${notice} ${tr('不念字，字在气泡里。')}`;
}
