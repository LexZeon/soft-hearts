// I-098 B: when and how often the post-reply judge is asked (electron/brain/speak-only/rules.ts). One call per message at most, after
// her reply completed; the next message aborts a call still running (its answer is then never used); a call that takes longer
// than `timeoutMs` is aborted; a daily cap (memory only). Nothing is retried. Whether and how the answer moves her mood is the
// companion's (CompanionService, the tail's own path).
import { orAborted } from './abort';
import { PLAIN_EMOJI_MANNER, type EmojiManner } from '../../../shared/stage';
import { PlayfulGate, type PlayfulExchange } from './playful';
import { readsYouEnabled } from '../../../shared/behaviors/reads-you/knobs';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, speakOnlyJudgeSystem, type JudgeEmoji, type SpeakOnlyJudgeInput, type SpeakOnlyJudgment } from './judge';

/** Which haiku answered: the reactions' warm process (a second step on it) or a one-off call (electron/brain/speak-only/route.ts). */
export type SpeakOnlyVia = 'warm' | 'one-shot';
/** An answer that says which haiku gave it. */
export interface SpeakOnlyAnswer { text: string; via: SpeakOnlyVia }
/**
 * The small model's one call: prompt, fixed system prompt, abort signal, whose turn it is about (unknown: never a process that has heard another's) → its text, or its text and which haiku answered
 * (electron/brain/speak-only/route.ts in the app: the reactions' warm haiku when it is there, else quickLineWithClaude).
 */
export type SpeakOnlyAsk = (prompt: string, systemPrompt: string, signal: AbortSignal, whose?: string) => Promise<string | SpeakOnlyAnswer>;

/** I-265: the standalone emoji, as the judge uses it (electron/wiring/stage-wiring.ts). */
export interface SpeakOnlyEmojiPort {
  /** The ones that may be sent now (switched on, ticked, she is on screen); none: the judge is not asked about it. */
  offered(): readonly JudgeEmoji[];
  /** I-266: how she may send them (absent: as often as before, playful or not). */
  manner?(): EmojiManner;
  /** The judge picked one for reply `id`, and that reply is still the newest. */
  chosen(id: string, emoji: JudgeEmoji['id']): void;
  /** One was picked, but its reply was stopped or is no longer the newest: not sent (the stage's journal row says so). */
  dropped?(emoji: JudgeEmoji['id']): void;
}

/**
 * I-287 step 1g: her day, as the judge uses it (electron/memory/her-day/said-now.ts implements it; the brain never imports the memory part).
 * Her own words about her day ride on this one call as an optional field.
 */
export interface SpeakOnlyHerDayPort {
  /** The field for this character's turn, or null: not asked (her day off for her, not the shown one, today's count reached). */
  field(characterId: string | undefined, own?: boolean): { key: string; sentence: string } | null;
  /** A judged answer of a turn that is still the current one and the newest: the field as it came. The port reads and checks it. */
  said(turn: { characterId: string; userText: string; reply: string }, value: unknown): void;
}

/**
 * I-304: whether she hopes for an answer to what she just said, and how long she waits, as one field of the same note (electron/initiative/moments/
 * wait-answer.ts implements it; the brain never imports the initiative part).
 */
export interface SpeakOnlyWaitPort {
  /** The field, or null: not asked (its switch is off). */
  field(): { key: string; sentence: string } | null;
  /** The field of an accepted note about a reply the user got, as it came; the port reads it. `userText`: what the user had said. */
  said(turn: { id: string; characterId: string; userText: string }, value: unknown): void;
}

export interface SpeakOnlyJudgeOptions {
  ask: SpeakOnlyAsk;
  /** I-304 (absent: never asked, the prompt is as before). */
  wait?: SpeakOnlyWaitPort | null;
  emoji?: SpeakOnlyEmojiPort | null;
  /** I-287 step 1g: her day's optional field (absent: never asked, the prompt is as before). */
  herDay?: SpeakOnlyHerDayPort | null;
  /** I-266: haiku's one call whether an exchange is playful (playful.ts), asked only for an emoji she picked while 「只在玩闹的时候发」 is on. Absent: none is sent then. */
  playful?: SpeakOnlyAsk | null;
  timeoutMs?: number;
  dailyCap?: number;
  clock?: () => number;
  localDate?: (ms: number) => string;
}

