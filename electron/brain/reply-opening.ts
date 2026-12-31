// I-046 只放行开头标记之后的话 (docs/claude/2026-11-07-draft-leak-envelope-plan.md; the user said "做" on 2026-11-07).
//
// The shape filter (reply-draft-guard.ts) can only cut a draft that looks like one seen before. On 2026-11-07 a Chinese plan with
// no fixed opening went through whole and was read aloud. So every turn now carries an opening marker with this turn's code, and
// only what she writes after it is shown, read aloud and archived: whatever came in front of it is dropped, whatever it looks like.
//   * A marker the stream opens with: the reply streams from there on, at once (the head filter still runs on what follows it).
//   * Words in front of the marker (2026-12-21, docs/claude/2026-12-21-opening-marker-in-planning.md): she was planning, and planning may
//     name the marker itself ("… <sh-open>.\n\nMemorial: optional; skip.<sh-open>嗨。"), so nothing is shown until her words are
//     complete; then only what follows the real marker is (shared/brain/opening-marker.ts says which one that is). A thinking block that is
//     over right in front of the marker is no reason to wait. Planning may name the private tail too: a mention does not end the reply.
//   * The stream opened with the marker, but what follows begins as no reply does (reply-opening-head.ts): held, and cut like planning.
//   * An older turn's marker, or one she made up, does not count.
//   * No marker (she forgot it): nothing is shown until her words are complete (the state tail began, or the stream ended). Then the
//     words only the protocol uses ("正文：", 尾注, a memorial field…) cut what stands in front of the reply, and the head filter runs
//     on the rest as it always did. With none of those words the text is exactly what it was.
//   * The marker with nothing behind it (she put it after her reply): handled like a forgotten one.
// The protocol text never says 信 / 信封 / letter / envelope (22:5x: her way of speaking must not change).

import { INTERNAL_WORD_RULES, type InternalWordRule, type ReplyMarkerState } from '../../shared/brain/reply-check';
import { APP_CONTINUES_MARKER, APP_OPENING_MARKER, CJK, FIXED_OPENING_MARKER, afterNamedMarker, markerPlace, markerUndecided, openingMarks, opensStream, pastThinking, replyStart, sinceAgain, streamsAfter } from '../../shared/brain/opening-marker';
import type { CardLanguage } from '../../shared/foundation/character-card';
import { headVerdict, planEndsAt } from './reply-opening-head';
import { asksForEnglish, chatLooksChinese, ReplyDraftGuard } from './reply-draft-guard';
import { talkInEnglish } from './talk-language';
import { behindTail, tailStands } from './reply-opening-tail';
import { withoutBrokenTag } from './broken-tail';

export { APP_CONTINUES_MARKER, APP_OPENING_MARKER, FIXED_OPENING_MARKER } from '../../shared/brain/opening-marker';

/**
 * The app's switch: electron/main.ts passes it to CompanionService.setReplyOpening (off there by default, so the older tests keep
 * the protocol they cover). Off, the reply protocol is byte for byte what it was before I-046; the check of what was shown (the
 * journal's reply-check line, residue only) runs either way.
 *
 * OFF (2026-11-07): the real-Claude A/B did not clear the plan's 150 ms line for her first character
 * (docs/claude/2026-11-07-draft-leak-envelope.md). The stream sends a tiny first piece and then usually pauses before the rest; with a
 * marker that first piece is the invisible marker, so the pause comes before her first word. The user decides whether to accept it.
 *
 * ON (2026-11-11, I-080): two new leak shapes
 * reached the stable build that day (docs/claude/2026-11-11-leak-root-fix-plan.md), so only what follows the fixed marker is shown,
 * whatever came before it; the shape filter stays as the second layer behind the marker.
 */
export const REPLY_OPENING_ENABLED = true;
/**
 * Which marker:
 *   turn   the plan's form: this turn's code (`<sh-open-xxxxxxxx>`), named by one sentence at the start of the turn's protocol text;
 *   fixed  one marker for every turn (`<sh-open>`), named once in the fixed system prompt; the turn's text stays as it was.
 * The first-character A/B decides (docs/claude/2026-11-07-draft-leak-envelope.md).
 */
export type OpeningMode = 'turn' | 'fixed';
export const REPLY_OPENING_MODE: OpeningMode = 'fixed';
/** The mode the app runs with, or false (off): what main.ts, the system prompts and the evaluation use. */
export const APP_REPLY_OPENING: OpeningMode | false = REPLY_OPENING_ENABLED ? REPLY_OPENING_MODE : false;

