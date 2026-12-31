// I-316: which words of a message are the user's own when some of it was pasted or dropped into the box (shared/foundation/pasted-marks.ts): a pasted
// part is like something in quotes. For a setting's card and a sense's card, with the switch on or off; she herself reads the whole message as before,
// and so does the help card (its own rules say whose words count).
import { SHE_HEARS_KNOBS } from '../../../shared/behaviors/she-hears/knobs';
import { withoutPasted, type PastedMarks } from '../../../shared/foundation/pasted-marks';
import { settingValueNeedsConsent, type AgentSettingSpec, type AgentSettingValue } from '../../../shared/safety';
import type { SenseAllowance } from '../../senses';

export interface OwnWords {
  /** What the user may ask for something with. */
  own: string;
  /** What they typed: only this opens something of theirs to her. */
  typed: string;
}

/**
 * Many dictation tools put what the user said into the box by pasting it. A message that is one paste of one line and nothing else, not touched since
 * ('once': the box saw it come in so), no longer than the knob, is taken as the user's; never to open the microphone, a call, the camera, the screen,
 * the keyboard or the windows (`typed`).
 */
export function ownWords(text: unknown, pasted: PastedMarks | undefined): OwnWords {
  const whole = typeof text === 'string' ? text : '', typed = withoutPasted(whole, pasted);
  const dictated = pasted === 'once'
    && !/[\r\n\u2028\u2029]/u.test(whole) && [...whole].length <= SHE_HEARS_KNOBS.pastedLineMaxChars;
  return { own: dictated ? whole : typed, typed };
}

/** The senses `own` asks to switch, on only when typed. */
export function typedSenses(own: SenseAllowance, typed: SenseAllowance): SenseAllowance {
  return new Map([...own].flatMap(([id, values]) => {
    const kept = values.filter(value => value === 'off' || typed.get(id)?.includes(value));
    return kept.length ? [[id, kept] as const] : [];
  }));
}

/** This value opens something of the user's to her, or puts the part in place that does (the microphone's recognizer, the camera's pose part). */
export const opensToHer = (spec: AgentSettingSpec, value: AgentSettingValue): boolean =>
  (spec.consent === 'privacy' || spec.consent === 'files') && settingValueNeedsConsent(spec, value);