/**
 * What one message's judge came to (never text):
 * - judged: a usable answer (`judgment`), and `raw` its text for the experiment's private record;
 * - unusable: answered, but the answer failed the tail's rules (or was low confidence);
 * - failed: the call threw or timed out; capped: today's cap was reached (no call);
 * - superseded: a newer message began (or the turn stopped being current) before the answer was used.
 */
export type SpeakOnlyOutcome =
  | { kind: 'judged'; judgment: SpeakOnlyJudgment; raw: string; ms: number; via?: SpeakOnlyVia }
  | { kind: 'unusable'; raw: string; ms: number; via?: SpeakOnlyVia }
  | { kind: 'failed'; ms: number }
  | { kind: 'capped' }
  | { kind: 'superseded' };

/** The note of a reply she kept her own note of (second-read.ts). */
export type SecondLook = (judgment: SpeakOnlyJudgment) => void;

/** How many of her last lines the fact is about. */
const EMOJI_LINES = 8;

export class SpeakOnlyJudge {
  /** Her newest line accepted, typed or spoken, desktop or stage (per character): the one view of "is this still the newest". */
  private readonly newest = new Map<string, string>();
  /** The call running for each character's line. */
  private readonly running = new Map<string, AbortController>();
  private readonly asked = new Set<string>();
  private day = '';
  private count = 0;
  /** Counts for tests and the developer line. */
  readonly stats = { asked: 0, judged: 0, unusable: 0, failed: 0, capped: 0, superseded: 0 };

  private readonly gate: PlayfulGate | null;

  constructor(private readonly options: SpeakOnlyJudgeOptions) { this.gate = options.playful ? new PlayfulGate(options.playful) : null; }

  /**
   * A line to her was accepted, typed or spoken, before anything awaits (companion.ts). Nothing asked about an earlier one of hers is used from
   * now on, even before her mood has taken this one in: its call still running is aborted, and its second look is too late.
   */
  heard(characterId: string, id: string): void {
    if (this.newest.get(characterId) === id) return;
    this.newest.set(characterId, id);
    this.running.get(characterId)?.abort();
  }
  /** I-266: a new message or a new spoken line: an emoji still waiting for haiku's yes does not come any more. */
  emojiTurn(): void { this.gate?.drop(); }
  /** No newer line to her was accepted since this one, so an answer about it may still be used. */
  isLatest(characterId: string, id: string): boolean { return this.newest.get(characterId) === id; }
  /** A newer line to her has been accepted than this one. Where none was heard at all, nothing is newer. */
  superseded(characterId: string, id: string): boolean { const newest = this.newest.get(characterId); return newest !== undefined && newest !== id; }
  /** I-265: the picked emoji goes beside her (the caller has checked the reply is still hers and the newest). */
  sendEmoji(id: string, emoji: JudgeEmoji['id']): void {
    for (const lines of this.lines.values()) { const line = lines.find(one => one.id === id); if (line) line.sent = true; }
    this.options.emoji?.chosen(id, emoji);
  }
  /** 2026-12-01: picked, and its moment was over before it could be sent. */
  dropEmoji(emoji: JudgeEmoji['id']): void { try { this.options.emoji?.dropped?.(emoji); } catch { /* journal only */ } }
  /** I-266: one of her lines was said while emoji could be sent (memory only, her last eight). */
  emojiLine(id: string, characterId: string): void {
    const lines = this.lines.get(characterId) ?? [];
    if (lines.some(one => one.id === id)) return;
    lines.push({ id, sent: false }); if (lines.length > EMOJI_LINES) lines.shift();
    this.lines.set(characterId, lines);
  }
  private readonly lines = new Map<string, { id: string; sent: boolean }[]>();
  /** I-266: how she may send them now, and how many of this character's last lines came with one. */
  emojiManner(characterId?: string): EmojiManner {
    let manner = PLAIN_EMOJI_MANNER;
    try { manner = this.options.emoji?.manner?.() ?? PLAIN_EMOJI_MANNER; } catch { /* as before */ }
    const lines = characterId === undefined ? [] : this.lines.get(characterId) ?? [];
    return this.options.emoji?.manner && lines.length ? { ...manner, recent: { lines: lines.length, sent: lines.filter(one => one.sent).length } } : manner;
  }
  /**
   * I-266: the one she picked in her own tail. Sent at once (null), or, while 「只在玩闹的时候发」 is on, only after haiku's yes (the promise: its answer,
   * null for none) and while `still`.
   */
  tailEmoji(id: string, emoji: JudgeEmoji['id'], exchange: PlayfulExchange, still: () => boolean): Promise<boolean | null> | null {
    if (!this.emojiManner().playfulOnly) { this.sendEmoji(id, emoji); return null; }
    return (this.gate?.playful(exchange) ?? Promise.resolve(null)).then(playful => {
      try { if (playful === true && still()) this.sendEmoji(id, emoji); else if (playful === true) this.dropEmoji(emoji); } catch { /* cosmetic only */ }
      return playful;
    });
  }
  /** I-265: the emoji she may send now (her own tail asks with the same list, electron/brain/speak-only/tail-extras.ts). */
  emojiOffered(): readonly JudgeEmoji[] { try { return this.options.emoji?.offered() ?? []; } catch { return []; } }
  /** I-287 step 1g: her day's field for this character's turn, or null (not asked). */
  private herDayField(characterId: string | undefined, own?: boolean): { key: string; sentence: string } | null {
    return this.usable(() => this.options.herDay?.field(characterId, own));
  }
  /** I-287: the same field for a turn whose state tail she writes herself (tail-extras.ts): a typed turn is never asked of the judge. */
  herDayOwnField(characterId: string): { key: string; sentence: string } | null {
    return this.herDayField(characterId, true);
  }
  /** I-287 step 1g: a judged answer of the current, newest turn carried her day's field (judgment.ts, or tail-extras.ts for her own tail). */
  herDaySaid(turn: { characterId: string; userText: string; reply: string }, value: unknown): void { try { this.options.herDay?.said(turn, value); } catch { /* her day never changes the mood */ } }