/** Hex characters of this turn's code in the marker: the first ones of the state tail's nonce (fewer tokens before her first word). */
export const OPENING_CODE_CHARS = 8;
export const openingMarker = (nonce: string): string => `<sh-open-${nonce.slice(0, OPENING_CODE_CHARS)}>`;
/** What this turn's protocol text begins with in place of "先正常回复用户。" ('turn'). */
export const openingSentence = (marker: string): string => `给用户的回复写在本轮开头标记${marker}之后。`;
/** The fixed system prompt's sentence naming it ('fixed'): the same thing the turn sentence says, said once. */
export const OPENING_SYSTEM_SENTENCE = `每一轮给用户的回复都写在开头标记${FIXED_OPENING_MARKER}之后。`;
/**
 * 'fixed', 2026-11-21: every turn's protocol text names the marker again,
 * in place of "先正常回复用户。" — one sentence for one, so the turn grows by a few characters and no sentence. Why: that evening One (zh)
 * forgot the marker in 8 of 13 replies (Mumi from 17:53 on too), and a forgotten marker holds the whole reply until it is complete
 * (+1.3–2.5 s to her first word in the dev journal). false: the turn text is the old one (the 2026-11-07 A/B's fixed form).
 */
export const FIXED_TURN_REMINDER = true;
export const FIXED_TURN_SENTENCE = `给用户的回复写在开头标记${FIXED_OPENING_MARKER}之后。`;
/**
 * 2026-11-23 (user "按推荐", docs/claude/2026-11-23-opening-marker-plan.md option A): where that one sentence sits.
 *   lead  the old place: the first sentence of the turn's protocol text, in the middle of the background she reads first;
 *   end   the very last line she reads before she writes: after the user's current message (every turn shape: the single-block
 *         opening, the follow-up turn, a prepared opening's second block, a call's turn). Nothing is added or reworded; the protocol text
 *         simply starts at "回复正文结束后，…". What the model read last is what it follows best, and the line is behind everything a
 *         prefix cache holds, so the cache cannot get worse.
 * To go back: 'lead'.
 */
export type ReminderPlace = 'lead' | 'end';
export const FIXED_TURN_REMINDER_AT: ReminderPlace = 'end';
/**
 * How the sentence travels from the protocol text to the end of the prompt: the protocol text (MoodReplyProtocol.instruction) ends with
 * this slot, and the one place that builds the final prompt (buildCodexChatPrompt) takes it out and puts the sentence last.
 */
export const OPENING_CLOSING_SLOT = '\n<sh-closing-slot>';
/** `persona` without the slot, and the closing line the slot stood for ('' when it was not there: nothing changes). */
export function takeClosingSlot(persona: string): { persona: string; closing: string } {
  if (!persona.includes(OPENING_CLOSING_SLOT)) return { persona, closing: '' };
  return { persona: persona.split(OPENING_CLOSING_SLOT).join(''), closing: FIXED_TURN_SENTENCE };
}

/** A well-formed opening marker of any form: one of another turn, or one she made up, when it is not this turn's. */
const OPENING_SHAPE = /<\/?sh-open(?:-[a-f0-9]{1,32})?>/iu;
/** Any opening-marker shape, also cut off before its ">": never shown. */
const ANY_OPENING = /<\/?sh-open(?:-[a-f0-9]{0,32})?>?/giu;

type WordRule = Exclude<InternalWordRule, 'english-line'>;
const WORD_RULES = INTERNAL_WORD_RULES.filter((rule): rule is WordRule => rule !== 'english-line');
const RULES: Readonly<Record<WordRule, RegExp>> = {
  marker: /<\/?sh-(?:open(?:-[a-f0-9]{0,32})?|(?:state|memorial|setting|file)-[a-f0-9]{0,32})>?/iu,
  'body-label': /正文\s*[:：]/u,
  'tail-word': /尾注|状态标记|开头标记|私有上下文/u,
  'memorial-field': /纪念(?:邀请|提议)|私有提议|(?<![A-Za-z])["“]?(?:quote|purpose|invite|memorial)["”]?\s*[:：=]/iu,
  'field-name': /(?<![A-Za-z])["“]?(?:context|delta|confidence|gesture)["”]?\s*[:：=]/iu,
};
/**
 * Units of their own whatever is around them: a marker, and a drafted reply's label. With `wholeLine` the label (and a private marker she
 * only named) takes the rest of its line along (a draft of the reply, when more follows it); without, only the label (the reply itself follows it on the line).
 */
