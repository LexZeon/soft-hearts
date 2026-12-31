/**
 * I-279: the one place that keeps "who has her body now" (table.ts says what may start over it). One per body: the app keeps one for her
 * (electron/wiring/body-hold-wiring.ts); a host made on its own (a test, another character on the stage) makes its own.
 *
 *  - Actions that begin and end (a walk, the peek, a kiss / hug, a hand reach) `begin` with their id and a way to give way, and `end` when the
 *    page says they are really over (the walk stood still, the hand came back): never a guessed time; a cap only guards a page that went quiet.
 *  - States that live elsewhere (asleep, a pull, a touch, a game, an offer) are read through `probe`s where they live.
 *  - A start asks `claim(start, source)`: the table's answer over every row holding her; on 'yield' the rows that give way are asked once (their
 *    `yield`); anything but 'start' may write one journal row (closed words) when the caller asks for it (event-like starts; polled ones do not).
 * Memory only. No clock, no timers: whoever begins a hold ends it.
 */
import { BODY_HOLDS, bodyStart, type BodyAnswer, type BodyHoldKind, type BodyHoldRow, type BodySource, type BodyStart, type BodyVerdict, type BodyWhy } from './table';

/** One action holding her. `yield`: how it gives way (smoothly, through its own way back); absent: it cannot be asked to. */
export interface BodyHoldBegin {
  id: string;
  kind: Extract<BodyHoldKind, 'walk' | 'peek' | 'close' | 'hands'>;
  source: BodySource;
  yield?: () => void;
}
interface Holder extends BodyHoldBegin { taken: boolean; releasing: boolean }
/** What a probe may read: a state, or (for a host on its own) an action it can only see from outside. */
export type BodyProbeKind = Exclude<BodyHoldKind, 'walk' | 'hands'>;

/** The journal's row for a start that did not simply start (shared/behaviors/body-hold/journal.ts). */
export interface BodyStartRow { type: 'body-start'; start: BodyStart; source: BodySource; verdict: Exclude<BodyVerdict, 'start'>; why: BodyWhy }

/** What a host needs of the ledger (the class below; tests may hand in another). */
export interface BodyLink {
  claim(start: BodyStart, source: BodySource, note?: boolean): BodyAnswer;
  ask(start: BodyStart, source: BodySource): BodyAnswer;
  begin(hold: BodyHoldBegin): void;
  took(id: string): void;
  releasing(id: string): void;
  end(id: string): void;
  holds(...kinds: BodyHoldKind[]): boolean;
  onChange(listener: () => void): () => void;
}

/** The row an action holds (a walk her reply asked for; her own reach nobody took yet). */
export function rowOf(hold: { kind: BodyHoldKind; source: BodySource; taken?: boolean }): BodyHoldRow {
  if (hold.kind === 'walk') return hold.source === 'reply' ? 'walk-reply' : 'walk-own';
  if (hold.kind === 'hands') return hold.source === 'own' && !hold.taken ? 'hands-own' : 'hands';
  return hold.kind;
}

const safe = <T>(read: () => T, fallback: T): T => { try { return read(); } catch { return fallback; } };

export class BodyHoldLedger implements BodyLink {
  private readonly holders = new Map<string, Holder>();
  private readonly probes: { kind: BodyProbeKind; read: () => boolean; yield?: () => void }[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly options: { journal?(row: BodyStartRow): void } = {}) {}

  /**
   * A state read where it lives (any of several probes of a kind holding is enough). `yield`: how it gives way through its own path (a table
   * cell may say a probed state yields, e.g. an offer to a game you start); absent: it cannot be asked to. Returns the way to take it out.
   */
  probe(kind: BodyProbeKind, read: () => boolean, giveWay?: () => void): () => void {
    const entry = { kind, read, ...(giveWay ? { yield: giveWay } : {}) };
    this.probes.push(entry);
    return () => { const at = this.probes.indexOf(entry); if (at >= 0) this.probes.splice(at, 1); };
  }