  /** I-304: the wait's field now, or null (not asked). */
  private waitField(): { key: string; sentence: string } | null { return this.usable(() => this.options.wait?.field()); }
  /** An optional field of the note as its port gives it; null: not asked (none, off, unusable, or the port failed). */
  private usable(get: () => { key: string; sentence: string } | null | undefined): { key: string; sentence: string } | null {
    try { const field = get() ?? null; return field && field.key && field.sentence ? field : null; } catch { return null; }
  }
  /**
   * I-304: a reply whose mood note she wrote herself, in its tail (someone else on the full-screen stage; a turn that carries a proposal, which the keepsake offer makes of almost every typed one): the same
   * question, asked the same way, of the same small model, and only its wait is used. Put in her own tail she answered it with the same wait every
   * time (measured 2026-12-22). One call more for such a reply, only while the switch is on. `second` gets the note itself (second-read.ts: a hurt
   * she did not note), unless a newer message began meanwhile: a "just kidding" has the last word, even before her mood has taken it in.
   * Like the judge's own call it is given up when a newer line to her is accepted or the judge closes, and it is not asked at all about a reply
   * that has one already. `current`: still her character's and conversation's; a note that comes after that changed sets no wait.
   */
  async waitOnly(turn: { id: string; characterId: string; current?(): boolean }, input: Pick<SpeakOnlyJudgeInput, 'userText' | 'reply' | 'persona'>, second?: SecondLook): Promise<void> {
    const wait = this.waitField();
    const { id, characterId } = turn;
    if (!wait || this.superseded(characterId, id) || !this.spend()) return;
    const controller = new AbortController(), signal = AbortSignal.any([controller.signal, AbortSignal.timeout(this.options.timeoutMs ?? 20_000)]);
    this.running.set(characterId, controller);
    try {
      const answer = await orAborted(Promise.resolve(this.options.ask(speakOnlyJudgePrompt({ ...input, moodNow: '', wait }), speakOnlyJudgeSystem(readsYouEnabled(process.env)), signal, characterId)), signal);
      if (signal.aborted || turn.current?.() === false) return;
      const judgment = parseSpeakOnlyJudgment(typeof answer === 'object' ? answer.text : answer, [], [], undefined, wait.key);
      this.waitSaid({ id, characterId, userText: input.userText }, judgment?.wait);
      if (judgment) second?.(judgment); // a newer line has given this call up already
    } catch { /* she does not wait then */ }
    finally { if (this.running.get(characterId) === controller) this.running.delete(characterId); }
  }
  /** I-304: an accepted note carried it (judgment.ts, waitOnly). */
  waitSaid(turn: { id: string; characterId: string; userText: string }, value: unknown): void { if (value !== undefined) try { this.options.wait?.said(turn, value); } catch { /* she does not wait then; her mood stands */ } }