const hardSource = (rule: WordRule, wholeLine: boolean): string | null =>
  rule === 'marker' ? String.raw`<\/?sh-(?:open(?:-[a-f0-9]{0,32})?|(?:state|memorial|setting|file)-[a-f0-9]{0,32})>?` + (wholeLine ? String.raw`(?:(?<=<\/?sh-[smf][a-z]+-[a-f0-9]*>?)[^\n]*)?` : '')
    : rule === 'body-label' ? String.raw`正文\s*[:：]` + (wholeLine ? String.raw`[^\n]*` : '') : null;

/** The rules that count this turn: one the user's own message also matches does not (she may be talking about 尾注 in a thesis). */
function activeRules(userText: string): WordRule[] {
  return WORD_RULES.filter(rule => !RULES[rule].test(userText));
}
/** A sentence of English words only (three or more, no Chinese or Japanese or Korean): in a Chinese chat, self-talk inside a plan. */
const englishLine = (unit: string): boolean => !/[㐀-鿿぀-ヿ가-힯]/u.test(unit) && /[A-Za-z]{2,}(?:[\s,.'’-]+[A-Za-z]{2,}){2,}/u.test(unit);
/** The same inside text that is known to stand behind planning: two words are enough, whatever stands between them ("optional; skip."). */
const englishScrap = (unit: string): boolean => !/[㐀-鿿぀-ヿ가-힯]/u.test(unit) && /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}/u.test(unit);

/** One English word alone on its line ("Skip."), in front of words that are not English: behind planning that is planning too. */
const englishWord = (unit: string): boolean => !CJK.test(unit) && /[A-Za-z]{2,}/u.test(unit);

/** Which of the protocol's own words `text` holds (none that the user's message holds too). Names only, for the reply's check. */
export function internalWords(text: string, userText = ''): InternalWordRule[] {
  return activeRules(userText).filter(rule => RULES[rule].test(text));
}

interface Unit { start: number; end: number; rules: InternalWordRule[] }

/** Lines and sentences of `text`; a marker and a "正文：" label (with the rest of its line, `wholeLine`) are units of their own. */
function unitsOf(text: string, active: readonly WordRule[], wholeLine: boolean): Unit[] {
  const units: Unit[] = [];
  const add = (start: number, end: number, rules?: InternalWordRule[]) => {
    if (end > start) units.push({ start, end, rules: rules ?? active.filter(rule => RULES[rule].test(text.slice(start, end))) });
  };
  const soft = (from: number, to: number) => {
    const ends = /\n|[。！？!?…]+[”’」』）)]*/gu;
    ends.lastIndex = from;
    let start = from;
    for (let match = ends.exec(text); match && match.index < to; match = ends.exec(text)) {
      const end = Math.min(to, match.index + match[0].length);
      add(start, end); start = end;
    }
    add(start, to);
  };
  const hard = active.filter(rule => hardSource(rule, wholeLine));
  if (!hard.length) { soft(0, text.length); return units; }
  const pattern = new RegExp(hard.map(rule => `(${hardSource(rule, wholeLine)})`).join('|'), 'giu');
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    soft(at, match.index);
    add(match.index, match.index + match[0].length, [hard[match.slice(1).findIndex(Boolean)]]);
    at = match.index + match[0].length;
  }
  soft(at, text.length);
  return units;
}

export interface OpeningCut { text: string; chars: number; rules: InternalWordRule[] }

/** The last stretch of units without a protocol word ('' when there is none); with `afterPlan`, only one behind the first plan unit. */
function lastClean(text: string, units: readonly Unit[], afterPlan: boolean): string {
  const floor = afterPlan ? units.findIndex(unit => unit.rules.length) + 1 : 0;
  let last = units.length - 1;
  while (last >= floor && (units[last].rules.length || !text.slice(units[last].start, units[last].end).trim())) last--;
  if (last < floor) return '';
  let first = last;
  while (first > floor && !units[first - 1].rules.length) first--;
  return text.slice(units[first].start, units[last].end).replace(ANY_OPENING, '').trim();
}

/**
 * A reply she wrote without this turn's marker: when it holds the protocol's own words, her reply is the last stretch of lines and
 * sentences without any; everything else goes. A "正文：…" line is a draft of the reply when more follows it, and the reply itself
 * when nothing does. In a Chinese chat (`chinese`), a sentence of English words only counts as part of such a plan too. No protocol
 * words: `text` exactly as it is (an English sentence alone never cuts anything). Nothing left: '' (an emptied reply, F4).
 * `afterPlan`: her reply can only come behind the plan (she wrote this turn's marker with nothing after it, so what stands in front
 * of the plan is no reply put before a closing note); without it, a reply in front of a closing note ("…
尾注：") stays. `planning`: the text is known to stand behind planning, so it is cut even when it holds none of the words itself.
 */
