// Once more, when nothing says that what she wrote is her reply (docs/claude/2026-12-23-reply-scrap.md).
//
// On 2026-12-23 a first reply on screen was "分 2026-12-23。": Claude Code had handed over the last scrap of a thought and ended the turn. No
// opening marker, so the gate (reply-opening.ts) had nothing to cut by, and showed all there was. Replayed, the same first message once gave a
// raw reply of one "。" and nothing else. No rule about dates or length can tell such a scrap from "嗯。" or "17 点 10 分。"; what can is what
// a reply of this turn carries beside its words:
//   * her opening marker: she wrote it, so what follows is hers, however short. One letter or none, and the tail this turn asked for never came
//     (2026-12-27, seen twice in exams: the marker, one stray character, the end): that is a reply broken off, and she is asked again too;
//   * without it, what else this turn asked for: her beats (⟦tilt⟧) or the private tail behind the reply. Where both were asked for and
//     she wrote no beat (she may), only a whole tail counts, opened and closed: a turn she got to the end of.
// None of it there, or a plan in it with the marker forgotten (what is left after the cut is a guess): nothing was shown yet (the gate holds a
// reply without its marker until it is complete), so she is asked once more, on the same warm process, into the same turn. She goes on
// looking as while she thinks; what she says then is the reply, archived once. Never a third time: when that one carries no sign either, the one of
// the two that says something is shown, the second before the first (she may write no beat at all, and forgot the marker twice, or the second
// never came: whole sentences of hers are not thrown away; a sentence she wrote when asked beats a cut guessed out of a plan, unless that cut still carries her beats or a whole tail). When neither does, the scrap is handed on as words in front of the app's own opening, so the turn ends as any
// emptied reply does (one short line of her own, F4).
// With no warm process to ask (another engine, a process that is gone) there is no second opinion, and the reply is shown as it always was.
// A reply that begins with its marker passes at once and costs nothing.
import type { StreamEvent } from '../../shared/brain/stream-event';
import { filterSpeechBeats } from '../../shared/behaviors/speech-beats/choose';
import type { CardLanguage } from '../../shared/foundation/character-card';
import type { BrainJournalInput } from '../../shared/brain/journal-entries';
import type { ReplyAgainOutcome } from '../../shared/brain/reply-check';
import { asksForEnglish, chatLooksChinese } from './reply-draft-guard';
import { withoutQuotes } from './reply-self-note';
import type { ClaudeTurnControl, ClaudeTurnOutcome, CompanionClaudeTask } from './claude-session-types';
import { APP_CONTINUES_MARKER, APP_OPENING_MARKER, FIXED_OPENING_MARKER, FIXED_TURN_SENTENCE, opensAtOnce, realTailAt, replyAfterOpening, type OpeningReply } from './reply-opening';
import { APP_AGAIN_MARKER, sinceAgain } from '../../shared/brain/opening-marker';

type Emit = (type: StreamEvent['type'], text: string) => void;
type Stream = (task: CompanionClaudeTask, signal: AbortSignal, emit: Emit, control?: ClaudeTurnControl) => Promise<ClaudeTurnOutcome>;

/** What this turn asked her for beside her words, and her chat. */
export interface ReplySigns {
  /** The turn asked for her beats (边说边演 is on). */
  beats: boolean;
  /** The turn asked for the private tail (not a speak-only turn). */
  tail: boolean;
  userText?: string;
  /** A Chinese chat (and not one asking for English), as the gate is told. */
  chinese?: boolean;
}

/**
 *   hers     what the gate will show is hers;
 *   planned  no marker, and a plan in it: the gate's cut would be a guess;
 *   scrap    nothing of what this turn asked for is there (or no word at all).
 */
export type ReplyVerdict = 'hers' | 'planned' | 'scrap';

const ANY_TAIL = /<\/?sh-(?:state|memorial|setting|file)-[a-f0-9]{1,32}>/iu;
const tailAt = (text: string): number => ANY_TAIL.exec(text)?.index ?? -1;
/** A tail opened and closed with the same code. */
const WHOLE_TAIL = /^<sh-((?:state|memorial|setting|file)-[a-f0-9]{1,32})>[\s\S]*<\/sh-\1>/iu;
const tailOf = (raw: string, signs: ReplySigns, final: boolean): number =>
  realTailAt(raw, { marker: FIXED_OPENING_MARKER, userText: signs.userText, chinese: signs.chinese, tailAt }, final);

