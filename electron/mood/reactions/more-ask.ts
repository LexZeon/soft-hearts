import { elsewhereJudgePrompt, moreJudgePrompt, readMoreAnswer, type ElsewhereLine, type SaidLine } from '../../../shared/safety';
import type { HerLine, MorePort, ReactionTimers } from './host-ports';

/** However late an answer may still be of use (electron/safety/asks-first.ts has its own, shorter waits). */
export const MORE_CALL_MS = 25_000;

/** A call waits for her first character no longer than this. */
export const MORE_FIRST_CHAR_MS = 3_000;

/** One message may be asked about in both ways at once. */
const ELSEWHERE = 'elsewhere~';

export interface MoreAskOptions {
  /** The judge can be asked about danger now (on, quota left, Claude there); counts the call for the day. */
  take(): boolean;
  /** One call in a process of its own. */
  ask(prompt: string, signal: AbortSignal): Promise<string>;
  herLine?(): HerLine | null;
  readonly timers: ReactionTimers;
}

interface Out {
  readonly controller: AbortController; readonly tell: (found: 'only' | 'more' | null) => void;
  timer: unknown;
  /** Not begun yet: what it will ask, and the message whose first character it waits for. */
  waits: { lines: readonly ElsewhereLine[]; readonly on: string; readonly timer: unknown } | null;
  readonly prompt: (lines: readonly ElsewhereLine[]) => string;
  /** False: whoever asked needs it no more. */
  readonly wanted?: () => boolean;
}

/**
 * I-117: the second question about 「想死」 and nothing more (shared/safety/more-field.ts). NOT on the warm process: right after an answer of that process to the same words it answers in half
 * the time and wrong more often (2026-12-27: 2 of 14, against 1 of 141 asked first in a fresh one), so each has a process of its own. Started beside her reply that made her first character
 * 0.67 s later (2026-12-27, real processes), so none is started while she has not begun to answer the last thing said: it waits for her first character, for the end of that reply where there
 * is none (`over`), or `MORE_FIRST_CHAR_MS`, whichever comes first. The user's words stay here only as long as that.
 *
 * The question about what was let by with another character (`elsewhere`, electron/safety/let-elsewhere.ts) goes the same way; there the process of its own is a must: it is over with the
 * answer, so nobody's mood is written down with those words in sight.
 */
export class MoreAsk implements MorePort {
  private readonly out = new Map<string, Out>();
  /** The last message, while her reply to it has shown nothing. */
  private silent: string | null = null;
  private stopping = false;
  constructor(private readonly options: MoreAskOptions) {}

  /** The user said `id`: she is about to answer. */
  began(id: string): void { this.silent = id; }
  firstChar(id: string): void { this.over(id); }
  over(id: string): void {
    if (this.silent === id) this.silent = null;
    for (const one of [...this.out.values()]) if (one.waits?.on === id) this.begin(one);
  }

  ask(id: string, lines: readonly SaidLine[], tell: (found: 'only' | 'more' | null) => void, wanted?: () => boolean): boolean { return this.start(id, lines, tell, moreJudgePrompt, wanted); }
  elsewhere(id: string, lines: readonly ElsewhereLine[], tell: (found: 'only' | 'more' | null) => void, wanted?: () => boolean): boolean { return this.start(ELSEWHERE + id, lines, tell, elsewhereJudgePrompt, wanted); }
  herLine(): HerLine | null { return this.options.herLine?.() ?? null; }
  private start(id: string, lines: readonly ElsewhereLine[], tell: Out['tell'], prompt: Out['prompt'], wanted?: () => boolean): boolean {
    this.end(id, null, false);
    if (this.stopping || !this.options.take()) return false;
    const mine: Out = { controller: new AbortController(), tell, timer: this.options.timers.set(() => this.end(id, null), MORE_CALL_MS), waits: null, prompt, wanted };
    this.out.set(id, mine);
    if (this.silent === null) this.begin(mine, lines); else mine.waits = { lines, on: this.silent, timer: this.options.timers.set(() => this.begin(mine), MORE_FIRST_CHAR_MS) };
    return true;
  }
  drop(ids: readonly string[]): void {
    for (const [id, { waits }] of [...this.out]) if (waits) {
      waits.lines = waits.lines.filter(line => line.hers !== true && (line.id === undefined || !ids.includes(line.id))); // hers may be the answer to one of them
      if (id.startsWith(ELSEWHERE) && !waits.lines.some(line => line.named)) this.end(id, null); // it goes on from nothing
    }
    for (const id of ids) { this.end(id, null); this.end(ELSEWHERE + id, null); }
  }
  /** Switched off, or quitting: whoever hears of it cannot ask again. */
  stop(): void { this.stopping = true; for (const id of [...this.out.keys()]) this.end(id, null); this.stopping = false; }

  private begin(mine: Out, lines = mine.waits?.lines ?? []): void {
    if (mine.waits) this.options.timers.clear(mine.waits.timer);
    mine.waits = null;
    const over = (found: 'only' | 'more' | null) => { const own = [...this.out].find(([, one]) => one === mine); if (own) this.end(own[0], found); };
    if (mine.wanted?.() === false) { over(null); return; } // the card came while it waited: the words are not sent
    try { void Promise.resolve(this.options.ask(mine.prompt(lines), mine.controller.signal)).then(raw => over(readMoreAnswer(raw)), () => over(null)); } catch { over(null); }
  }
  private end(id: string, found: 'only' | 'more' | null, told = true): void {
    const one = this.out.get(id);
    if (!one) return;
    this.out.delete(id);
    this.options.timers.clear(one.timer);
    if (one.waits) this.options.timers.clear(one.waits.timer);
    one.waits = null;
    one.controller.abort(); // nothing when it has answered
    if (told) try { one.tell(found); } catch { /* never into the reactions */ }
  }
}