export function openingCut(text: string, options: { userText?: string; chinese?: boolean; afterPlan?: boolean; planning?: boolean } = {}): OpeningCut {
  const active = activeRules(options.userText ?? '');
  const marked = (units: Unit[], test: (unit: string) => boolean): Unit[] => units.map(unit => !unit.rules.length && test(text.slice(unit.start, unit.end)) ? { ...unit, rules: ['english-line'] } : unit);
  const english = (units: Unit[]): Unit[] => {
    if (options.chinese !== true) return units;
    if (!options.planning) return marked(units, englishLine);
    const scraps = marked(units, englishScrap), hers = scraps.findIndex(unit => !unit.rules.length && CJK.test(text.slice(unit.start, unit.end)));
    return hers < 0 ? scraps : [...marked(scraps.slice(0, hers), englishWord), ...scraps.slice(hers)];
  };
  const first = unitsOf(text, active, true);
  if (!options.planning && !first.some(unit => unit.rules.length)) return { text, chars: 0, rules: [] };
  const units = english(first);
  if (options.planning && !units.some(unit => unit.rules.length)) return { text, chars: 0, rules: [] };
  const afterPlan = options.afterPlan === true;
  const kept = lastClean(text, units, afterPlan) || lastClean(text, english(unitsOf(text, active, false)), afterPlan);
  const rules = INTERNAL_WORD_RULES.filter(rule => units.some(unit => unit.rules.includes(rule)));
  return { text: kept, chars: Math.max(0, text.trim().length - kept.length), rules };
}

/** Her complete words out of a complete text (nothing of the private tail in it), and how the marker went. */
export interface OpeningReply {
  /** What goes on to the head filter. */
  text: string;
  /** ok: a real marker; empty: a marker with nothing behind it; missing: none, or only one she named in her planning. */
  state: 'ok' | 'empty' | 'missing';
  /** Characters in front of the real marker ('ok'). */
  before: number;
  /** What the cut of a reply without a real marker dropped (openingCut). */
  cut: number; rules: InternalWordRule[];
}

/** Her message this turn is about the marker itself: her reply may then name it. */
const ASKS_ABOUT_MARKER = /sh-?open|标记|记号|(?<![A-Za-z])markers?(?![A-Za-z])/iu;

/**
 * The one place that decides what of a complete reply is hers (for the gate below and the session record):
 * behind the real marker; else, when she only named it, what can still be her words behind the last mention; else the forgotten-marker cut.
 */
export function replyAfterOpening(text: string, options: { marker?: string | null; userText?: string; chinese?: boolean } = {}): OpeningReply {
  const goesOn = text.lastIndexOf(APP_CONTINUES_MARKER);
  if (goesOn >= 0) {
    // Her reply went on after a closer look: two streams, each may begin with planning.
    const first = replyAfterOpening(text.slice(0, goesOn), options), more = replyAfterOpening(text.slice(goesOn + APP_CONTINUES_MARKER.length), options);
    return { ...first, text: first.text + more.text, cut: first.cut + more.cut + more.before };
  }
  const marker = options.marker === undefined ? FIXED_OPENING_MARKER : options.marker;
  const start = replyStart(text, { marker, asked: ASKS_ABOUT_MARKER.test(options.userText ?? '') });
  if (start) return { text: start.to < text.length ? text.slice(start.from, start.to).trim() : text.slice(start.from).trimStart(), state: 'ok', before: text.slice(0, start.at).trim().length, cut: 0, rules: [] };
  const cutOptions = { userText: options.userText, chinese: options.chinese }, marks = openingMarks(text, marker);
  if (!marks.some(mark => mark.place !== 'empty')) {
    // No marker, or one with nothing behind it (what stands in front of it is judged).
    const cut = openingCut(marks.length ? text.slice(0, marks[0].at) : text, { ...cutOptions, afterPlan: marks.length > 0 });
    return { text: cut.text, state: marks.length ? 'empty' : 'missing', before: 0, cut: cut.chars, rules: cut.rules };
  }
  // She planned and only named the marker.
  const cut = openingCut(afterNamedMarker(text, marker), { ...cutOptions, planning: true });
  return { text: cut.text, state: 'missing', before: 0, cut: Math.max(0, text.trim().length - cut.text.length), rules: cut.rules.length ? cut.rules : ['marker'] };
}

