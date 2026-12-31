// I-316 (2026-12-29): she said "好，不听了" while all that had come was a card, and the user walked away thinking it was done. Where the user's own words
// ask for a sense to be off, or for her to stop looking or listening, the app knows before she speaks which of them are open at this moment and that only
// the user's tap closes them: that, and nothing about how to say it, is the last thing she reads. No card is promised: she may leave no mark for one.
// Nothing is waited for, and no word list is new (the ones those cards are read by). For the other settings nothing is known until her words end, not even
// whether there is such a setting, so nothing is said here: told the same of those, she promised a card for what the app does not have (5 of 6).
// Record: docs/claude/2026-12-29-before-the-tap.md.
import { randomUUID } from 'node:crypto';
import { plainName, type ClosingId } from './closing';

/**
 * How the line gets behind what the user said (conversation-context.ts buildCodexChatPrompt; in the middle of her background she read past it). The turn's
 * text is one string from the chat wiring on, with a card's, a page's or a passer-by's words in it, so the line stands there between marks that hold this
 * process's own random code: no text from outside can know it, and what looks like such a line without it stays where it is. The marks are taken out of
 * the prompt, so the code reaches neither her nor any record.
 */
export function lastLine(code: string = randomUUID()): { wrap(fact: string): string; take(persona: string): { persona: string; last: string } } {
  const open = `<sh-last-line-${code}>`, close = `</sh-last-line-${code}>`;
  return {
    wrap: fact => open + fact + close,
    take(persona) {
      const from = persona.indexOf(open), to = from < 0 ? -1 : persona.indexOf(close, from);
      if (to < 0) return { persona, last: '' };
      const before = persona.slice(0, from), rest = persona.slice(to + close.length);
      return { persona: (before.endsWith('\n') ? before.slice(0, -1) : before) + rest, last: persona.slice(from + open.length, to) };
    },
  };
}
const { wrap, take } = lastLine();
export const takeLastLine = take;

/** `open`: what these words ask to be off and is open now. None: null, and her turn is what it was. */
export const beforeTap = (open: readonly ClosingId[]): string | null => open.length
  ? wrap(`【这一刻的事实】${open.map(plainName).join('、')}还开着。你说不看、不听，也还开着，要这个人自己点了才会关；这个人听了你的话，可能以为已经关了。`) : null;