  /** An action begins holding her (the same id again replaces it). */
  begin(hold: BodyHoldBegin): void {
    this.holders.set(hold.id, { ...hold, taken: false, releasing: false });
    this.changed();
  }
  /** A hand reach was taken (you hold her hand, a pinky, a high five): it is more than hers now. */
  took(id: string): void { const h = this.holders.get(id); if (h && !h.taken) { h.taken = true; this.changed(); } }
  /** It is going back now (asked to give way, or over and still coming back): still holding, never asked again. */
  releasing(id: string): void { const h = this.holders.get(id); if (h) h.releasing = true; }
  /** It is really over (its page said so): her body is free of it. */
  end(id: string): void { if (this.holders.delete(id)) this.changed(); }
  /** Everything ends (she went in, the window went): nothing carries over. */
  clear(): void { if (this.holders.size) { this.holders.clear(); this.changed(); } }

  /** The rows holding her now (in table order). */
  rows(): BodyHoldRow[] {
    const on = new Set<BodyHoldRow>();
    for (const p of this.probes) if (safe(p.read, false)) on.add(p.kind);
    for (const h of this.holders.values()) on.add(rowOf(h));
    return BODY_HOLDS.filter(r => on.has(r));
  }
  /**
   * Any of these kinds holds her now, not counting one on its way back (asked to give way or over): what is still "on" for the readers
   * (you are playing with her, her arms are held). The table itself (rows) counts those too: what waits for them waits until they are back.
   */
  holds(...kinds: BodyHoldKind[]): boolean {
    for (const h of this.holders.values()) if (!h.releasing && kinds.includes(h.kind)) return true;
    return this.probes.some(p => kinds.includes(p.kind) && safe(p.read, false));
  }

  /** The table's answer now, nothing done. */
  ask(start: BodyStart, source: BodySource): BodyAnswer { return bodyStart(this.rows(), start, source); }

  /**
   * The answer, acted on: on 'yield' each holder of a yielding row that can give way and is not already doing so is asked once, and so is each
   * probe of a yielding state that was given a way back (a state living elsewhere, e.g. an offer going back before a game takes over). `note`:
   * a start that did not simply start writes one journal row (event-like starts: a cue, your resting mouse, a word of her reply, a game).
   */
  claim(start: BodyStart, source: BodySource, note = false): BodyAnswer {
    const answer = this.ask(start, source);
    if (answer.verdict === 'yield') {
      for (const h of [...this.holders.values()]) {
        if (h.releasing || !h.yield || !answer.yielding.includes(rowOf(h))) continue;
        h.releasing = true;
        safe(() => { h.yield!(); return true; }, false);
      }
      for (const p of [...this.probes]) {
        if (!p.yield || !answer.yielding.includes(p.kind) || !safe(p.read, false)) continue;
        safe(() => { p.yield!(); return true; }, false);
      }
    }
    if (note && answer.verdict !== 'start' && answer.why) {
      const row: BodyStartRow = { type: 'body-start', start, source, verdict: answer.verdict, why: answer.why };
      safe(() => { this.options.journal?.(row); return true; }, false);
    }
    return answer;
  }

  /** Something began or ended (a waiting start may try again). Returns the way to stop listening. */
  onChange(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }

  /** Diagnostics: who holds her (ids, kinds, rows), and the states that do. */
  view(): { rows: BodyHoldRow[]; holders: { id: string; kind: BodyHoldKind; source: BodySource; row: BodyHoldRow; releasing: boolean }[] } {
    return { rows: this.rows(), holders: [...this.holders.values()].map(h => ({ id: h.id, kind: h.kind, source: h.source, row: rowOf(h), releasing: h.releasing })) };
  }

  private changed(): void { for (const listener of [...this.listeners]) safe(() => { listener(); return true; }, false); }
}
