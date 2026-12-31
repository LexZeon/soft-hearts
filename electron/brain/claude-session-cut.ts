import { lastReplyIn } from './talk-language';
import type { ChatMessage } from '../../shared/foundation/chat';
import type { CardLanguage } from '../../shared/foundation/character-card';
import { isCutMarkerText } from '../../shared/foundation/reply-cut';
import { answeredBy, planSessionTurn, sessionText } from './claude-session-prompt';

/**
 * 2026-12-01 (docs/claude/2026-12-01-call-cold-turns.md; user's dev build, a call on 12-01 20:09–20:40): after a barge-in every next call
 * turn opened a new Claude process. The barge-in files a cut record beside her reply (electron/voice/voice-call/host.ts fileCut), and her
 * archive's window from then on shows that reply with the app's quiet marker on its own line at the cut point (speech-beats/archive.ts
 * replyFor); the warm process wrote the reply whole, so the window no longer lined up (diverged-reply) and the turn went cold.
 *
 * The same turn tells the warm process about the cut (the call's I-204 note: what she said, the sentence she was in, what she meant to say,
 * the user's line). With that, the process knows what the window says. So when the host says this turn carries that note
 * (CompanionSessionInput.cutTold), the session's record of her NEWEST reply takes the window's form, if and only if the two differ by exactly
 * one cut marker line at one place (and the blanks around it), and the window then lines up. Nothing else is relaxed: any other difference,
 * a marker in an older reply, or a marker without the note still opens a fresh process with the whole window, as before.
 */

/** `window` is `known` with exactly one of the app's cut markers on a line of its own at one place; only the blanks around that place differ. */
export function cutMarkedOnly(window: string, known: string, userText?: string, language?: CardLanguage, herLast?: string | null): boolean {
  const lines = sessionText(window, undefined, language).split('\n');
  const at = lines.flatMap((line, index) => (isCutMarkerText(line) ? [index] : []));
  if (at.length !== 1) return false;
  const before = lines.slice(0, at[0]).join('\n').trimEnd(), after = lines.slice(at[0] + 1).join('\n').trimStart(), plain = sessionText(known, userText, language, herLast);
  if (!before && !after) return false;
  return plain.length >= before.length + after.length && plain.startsWith(before) && plain.endsWith(after)
    && !plain.slice(before.length, plain.length - after.length).trim();
}

/**
 * The record `known` (what this process was told, in the app's terms) takes the window's cut form of its newest reply when that makes the
 * window `history` line up (claude-session-prompt.ts planSessionTurn). True when `known` was changed; false leaves it as it was.
 */
export function adoptToldCut(known: ChatMessage[], history: readonly ChatMessage[], language?: CardLanguage): boolean {
  let last = -1;
  for (let index = known.length - 1; index >= 0 && last < 0; index--) if (known[index].role === 'assistant' && sessionText(known[index].content, answeredBy(known, index), language, lastReplyIn(known, index))) last = index;
  if (last < 0) return false;
  for (const message of history) {
    if (message.role !== 'assistant' || !cutMarkedOnly(message.content, known[last].content, answeredBy(known, last), language, lastReplyIn(known, last))) continue;
    const trial = known.slice();
    trial[last] = { role: 'assistant', content: message.content };
    if (!planSessionTurn(trial, history, language)) continue;
    known[last] = trial[last];
    return true;
  }
  return false;
}