function read(raw: string, signs: ReplySigns): { tail: number; words: OpeningReply } {
  const tail = tailOf(raw, signs, true);
  return { tail, words: replyAfterOpening(tail < 0 ? raw : raw.slice(0, tail), { marker: FIXED_OPENING_MARKER, userText: signs.userText, chinese: signs.chinese }) };
}

/** A word or a number of this chat: punctuation alone is none, and in a Chinese chat English alone is a plan's. */
const hasWords = (said: string, signs: ReplySigns): boolean => /[\p{L}\p{N}]/u.test(said) && !(signs.chinese && /\p{L}/u.test(said) && !/\p{Script=Han}/u.test(said));

/**
 * Behind her marker: at most one letter or number with nothing after it, and no beat, while the tail this turn asked for has not come. A mark after
 * the letter ("嗯。", "嗯，") is her writing on: such a word waits for no more than that mark.
 */
function brokenOff(words: string, signs: ReplySigns): boolean {
  const { text, beats } = filterSpeechBeats(words);
  return signs.tail && !beats.length && !/[\p{L}\p{N}]\s*\S/u.test(text);
}

/** One complete raw reply (its private tail may stand behind it), judged by what it carries. */
export function replyVerdict(whole: string, signs: ReplySigns): ReplyVerdict {
  const raw = sinceAgain(whole);
  if (raw.includes(APP_OPENING_MARKER) || raw.includes(APP_CONTINUES_MARKER)) return 'hers'; // the app opened it (a closer look)
  const { tail, words } = read(raw, signs);
  if (!words.text.trim()) return 'scrap';
  if (words.state === 'ok') return tail < 0 && brokenOff(words.text, signs) ? 'scrap' : 'hers';
  if (words.rules.length) return 'planned';
  if (filterSpeechBeats(words.text).beats.length) return 'hers';
  // A tail makes no words ("。", or an English plan in a Chinese chat, with one behind it). With beats asked and none written, a tail only just
  // begun is not enough either: a scrap may run into one.
  return signs.tail && tail >= 0 && hasWords(words.text, signs) && (!signs.beats || WHOLE_TAIL.test(raw.slice(tail))) ? 'hers' : 'scrap';
}

/** The private message that asks her once more. Nothing about how she speaks; the format is the last message's. */
export const REPLY_AGAIN_NOTE = `（应用提示，不是用户说的话）你上一条里没有写出对用户说的话，用户那边什么都没显示。请现在回应用户刚才那句，语言、语气、内容和格式都照上一条消息里说的，正文里不提这条提示。\n${FIXED_TURN_SENTENCE}`;

export interface ReplyAgainPorts {
  signs(): ReplySigns;
  /** PersistentClaudeChat.continueReply: one more message on the process that just wrote this turn; null: there is none. */
  more?(task: CompanionClaudeTask, signal: AbortSignal, emit: Emit): Promise<ClaudeTurnOutcome | null>;
  /** The first reply was not surely hers: how asking once more went (a closed word) and how long that took. */
  noted?(outcome: ReplyAgainOutcome, ms: number): void;
  now?(): number;
}

/** The stream so far may be let go: her marker with words of hers behind it (not the private tail, nor one letter that may be all there is), or the app's own opening. */
function begun(whole: string, signs: ReplySigns): boolean {
  const held = sinceAgain(whole); // a reply that started over (claude-refused-leg.ts) opens like any other, behind the app's marker
  if (held.includes(APP_OPENING_MARKER)) return true;
  if (!opensAtOnce(held, FIXED_OPENING_MARKER)) return false;
  const behind = held.slice(held.lastIndexOf(FIXED_OPENING_MARKER) + FIXED_OPENING_MARKER.length).trimStart();
  return !!behind && !behind.startsWith('<sh-') && !'<sh-'.startsWith(behind) && !brokenOff(behind, signs);
}

/** Holds one raw stream until it opens with its marker, or is judged. */
class Held {
  private held: string | null = '';
  constructor(private readonly signs: ReplySigns, private readonly out: (text: string) => void, private readonly waits: (raw: string) => boolean = () => false) {}
  get text(): string { return this.held ?? ''; }
  get open(): boolean { return this.held === null; }
  push(text: string): void {
    if (this.held === null) { this.out(text); return; }
    this.held += text;
    // Stopped with nothing of hers out: the reply starts over, and only what follows is judged.
    const again = this.held.lastIndexOf(APP_AGAIN_MARKER);
    if (again > 0) this.held = this.held.slice(again);
    // The tail's beginning ends the words: a reply that is hers without its marker shows then, as it always did.
    if (begun(this.held, this.signs) || (tailOf(sinceAgain(this.held), this.signs, false) >= 0 && replyVerdict(this.held, this.signs) === 'hers' && !this.waits(this.held))) this.release();
  }
  release(): void { const text = this.held; this.held = null; if (text) this.out(text); }
}