  /** Asks about message `id` once (a second call for the same id is 'superseded' and asks nothing). */
  async judge(id: string, input: SpeakOnlyJudgeInput): Promise<SpeakOnlyOutcome> {
    const of = input.characterId ?? '';
    if (this.asked.has(id) || !this.isLatest(of, id)) { this.stats.superseded++; return { kind: 'superseded' }; }
    this.asked.add(id);
    if (this.asked.size > 256) this.asked.delete(this.asked.values().next().value!);
    const clock = this.options.clock ?? Date.now;
    if (!this.spend()) { this.stats.capped++; return { kind: 'capped' }; }
    this.stats.asked++;
    const controller = new AbortController();
    this.running.set(of, controller);
    const started = clock();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 20_000);
    (timer as { unref?: () => void }).unref?.();
    let raw: string, via: SpeakOnlyVia | undefined;
    const emoji = this.emojiOffered(), herDay = this.herDayField(input.characterId), wait = this.waitField();
    try {
      const asked = { ...input, ...(emoji.length ? { emoji, emojiManner: this.emojiManner(input.characterId) } : {}), ...(herDay ? { herDay } : {}), ...(wait ? { wait } : {}) };
      // The host owns the time limit, so it also gives up the wait when the limit is over or a newer message begins, whether or not the call listens to the signal.
      const answer = await orAborted(Promise.resolve(this.options.ask(speakOnlyJudgePrompt(asked), speakOnlyJudgeSystem(readsYouEnabled(process.env)), controller.signal, input.characterId)), controller.signal);
      if (answer && typeof answer === 'object') { raw = answer.text; via = answer.via === 'warm' || answer.via === 'one-shot' ? answer.via : undefined; }
      else raw = answer;
    } catch {
      if (!this.isLatest(of, id)) { this.stats.superseded++; return { kind: 'superseded' }; }
      this.stats.failed++; return { kind: 'failed', ms: clock() - started };
    } finally {
      clearTimeout(timer);
      if (this.running.get(of) === controller) this.running.delete(of);
    }
    const ms = clock() - started;
    if (!this.isLatest(of, id)) { this.stats.superseded++; return { kind: 'superseded' }; }
    if (controller.signal.aborted) { this.stats.failed++; return { kind: 'failed', ms }; }
    const judgment = parseSpeakOnlyJudgment(typeof raw === 'string' ? raw : '', input.actions ?? [], emoji, herDay?.key, wait?.key);
    if (!judgment) { this.stats.unusable++; return { kind: 'unusable', raw: String(raw ?? '').slice(0, 4000), ms, ...(via ? { via } : {}) }; }
    this.stats.judged++;
    return { kind: 'judged', judgment, raw: raw.slice(0, 4000), ms, ...(via ? { via } : {}) };
  }

  /** One call of today's cap; false: none is left. */
  private spend(): boolean {
    const day = (this.options.localDate ?? (ms => new Date(ms).toDateString()))((this.options.clock ?? Date.now)());
    if (day !== this.day) { this.day = day; this.count = 0; }
    if (this.count >= (this.options.dailyCap ?? 800)) return false;
    this.count++;
    return true;
  }

  dispose(): void { this.emojiTurn(); for (const call of this.running.values()) call.abort(); this.running.clear(); this.newest.clear(); }
}
