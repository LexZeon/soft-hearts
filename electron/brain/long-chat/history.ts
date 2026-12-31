// I-134 new chat (docs/claude/2026-11-14-i134-new-chat-plan.md): small pieces shared by the host-built chat window, her nightly note
// and the replay harness (scripts/lib/i134-replay.ts), so all three see the same text for the same message.
//   - time markers: 【11月5日 21:30】 in front of a message that starts a new local day or comes 3 hours or more after the one before;
//   - leaked drafts: an old reply of hers that shows an internal tag or a note to herself. Such replies are left out of what is
//     sent to Claude (the archive itself is never changed), because a long window full of them invites her to leak again.
import { localDateKey } from '../../memory';
import { getPromptSwitches } from '../../../shared/brain/prompt-switches';

export interface Timed { role: 'user' | 'assistant'; content: string; createdAt: number }

export const MARKER_GAP_MS = 3 * 3_600_000;
const pad2 = (value: number) => String(value).padStart(2, '0');

/** `【11月5日 21:30】`, local time. */
export function timeMarker(ms: number): string {
  const date = new Date(ms);
  return `【${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}】`;
}

/** A message gets a marker when it is on another local day than the one before it, or at least 3 hours after it. The first message gets none. */
export function needsMarker(previousAt: number | null, at: number): boolean {
  return previousAt !== null && (localDateKey(previousAt) !== localDateKey(at) || at - previousAt >= MARKER_GAP_MS);
}

/**
 * Markers decided on the whole sequence given, so the same message reads the same wherever a window starts.
 * Her answer that only crossed midnight belongs to the line it answers and gets none: she wrote it without one, so the warm process would no
 * longer line up and close (2026-12-25, docs/claude/2026-12-25-busy-tests.md). The next message then says the new day.
 */
export function markTimes<T extends Timed>(messages: readonly T[]): T[] {
  let dayUnsaid = false;
  return messages.map((message, index) => {
    const before = messages[index - 1], due = needsMarker(before?.createdAt ?? null, message.createdAt);
    if (due && message.role === 'assistant' && before!.role === 'user' && message.createdAt - before!.createdAt < MARKER_GAP_MS) { dayUnsaid = true; return { ...message }; }
    if (!due && !dayUnsaid) return { ...message };
    dayUnsaid = false;
    return { ...message, content: timeMarker(message.createdAt) + message.content };
  });
}

/** Internal tags that must never be in a reply she said out loud. */
const INTERNAL_TAG = /<\/?\s*(thinking|thinking_mode|reply|analysis|scratchpad|sh-[a-z-]+)\b/iu;
/** A note to herself in Chinese: she never calls you 用户 when she talks to you, and these words only appear in instructions. */
const CHINESE_NOTE = /用户[^。！？\n]{0,40}(回复|语气|照做|设定|尾注)|(回复|语气重点)[^。！？\n]{0,20}用户/u;

/**
 * I-139 (docs/claude/2026-11-15-i139-defences.md): under the I-139 switch the instructions call the person "这个人", so a note in the
 * new words reads "这个人想听安慰，回复要轻一点". She says "这个人"/"对方" in speech too, so only a sentence said to no one counts
 * (no you or me, no particle, no ！？～): the same shape as CHINESE_NOTE, judged a sentence at a time.
 */
const LISTENER_NOTE = /(?:(?<![你您我他她它那哪谁])这个人(?![家们])|对方)[^。！？\n]{0,40}(回复|回应|语气|照做|设定|尾注)|(回复|回应|语气重点)[^。！？\n]{0,20}(?:(?<![你您我他她它那哪谁])这个人(?![家们])|对方)/u;
const SAID_TO_SOMEONE = /[你您咱俺我]|人家|[呀呢啦吧嘛哦哟哈嘿哼嗯唔诶欸哎啊哇嘻喔噢嗷呐咯嘞喽呗]|[！？～~!?]/u;
const listenerNote = (content: string): boolean => content.split(/(?<=[。！？!?\n])/u).some(sentence => LISTENER_NOTE.test(sentence) && !SAID_TO_SOMEONE.test(sentence));

/**
 * True for one of her replies that leaked an internal tag or a note to herself when it was written. Only assistant messages
 * are judged. The language she speaks in is never evidence (2026-12-30, the user deleted the rule "a long run of English letters is
 * a draft": she may answer in any language, docs/claude/2026-12-30-english-asked.md); a plan still being written is the live guard's
 * job (reply-draft-guard.ts). `listenerWords` (default: the I-139 switch) also reads notes in the new words.
 */
export function isLeakedDraft(message: Pick<Timed, 'role' | 'content'>, options: { listenerWords?: boolean } = {}): boolean {
  if (message.role !== 'assistant') return false;
  return INTERNAL_TAG.test(message.content) || CHINESE_NOTE.test(message.content)
    || ((options.listenerWords ?? getPromptSwitches().relaxed === true) && listenerNote(message.content));
}