/** The second reply: hers by its signs, by its marker however short it is, by saying the same words again ("嗯。" and "嗯。"), or when this turn asked for no other sign. */
function accepted(first: string, second: string, signs: ReplySigns): boolean {
  if (replyVerdict(second, signs) !== 'scrap') return true;
  const { words } = read(second, signs), said = words.text.trim();
  return /[\p{L}\p{N}]/u.test(said) && (words.state === 'ok' || (!signs.beats && !signs.tail && hasWords(said, signs)) || said === read(first, signs).words.text.trim());
}

/** Fewer letters than this say nothing by themselves ("分 2026-12-23。" has one). Only asked once she was asked again; never of a first reply that could still be asked. */
const SAYS_LETTERS = 4;
/** A reply with no sign: it holds a sentence all the same (in a Chinese chat, one not in English only: that is a plan's). */
function saysSomething(raw: string, signs: ReplySigns): boolean {
  const said = read(raw, signs).words.text;
  return (said.match(/\p{L}/gu) ?? []).length >= SAYS_LETTERS && hasWords(said, signs);
}

/** A plan that opens by telling itself how to answer, its Chinese line not quoted ("Reply in Chinese as …:"). */
const ORDER_TO_ITSELF = /^\s*(?:reply|respond|answer)\s+(?:in|as|with)\b/iu;

/** In a Chinese chat: no marker of hers and more English words than Chinese characters, a plan that names her or quotes a line. */
function mostlyEnglish(raw: string, signs: ReplySigns): boolean {
  if (!signs.chinese) return false;
  const { words } = read(sinceAgain(raw), signs);
  if (words.state === 'ok') return false;
  // What stands outside her quotes says whose language it is: a plan quotes her Chinese line, however long, in an English frame.
  const said = withoutQuotes(filterSpeechBeats(words.text).text);
  if (ORDER_TO_ITSELF.test(said)) return true;
  return (said.match(/\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*/gu)?.length ?? 0) > (said.match(/\p{Script=Han}/gu)?.length ?? 0);
}

/**
 * The second answer is a plan all the same, though it names her in Chinese ("Reply in Chinese as 阿野, …"): English sentences, no Chinese
 * punctuation anywhere and far more English words than Chinese characters. Her own reply with English words in it has one or the other.
 */
function planInEnglish(raw: string, signs: ReplySigns): boolean {
  if (!mostlyEnglish(raw, signs) || replyVerdict(raw, signs) === 'hers') return false;
  const said = withoutQuotes(filterSpeechBeats(read(sinceAgain(raw), signs).words.text).text);
  const latin = said.match(/\p{Script=Latin}+/gu)?.length ?? 0, han = said.match(/\p{Script=Han}/gu)?.length ?? 0;
  // Only about one that has Chinese in it: English alone is judged by hasWords, as before.
  return han > 0 && (ORDER_TO_ITSELF.test(said) || (latin > han * 3 && /\p{Script=Latin}\.(?:\s|$)/u.test(said) && !/[。，、！？；：…～]/u.test(said)));
}

/** What is left of a plan still carries what this turn asked for (her beat in the cut, a whole tail behind it): no bare guess. */
function cutSigned(whole: string, signs: ReplySigns): boolean {
  const raw = sinceAgain(whole), { tail, words } = read(raw, signs);
  return (signs.beats && filterSpeechBeats(words.text).beats.length > 0) || (signs.tail && tail >= 0 && WHOLE_TAIL.test(raw.slice(tail)));
}

