/**
 * The grey line of a performance-only reply, in the UI language (Codex T-1943; the English UI showed the Chinese "（想比个 V）").
 *
 * One owner for "system template line -> the line a person sees". The archive keeps what she did (the structured beat word and the line
 * as it was made) and is never rewritten; every place that draws the grey line asks here with the beats and the stored line:
 *  - the host's live final line (electron/brain/speech-beats/turn.ts complete),
 *  - the host's re-read of the conversation (CompanionService.recentChat, the control window's restore),
 *  - a window turning her history (markers only) back into a line (speechBeatShownText in history.ts).
 * Only a reply that is exactly one `v` or `hand-cheek` beat and whose line is still that word's own template is translated: body text she
 * wrote, two beats, repeated beats, older archives and any other line stay as they are. Chinese is the source text, so the Chinese UI
 * is unchanged. The English words live here, beside the template they translate, and register under the template as the key.
 * Pure apart from the process's current UI language.
 */
import { registerUiMessages, t } from '../../foundation/ui-language';
import { describeBeats } from './choose';
import type { SpeechBeat } from './interface';

/** Something was written down; what it was, when the app knows, is the line of its own that follows (speech-beats-view.ts puts it in this one's place). */
export const KEPT_IN_MIND = '（记在心里了）';

registerUiMessages({
  en: {
    '（想比个 V）': '(She wants to make a V sign)',
    '（想把手放到脸边）': '(She wants to put her hand by her cheek)',
    '（想伸手等你碰一下）': '(She wants to hold her hand out for you)',
    '（安安静静陪着你）': '(She stays by you, quietly)',
    '（知道了）': '(She understands)',
    [KEPT_IN_MIND]: '(She keeps it in mind)',
  },
});

/**
 * The grey line of a reply that was nothing but hidden marks: without one her line in the chat is removed and it looks as if she never answered.
 * Written as what she means to do, like a beat's own (nothing here confirms it happened).
 */
export function markOnlyLine(marks: readonly string[]): string {
  const words = marks.map(mark => mark.split('|')[0]!.trim().toLowerCase());
  if (words.some(word => word.startsWith('half-') || word === 'high-five')) return '（想伸手等你碰一下）';
  if (words.includes('quiet')) return '（安安静静陪着你）';
  if (marks.length && marks.every(mark => /^\s*said\s*[|｜](?![^]*\bkeep\b)/iu.test(mark))) return '（知道了）'; // only 「that one is over」: nothing was written down
  return words.length ? KEPT_IN_MIND : '';
}

/** The two words whose template has an English line. A word is added here only together with its registered line above. */
const LOCALIZED_WORDS: ReadonlySet<string> = new Set(['v', 'hand-cheek']);

export interface GreyLineSource { readonly performanceOnly: boolean; readonly beats: readonly SpeechBeat[]; readonly line: string }

/** The line to show for a reply's stored grey line. Unknown, mismatched or not-a-performance input comes back as it is. */
export function greyLineForUi(entry: GreyLineSource): string {
  if (!entry.performanceOnly || !entry.line) return entry.line;
  if (!entry.beats.length) return t(entry.line); // markOnlyLine's
  if (entry.beats.length !== 1) return entry.line;
  const word = entry.beats[0]?.word;
  if (typeof word !== 'string' || !LOCALIZED_WORDS.has(word)) return entry.line;
  const template = describeBeats([{ word, at: 0 }]);
  return template === entry.line ? t(template) : entry.line;
}