/** The stream opened with the marker (no words in front of it, or a thinking block that is over): the reply streams. */
export function opensAtOnce(text: string, marker: string): boolean {
  return streamingMarker(text, marker) >= 0;
}
/** The first marker her reply can stream from; -1: none yet. */
function streamingMarker(text: string, marker: string): number {
  for (let at = text.indexOf(marker); at >= 0; at = text.indexOf(marker, at + marker.length)) if (streamsAfter(text.slice(0, at))) return at;
  return -1;
}
/** One of the private tail's markers as written. */
const TAIL_MARK = /^<(\/?)sh-[^<>\s]*>/u;

/**
 * Where the private tail really begins in `raw`; -1: not here (yet). She may name it in her planning as well ("…, then <sh-state-…>JSON"), and
 * what follows a mention is not the tail. On a line of its own it is the tail (she is asked to write it so), and so it is behind her words with
 * its JSON (reply-opening-tail.ts); the same behind planning whose real marker has not come waits, and so does one in the middle of a sentence. Decided by what stands
 * in front of each one in turn, so it never depends on how the stream was cut; what is left undecided is decided at the end (`final`).
 */
export function realTailAt(raw: string, options: { marker?: string | null; userText?: string; chinese?: boolean; tailAt(text: string): number }, final = true): number {
  const seen: Array<{ at: number; end: number; own: boolean }> = [];
  for (let from = 0; ;) {
    const hit = options.tailAt(raw.slice(from));
    if (hit < 0) break;
    const at = from + hit, mark = TAIL_MARK.exec(raw.slice(at)), end = at + (mark?.[0].length ?? 1);
    from = end;
    if (mark?.[1] && seen.length) continue; // the end of one that was judged
    const before = raw.slice(0, at), line = before.slice(before.lastIndexOf('\n') + 1), opened = openingMarks(before, options.marker).length > 0;
    const stands = tailStands(line, raw.slice(end), opened, final), own = stands === 'tail';
    if (stands === 'wait') return -1;
    if (own && (!opened || replyAfterOpening(before, options).state !== 'missing')) return at;
    seen.push({ at, end, own });
  }
  if (!final) return -1;
  const tail = seen.find(item => item.own) ?? seen[0];
  if (!tail) return /<\/?sh-(?!open)[a-z0-9-]*$/iu.exec(raw)?.index ?? -1; // a tail cut off in its marker
  const start = replyStart(raw, { marker: options.marker });
  if (start && start.at > tail.at) return -1;
  if (tail.own) return tail.at;
  // Only named in a sentence: with more lines behind it (or her real marker in front) it was no tail at all.
  return start || /\n\s*\S/u.test(behindTail(raw.slice(tail.end))) ? -1 : tail.at;
}
/** `text` without the private markers she only named (they must not look like the tail downstream). */
function withoutTailMarks(text: string, tailAt: (text: string) => number): string {
  for (let at = tailAt(text); at >= 0; at = tailAt(text)) text = text.slice(0, at) + text.slice(at + (TAIL_MARK.exec(text.slice(at))?.[0].length ?? 1));
  return text;
}
const ANY_TAIL = /<\/?sh-(?:state|memorial|setting|file)-[a-f0-9]{1,32}>/iu;
const anyTailAt = (text: string): number => ANY_TAIL.exec(text)?.index ?? -1;
export interface OpeningGateOptions {
  /** This turn's opening marker (openingMarker). */
  marker: string;
  /** Where this turn's private tail begins in `text` (its first private marker), -1 while it has not. */
  tailAt(text: string): number;
  /** `text`, the start of what follows the marker (no leading blanks), may still turn into a private marker. */
  mayBeTail(text: string): boolean;
  /** The user's message this turn (words it holds do not count as the protocol's). */
  userText?: string;
  /** A Chinese chat (and not one asking for English): an English-only sentence inside a plan counts as part of it. */
  chinese?: boolean;
  /**
   * The stream opened with the marker, and the marker came again while the head filter still holds everything (she planned behind the first
   * one): `quiet` hands on what stands in front of the second and says whether still nothing was shown; `restart` forgets what is held.
   * Absent: a second marker is only left out, as it is once anything was shown. `goesOn`: the app says that her reply goes on in a new stream
   * (APP_CONTINUES_MARKER): the head filter begins anew and `quiet` is about what follows; what was shown stays.
   */
  /** Another gate stands behind this one: a marker written again is left in for it. */
  passMarkers?: boolean;
  again?: { quiet(before: string): boolean; restart(): void; goesOn?(): void };
}

