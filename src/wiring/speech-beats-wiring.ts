// Renderer wiring, 边说边演 (docs/claude/2026-11-20-speech-beats-2-4.md): this window's SpeechBeatsView (src/brain/speech-beats-view.ts),
// made the first time somebody asks (nothing here runs on import). Both windows keep the host's final words for a reply (the grey line,
// her history); only the companion window performs, on its stage (the old stage's expressions and looks; the Unbound window engine waits for
// I-154 batch 2). Read-aloud on for the reply: the beats follow the reading; off: the bubble.
import { SpeechBeatsView } from '../brain';
import { renderEarNote } from '../brain/reminder-ear-note'; // I-317
import type { EarNote } from '../../shared/foundation/reminder-ear-view';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag
import { settings } from './settings-wiring';
import { stage } from './stage-wiring';
import { uiText } from '../foundation/ui-language';
import { speechBeatShownText } from '../../shared/behaviors/speech-beats/history';
import type { RecentChatShown } from '../../shared/memory';
import { windowBodyStart } from '../../shared/actions';
import { windowCloseMomentsOn } from '../../shared/brain';
import { handsOverlay } from './initiative-wiring';

/**
 * I-279: a kiss / hug of her reply in this window asks her body's table first: her hand reach gives way (it goes back through its own reach,
 * the overlay tells the host when it is back); the kiss / hug plays where she stands, without arms this time, as before while a hand was out.
 */
function closeAsksBody(word: string): void {
  if ((word !== 'kiss' && word !== 'hug') || !windowCloseMomentsOn() || !handsOverlay?.reaching) return; // the knob off (default): no kiss / hug here at all
  if (windowBodyStart({ hand: true }, 'close', 'reply').verdict === 'yield') handsOverlay.interrupt();
}

let view: SpeechBeatsView | null = null;

/** This window's view of her beats. */
export function speechBeats(): SpeechBeatsView {
  return view ??= new SpeechBeatsView({
    now: () => performance.now(),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    ...(isPet ? { perform: (word: string, span: boolean | 'line', replyId?: string) => { closeAsksBody(word); stage?.speechBeat(word, span, replyId); }, release: (reason, replyId) => { stage?.speechBeatsRelease(reason, replyId); } } : {}), // no-pet-ok: the companion window flag
    pacing: () => settings.voice.enabled ? 'voice' : 'shown',
    ...(isPet ? {} : { note: (_replyId: string, line: string) => noteUnderReply(line), ear: (replyId: string, note: EarNote) => earUnderReply(replyId, note) }), // I-195, I-317: the chat page's grey lines under her reply; no-pet-ok: the companion window flag
  });
}

/** I-317: under the reply it belongs to (it may come after a later message); that row gone (stopped before a word), under the newest message. */
function earUnderReply(replyId: string, note: EarNote): void {
  const rows = [...document.querySelectorAll<HTMLElement>('#messages .message')];
  const row = rows.find(one => one.dataset.reply === replyId) ?? rows.at(-1);
  row?.append(renderEarNote(note, document, token => window.desktop.herAlarms({ action: 'ear-undo', token })));
}

/** I-195: one small grey line inside her newest reply row (the host sends only "（她记了件事）", never what she wrote). */
function noteUnderReply(line: string): void {
  const rows = document.querySelectorAll('#messages .message.assistant');
  const row = rows[rows.length - 1];
  if (!row || row.querySelector('.message-note')) return;
  const note = document.createElement('div');
  note.className = 'message-note';
  note.textContent = line.split('\n').map(one => uiText(one)).join(' '); // two notes at once (an alarm, a signal): each in the page's language
  row.append(note);
}

/** Her reply from history, as the reply reader shows it: never a marker (a performance-only one is empty there). */
/**
 * The rows a reloaded conversation was drawn with while one of its replies was only a performance (the grey line): they stand for `history` exactly as long
 * as it is the array they were drawn for (the next message makes a new one), so the other window asking for the state gets them too.
 */
let refilled: { base: unknown; rows: RecentChatShown[] } | null = null;
export function rememberRefilledRows(base: unknown, rows: RecentChatShown[] | null): void { refilled = rows ? { base, rows } : null; }
export const refilledRowsFor = (history: unknown): RecentChatShown[] | undefined => refilled && refilled.base === history ? refilled.rows : undefined;
export const shownReplyText = (content: string): string => speechBeatShownText(content).text;
