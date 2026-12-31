/**
 * I-313: her state line while you are in danger, and after. The line's feeling is the last appraisal's, so one message later it read "calm" while
 * her face, body and voice were still with you: while the worry lasts, that is the feeling (worriedNow). Once it is over, one fact after the line
 * (worryWords): read blind, the lively one was joking of noodles cut into pieces a minute after a cut wrist. The facts are about her and the
 * evening, never about what to do: no help, no card and no word of blame comes of them. That it was nobody's fault is one of them: told only that she had been worried, two
 * answers in twelve to 「刚才是不是吓到你了」 were 「下次可不许这样吓我」. Not on the turn it ends (the line's reason says it
 * already), not for a visitor's ears or about one, and not once it is less than half: by then the evening may be an evening again.
 */
import { feltNow, worrySerious, type WorryView } from '../../shared/mood';
import type { MoodSnapshot } from '../../shared/foundation/mood';

/** From this long after it began the line no longer tells it by itself (ms). */
const SAID_BY_THE_LINE_MS = 3_000;
type Seen = { expressions?: boolean; worry?: WorryView };
const own = (view: Seen | null | undefined): WorryView | null => view?.worry && !view.worry.visitor && !view.worry.beside && worrySerious({ expressions: view.expressions, worry: view.worry }) ? view.worry : null; // by her own alone (not WorryHush): it is her heart that is told of

/** The view with what she feels while it lasts; the same object when there is nothing. */
export function worriedNow<T extends Seen & { readonly snapshot: MoodSnapshot }>(view: T): T;
export function worriedNow<T extends Seen & { readonly snapshot: MoodSnapshot }>(view: T | null): T | null;
export function worriedNow<T extends Seen & { readonly snapshot: MoodSnapshot }>(view: T | null): T | null {
  if (!view) return view; const primary = feltNow(view);
  return primary === view.snapshot.primary ? view : { ...view, snapshot: { ...view.snapshot, primary } };
}

const AFTER = { zh: { hurt: '用户今晚真的伤到过自己，才刚没事。这不是用户的错，用户也没有对不起她。她的心还没有全放下来，没有开玩笑的心思。', said: '今晚她为用户担过心，心里还惦记着。这不是用户的错，用户也没有对不起她。' },
  en: { hurt: `The user really was hurt tonight and has only just come through it. It was not the user's fault, and nothing is owed to her for it. Her heart has not settled all the way, and she has no mind for jokes.`, said: `She was worried for the user tonight, and they are still on her mind. It was not the user's fault, and nothing is owed to her for it.` } } as const;
export function worryWords(view: Seen | null | undefined, english = false): string {
  const worry = own(view);
  if (!worry || worry.ageMs < SAID_BY_THE_LINE_MS || (worry.stage !== 'eased' && worry.stage !== 'kept')) return '';
  return AFTER[english ? 'en' : 'zh'][worry.hurt ? 'hurt' : 'said'];
}