/**
 * Stands in front of the reply protocol's stream (MoodReplyProtocol): push() returns what goes on to the head filter and the tail
 * handling now, finish() what is left. Only what follows this turn's real marker passes; see the top of this file. The result never
 * depends on where the stream was cut.
 */
export class OpeningGate {
  /** before: nothing decided (everything so far is in `pending`); open: the reply streams; pass: everything goes through. */
  private phase: 'before' | 'open' | 'pass' = 'before';
  private pending = '';
  /** In the reply: the end of the last chunk while it may be the start of a marker (or its closing form), or a second marker not judged yet. */
  private carry = '';
  /** The reply so far while nothing of it was shown (`again`); null once something was, or nobody asks. */
  private unseen: string | null;
  /** The start of the reply while headVerdict has not let it go; null once it did. */
  private head: string | null;
  /** The reply goes on behind the app's own words (a closer look). */
  private further = false;
  /** What is never shown in the reply: this turn's marker and the app's own, also closed. */
  private readonly forms: readonly string[];
  /** How the marker went (null while nothing decided it yet). */
  state: ReplyMarkerState | null = null;
  /** Characters in front of the marker that were dropped ('ok' only). */
  beforeChars = 0;
  /** What the forgotten-marker cut dropped (openingCut), by length and rule names. */
  cutChars = 0;
  rules: InternalWordRule[] = [];

  constructor(private readonly options: OpeningGateOptions) {
    this.forms = [options.marker, APP_OPENING_MARKER, APP_CONTINUES_MARKER].flatMap(marker => [marker, '</' + marker.slice(1)]);
    this.unseen = options.again ? '' : null;
    this.head = options.again ? '' : null;
  }

  push(text: string): string {
    if (!text) return '';
    if (this.phase === 'pass') return text;
    if (this.phase === 'open') return this.reply(text, false);
    this.pending += text;
    return this.judge(false);
  }

  /**
   * The stream ended. `complete`: it ended as a finished reply. A turn that was stopped, superseded or failed before her words after
   * the marker began (or while her planning still held them) shows nothing of what it held.
   */
  finish(complete = true): string {
    if (this.phase === 'pass') return '';
    if (this.phase === 'open') return this.reply('', true);
    if (complete) return this.judge(true);
    this.state = this.pending.includes(this.options.marker) ? 'empty' : OPENING_SHAPE.test(this.pending) ? 'foreign' : 'missing';
    this.pending = ''; this.phase = 'pass';
    return '';
  }

  /** The private tail began downstream: whatever the gate still holds belongs to it, as written. Nothing is held after this. */
  release(): string {
    const held = (this.head ?? '') + this.carry + this.pending;
    this.carry = ''; this.pending = ''; this.head = null;
    this.phase = 'pass';
    return held;
  }

  /** Nothing went on yet: does the reply begin in what is here, or is it held (planning in front, no marker yet)? */
  private judge(final: boolean): string {
    const raw = this.pending, tail = realTailAt(raw, this.options, final);
    const visible = tail < 0 ? raw : raw.slice(0, tail), rest = tail < 0 ? '' : raw.slice(tail);
    const app = visible.indexOf(APP_OPENING_MARKER);
    if (app >= 0) {
      // The app opens the reply here: of what stands in front only words behind a real marker of hers count.
      const mine = visible.slice(0, app), words = replyAfterOpening(mine, this.options);
      const kept = words.state === 'ok' ? this.clean(words.text) : '';
      this.beforeChars = words.state === 'ok' ? words.before : mine.trim().length;
      return this.open(kept + raw.slice(app + APP_OPENING_MARKER.length), final);
    }
    const at = streamingMarker(visible, this.options.marker);
    if (at >= 0) {
      const body = raw.slice(at + this.options.marker.length).trimStart();
      const mine = tail < 0 ? body : visible.slice(at + this.options.marker.length).trimStart();
      if (!final && tail < 0 && (!mine || this.options.mayBeTail(mine))) return '';
      if (mine) {
        this.beforeChars = visible.slice(0, at).trim().length;
        return this.open(body, final);
      }
    }
    return tail < 0 && !final ? '' : this.settle(visible, rest);
  }

  private open(text: string, final: boolean): string {
    this.state = 'ok'; this.phase = 'open'; this.pending = '';
    return this.reply(text, final);
  }

