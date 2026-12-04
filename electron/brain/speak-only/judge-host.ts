// I-098 B: when and how often the post-reply judge is asked (electron/brain/speak-only/rules.ts). One call per message at most, after
// her reply completed; the next message aborts a call still running (its answer is then never used); a call that takes longer
// than `timeoutMs` is aborted; a daily cap (memory only). Nothing is retried. Whether and how the answer moves her mood is the
// companion's (CompanionService, the tail's own path).
import { PLAIN_EMOJI_MANNER, type EmojiManner } from '../../../shared/stage';
import { PlayfulGate, type PlayfulExchange } from './playful';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, SPEAK_ONLY_JUDGE_SYSTEM, type JudgeEmoji, type SpeakOnlyJudgeInput, type SpeakOnlyJudgment } from './judge';

/** Which haiku answered: the reactions' warm process (a second step on it) or a one-off call (electron/brain/speak-only/route.ts). */
export type SpeakOnlyVia = 'warm' | 'one-shot';
/** An answer that says which haiku gave it. */
export interface SpeakOnlyAnswer { text: string; via: SpeakOnlyVia }
/**
 * The small model's one call: prompt, fixed system prompt, abort signal → its text, or its text and which haiku answered
 * (electron/brain/speak-only/route.ts in the app: the reactions' warm haiku when it is there, else quickLineWithClaude).
 */
export type SpeakOnlyAsk = (prompt: string, systemPrompt: string, signal: AbortSignal) => Promise<string | SpeakOnlyAnswer>;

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

export interface SpeakOnlyJudgeOptions {
  ask: SpeakOnlyAsk;
  emoji?: SpeakOnlyEmojiPort | null;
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

/** How many of her last lines the fact is about. */
const EMOJI_LINES = 8;

export class SpeakOnlyJudge {
  private latest: string | null = null;
  private controller: AbortController | null = null;
  private readonly asked = new Set<string>();
  private day = '';
  private count = 0;
  /** Counts for tests and the developer line. */
  readonly stats = { asked: 0, judged: 0, unusable: 0, failed: 0, capped: 0, superseded: 0 };

  private readonly gate: PlayfulGate | null;

  constructor(private readonly options: SpeakOnlyJudgeOptions) { this.gate = options.playful ? new PlayfulGate(options.playful) : null; }

  /** A new message began: an earlier message's call still running is aborted, and its answer will not be used. */
  begin(id: string): void {
    if (this.latest !== id) { this.controller?.abort(); this.controller = null; this.emojiTurn(); }
    this.latest = id;
  }
  /** I-266: a new message or a new spoken line: an emoji still waiting for haiku's yes does not come any more. */
  emojiTurn(): void { this.gate?.drop(); }
  /** The message whose answer may still be used (the newest one begun). */
  isLatest(id: string): boolean { return this.latest === id; }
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

  /** Asks about message `id` once (a second call for the same id is 'superseded' and asks nothing). */
  async judge(id: string, input: SpeakOnlyJudgeInput): Promise<SpeakOnlyOutcome> {
    if (this.asked.has(id) || this.latest !== id) { this.stats.superseded++; return { kind: 'superseded' }; }
    this.asked.add(id);
    if (this.asked.size > 256) this.asked.delete(this.asked.values().next().value!);
    const clock = this.options.clock ?? Date.now;
    const day = (this.options.localDate ?? (ms => new Date(ms).toDateString()))(clock());
    if (day !== this.day) { this.day = day; this.count = 0; }
    if (this.count >= (this.options.dailyCap ?? 800)) { this.stats.capped++; return { kind: 'capped' }; }
    this.count++;
    this.stats.asked++;
    const controller = new AbortController();
    this.controller = controller;
    const started = clock();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 20_000);
    (timer as { unref?: () => void }).unref?.();
    let raw: string, via: SpeakOnlyVia | undefined;
    const emoji = this.emojiOffered();
    try {
      const answer = await this.options.ask(speakOnlyJudgePrompt(emoji.length ? { ...input, emoji, emojiManner: this.emojiManner(input.characterId) } : input), SPEAK_ONLY_JUDGE_SYSTEM, controller.signal);
      if (answer && typeof answer === 'object') { raw = answer.text; via = answer.via === 'warm' || answer.via === 'one-shot' ? answer.via : undefined; }
      else raw = answer;
    } catch {
      if (this.latest !== id) { this.stats.superseded++; return { kind: 'superseded' }; }
      this.stats.failed++; return { kind: 'failed', ms: clock() - started };
    } finally {
      clearTimeout(timer);
      if (this.controller === controller) this.controller = null;
    }
    const ms = clock() - started;
    if (this.latest !== id) { this.stats.superseded++; return { kind: 'superseded' }; }
    if (controller.signal.aborted) { this.stats.failed++; return { kind: 'failed', ms }; }
    const judgment = parseSpeakOnlyJudgment(typeof raw === 'string' ? raw : '', input.actions ?? [], emoji);
    if (!judgment) { this.stats.unusable++; return { kind: 'unusable', raw: String(raw ?? '').slice(0, 4000), ms, ...(via ? { via } : {}) }; }
    this.stats.judged++;
    return { kind: 'judged', judgment, raw: raw.slice(0, 4000), ms, ...(via ? { via } : {}) };
  }

  dispose(): void { this.emojiTurn(); this.controller?.abort(); this.controller = null; this.latest = null; }
}
