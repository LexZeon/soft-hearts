// "This line reads like a note she wrote to herself, not something she says" — the chat's own judgement, put together from the draft guard's
// checks (reply-draft-guard.ts, reply-self-note.ts) so a part that writes lines of her own (她的一天, electron/memory/her-day) can ask the same
// question with the same answer, through the brain's public page, without copying a single pattern.
import { isChineseChatNote, isChinesePlan, isEnglishNote } from './reply-draft-guard';
import { NOTE_LABEL, SELF_QUESTION } from './reply-self-note';

export const looksLikeNote = (text: string): boolean =>
  isChinesePlan(text, false) || isChineseChatNote(text, false) || isEnglishNote(text, false) || NOTE_LABEL.test(text) || SELF_QUESTION.test(text);