  /** The whole of it is here (the tail began, or the stream ended) and the reply had not begun: what of it is hers (replyAfterOpening). */
  private settle(visible: string, rest: string): string {
    this.phase = 'pass'; this.pending = '';
    const words = replyAfterOpening(visible, this.options);
    this.state = words.state === 'missing' && !visible.includes(this.options.marker) && OPENING_SHAPE.test(visible) ? 'foreign' : words.state;
    this.beforeChars = words.before; this.cutChars = words.cut; this.rules = words.rules;
    const said = withoutTailMarks(words.text, this.options.tailAt);
    if (words.state === 'ok') return this.clean(said) + rest;
    if (!words.rules.length) return said + rest;
    const text = this.clean(said);
    return text + (text && rest ? '\n' : '') + rest;
  }

  private clean(text: string): string { return this.forms.reduce((value, form) => value.split(form).join(''), text); }

  /** In the reply: a marker written again, or closed, is not shown. */
  private reply(text: string, final: boolean): string {
    let value = this.carry + text;
    this.carry = '';
    const on = value.indexOf(APP_CONTINUES_MARKER);
    if (on >= 0 && this.options.again?.goesOn) {
      this.options.again.quiet(this.reply(value.slice(0, on), true));
      this.options.again.goesOn();
      this.unseen = ''; this.head = ''; this.further = true;
      return this.reply(value.slice(on + APP_CONTINUES_MARKER.length), final);
    }
    if (this.head !== null) {
      const start = this.pastHead(this.head + value, final);
      if (start === null) return '';
      value = start;
    }
    if (this.unseen !== null) {
      const waiting = this.secondMarker(value, final);
      if (waiting === null) return '';
      value = waiting;
    }
    if (this.options.passMarkers) return value;
    value = this.clean(value);
    for (let n = Math.min(value.length, Math.max(...this.forms.map(form => form.length)) - 1); n > 0; n--) {
      const end = value.slice(-n);
      if (!this.forms.some(form => form.startsWith(end))) continue;
      // At the very end a cut-off marker is dropped; a lone "<" (or "</", "<s") is ordinary text.
      if (final) { if (/^<\/?sh-/u.test(end)) value = value.slice(0, -n); }
      else { this.carry = end; value = value.slice(0, -n); }
      break;
    }
    if (this.unseen !== null) this.unseen += value;
    return value;
  }

  /**
   * The start of the reply, held while it may be planning (headVerdict). Returns what goes on, or null while it is held. Planning ends at a
   * marker, at the end of its thinking block, or with her words: then what is hers in them is found as it is behind a marker she only named.
   */
  private pastHead(text: string, final: boolean): string | null {
    const { marker } = this.options, options = { chinese: this.options.chinese, goesOn: this.further };
    for (;;) {
      if (!text.trim() && !final) { this.head = text; return null; }
      // A marker that is not all here yet tells nothing: held, it is no word of the reply's (and none behind a marker).
      const tail = this.options.tailAt(text), words = tail >= 0 ? text.slice(0, tail) : final ? text : text.replace(/<\/?(?:s(?:h(?:-[a-z0-9-]*)?)?)?$/iu, ''), at = words.indexOf(marker), over = final || tail >= 0 || at >= 0;
      const head = at >= 0 ? words.slice(0, at) : words;
      const verdict = headVerdict(head, { ...options, over });
      if (verdict === 'no' || (verdict === 'wait' && over && at < 0)) break;
      if (verdict === 'wait' && !over) { this.head = text; return null; }
      // Hers, unless her own marker opens the reply further on (c616): with none, all of it goes on as it is.
      if (verdict === 'maybe') {
        const end = planEndsAt(words, marker, { over: final || tail >= 0, asked: ASKS_ABOUT_MARKER.test(this.options.userText ?? '') });
        if (end === 'wait') { this.head = text; return null; }
        if (!end) break;
        this.beforeChars += words.slice(0, end.at).trim().length;
        text = text.slice(end.end).trimStart();
        continue;
      }
      const past = pastThinking(head), next = past && head.slice(past).trim() ? past : at >= 0 ? at + marker.length : -1;
      if (next >= 0) {
        // The words behind the next marker are hers, unless it was only named there.
        if (next !== past && !final && tail < 0 && markerUndecided(words.slice(next), words.slice(0, at))) { this.head = text; return null; }
        if (next !== past && markerPlace(words.slice(0, at), words.slice(next)) === 'named') {
          if (!over || (!final && tail < 0)) { this.head = text; return null; }
        } else {
          this.beforeChars += head.trim().length;
          text = text.slice(next).trimStart();
          continue;
        }
      }
      if (!final && tail < 0) { this.head = text; return null; }
      const real = replyAfterOpening(words, this.options);
      const cut = real.state === 'ok' ? { text: real.text, rules: real.rules } : openingCut(afterNamedMarker(words, marker), { userText: this.options.userText, chinese: this.options.chinese, planning: true });
      const kept = this.clean(cut.text).replace(/^[.,]\s+/u, '').trimEnd();
      if (kept) { this.cutChars += Math.max(0, words.trim().length - kept.length); this.rules = cut.rules; text = kept + (tail < 0 ? '' : '\n' + text.slice(tail)); }
      // Nothing of hers in it (an emptied reply: the host says a short line of her own). A tag that never closed says nothing about the words behind it.
      else if (!this.further && !/^\s*</u.test(head)) { this.cutChars += words.trim().length; this.rules = cut.rules; text = tail < 0 ? '' : text.slice(tail); }
      break;
    }
    this.head = null;
    return text;
  }