/** `stream`, and once more when what it brought is not surely her reply. Everything behind it sees one reply. */
export function replyAgain(stream: Stream, ports: ReplyAgainPorts): Stream {
  return async (task, signal, emit, control) => {
    const signs = ports.signs();
    let output = '', supersedeFirst: (() => boolean) | null = null, stopMore: (() => void) | null = null, superseded = false, told = false;
    const out = (text: string) => { output += text; emit('delta', text); };
    const supersede = (): boolean => {
      if (stopMore) { superseded = true; stopMore(); return true; }
      try { return supersedeFirst?.() ?? false; } catch { return false; }
    };
    const inner: ClaudeTurnControl | undefined = control?.started ? { ...control, started: (given, early) => {
      supersedeFirst = given;
      if (!told) { told = true; control.started!(supersede, early); }
    } } : control;
    const first = new Held(signs, out);
    const outcome = await stream(task, signal, (type, text) => { if (type === 'delta') first.push(text); else emit(type, text); }, inner);
    if (first.open) return outcome;
    const verdict = replyVerdict(first.text, signs);
    if (outcome.superseded || signal.aborted || verdict === 'hers') { first.release(); return outcome; }
    // A sentence of hers in the first one does not give way to such a plan.
    const kept = saysSomething(first.text, signs) && !mostlyEnglish(first.text, signs);
    const yields = (raw: string): boolean => kept && mostlyEnglish(raw, signs);
    const second = new Held(signs, out, yields), controller = new AbortController(), stop = () => controller.abort();
    signal.addEventListener('abort', stop, { once: true });
    stopMore = stop;
    const now = ports.now ?? (() => performance.now()), asked = now();
    let answer: ClaudeTurnOutcome | null = null, failed = false, fault: unknown;
    try {
      const again = Object.create(task, { prompt: { value: REPLY_AGAIN_NOTE, enumerable: true }, imageDataUrls: { value: [], enumerable: true },
        callGlance: { value: undefined, enumerable: true }, refusalFallback: { value: undefined, enumerable: true } }) as CompanionClaudeTask;
      answer = await ports.more?.(again, controller.signal, (type, text) => { if (type === 'delta') second.push(text); else emit(type, text); }) ?? null;
    } catch (error) { failed = true; fault = error; }
    finally { signal.removeEventListener('abort', stop); stopMore = null; }
    signal.throwIfAborted();
    if (superseded || answer?.superseded) {
      // Cut in on while the second one was still held: her whole first sentence, kept back only so that no plan could replace it, is not lost.
      if (!second.open && kept) first.release();
      return { superseded: true, output };
    }
    const note = (how: ReplyAgainOutcome) => { try { ports.noted?.(how, Math.max(0, now() - asked)); } catch { /* journal only */ } };
    // Nobody to ask: shown as it always was.
    if (!answer && !failed) { note('no-process'); first.release(); return outcome; }
    const bare = !(verdict === 'planned' && cutSigned(first.text, signs)); // a signed cut is not replaced by words that carry nothing
    if (!second.open && answer && !yields(second.text) && !planInEnglish(second.text, signs) && (accepted(first.text, second.text, signs) || (bare && saysSomething(second.text, signs)))) second.release();
    note(second.open && !failed ? 'taken' : 'none');
    // Stopped by the model with words of hers out: they stay, trailed off, as any stopped reply (claude-refused-leg.ts).
    if (second.open && failed && (fault as { incident?: unknown } | null)?.incident === 'refusal') return { superseded: false, output };
    if (second.open && failed) throw fault; // it broke off in the middle of her words: a failed reply, as any stream that does; never archived as a whole one
    if (second.open) return { superseded: false, output };
    // A plan with the marker forgotten, and no sentence came for it: the gate's cut decides, as before. A scrap is never shown; a sentence is.
    if (verdict === 'planned' || (saysSomething(first.text, signs) && !planInEnglish(first.text, signs))) first.release();
    else out(first.text + APP_OPENING_MARKER);
    return outcome;
  };
}

/** One turn as its host knows it, for `herReply`. */
export interface HerReplyTurn {
  characterId: string | null;
  /** The turn asked for her beats; for the private tail. */
  beats: boolean;
  tail: boolean;
  userText: string;
  persona: string;
  language?: CardLanguage | null;
}

/** The stream of a turn's reply (`stream`: with her closer look in it), asked once more on `chat`'s warm process when it is not surely hers. */
export function herReply(chat: { continueReply?: ReplyAgainPorts['more'] }, stream: Stream, turn: HerReplyTurn, journal: (entry: BrainJournalInput) => void): Stream {
  const language = turn.language ?? undefined;
  return replyAgain(stream, {
    signs: () => ({ beats: turn.beats, tail: turn.tail, userText: turn.userText, 
      chinese: chatLooksChinese(turn.userText, turn.persona, language) && !asksForEnglish(turn.userText, language) }),
    more: async (task, signal, emit) => await chat.continueReply?.(task, signal, emit) ?? null,
    noted: (outcome, ms) => journal({ type: 'reply-again', characterId: turn.characterId, outcome, ms: Math.round(ms) }),
  });
}