  /**
   * Nothing of the reply was shown yet: a marker in `value` that stands as a real one opens the reply again, and what stood in front of it is
   * planning. Returns what goes on, or null while the next character is needed to tell. Once anything was shown nothing is taken back: the
   * bubble, the voice, the beats and the archive already share it, so the marker is left out and the reply stays one reply.
   */
  private secondMarker(value: string, final: boolean): string | null {
    const again = this.options.again!, { marker } = this.options;
    if (!again.quiet('')) { this.unseen = null; return value; }
    for (let at = value.indexOf(marker); at >= 0; at = value.indexOf(marker)) {
      const tail = this.options.tailAt(value);
      if (tail >= 0 && tail < at) return value;
      const before = this.clean(value.slice(0, at)), body = value.slice(at + marker.length);
      if (!again.quiet(before)) { this.unseen = null; return body; }
      this.unseen += before;
      if (!final && tail < 0 && markerUndecided(body, this.unseen!)) { this.carry = value.slice(at); return null; }
      value = body;
      if (!this.unseen!.trim() || markerPlace(this.unseen!, body) !== 'opens') continue;
      again.restart();
      this.beforeChars += this.unseen!.trim().length;
      this.unseen = '';
      value = body.trimStart();
    }
    return value;
  }
}

/** Her words out of one complete raw reply of any turn (the session record; its private tail may still stand behind them): what the gate made of it live. `userText`: the message it answers; `language`: her card's (unset: a Chinese card); `herLast`: the reply of hers before this one (talk-language.ts). */
export function wordsOfRaw(raw: string, userText?: string, language: CardLanguage = 'zh-CN', herLast?: string | null): string {
  const marker = raw.includes(FIXED_OPENING_MARKER) ? FIXED_OPENING_MARKER
    : [...raw.matchAll(/<sh-open-[a-f0-9]{1,32}>/gu)].find(match => match[0] !== APP_OPENING_MARKER && match[0] !== APP_CONTINUES_MARKER)?.[0] ?? FIXED_OPENING_MARKER;
  raw = sinceAgain(raw); // a reply that started over (claude-refused-leg.ts): only the new one
  // The chat's language as the live path read it (companion.ts), from the same three: her words alone say nothing about an English plan.
  const chinese = chatLooksChinese(userText ?? '', raw, language), asked = asksForEnglish(userText ?? '', language);
  // Behind her marker in an English talk the guard works as when English was asked for (talk-language.ts).
  const englishAsked = asked || (talkInEnglish(herLast) && raw.trimStart().startsWith(marker)), freshGuard = () => new ReplyDraftGuard([], { chinese, englishAsked });
  // One part of her words as the draft filter left it on screen; the private tail behind them is not the filter's.
  const filtered = (value: string): string => { const tail = anyTailAt(value), filter = freshGuard(); return filter.push(tail < 0 ? value : value.slice(0, tail)) + filter.finish() + (tail < 0 ? '' : value.slice(tail)); };
  // Whether anything was on screen when a marker came again is the draft filter's to say, as it was live (c616: a plan it held stayed in the record).
  let done = '', words = '', shown = false, guard = freshGuard();
  const gate = new OpeningGate({ marker, chinese: chinese && !asked, userText, tailAt: anyTailAt, mayBeTail: text => '<sh-'.startsWith(text.slice(0, 4)),
    again: { quiet: before => { words += before; if (before && guard.push(before).trim()) shown = true; return !shown; }, restart: () => { words = ''; guard = freshGuard(); },
      goesOn: () => { done += filtered(words); words = ''; shown = false; guard = freshGuard(); } } });
  const pushed = gate.push(raw); // before `words` is read: the gate may hand on through `again`
  words += pushed;
  const held = gate.finish(true);
  return withoutBrokenTag(done + filtered(words + held));
}
