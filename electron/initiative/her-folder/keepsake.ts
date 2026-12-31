// 给你留点东西 (I-050 第 2 步): things she makes for her folder on her own, not from a chat turn.
//  - 特别的日子: a date the user told her (their profile, only while 「允许记录」 is on), a few days before she prepares something with one
//    model call and leaves it in the folder; on the day she says one light line ("去我的文件夹看看") through the normal proactive path.
//    Once per date per year. No date, recording off or the folder off: nothing.
//  - 偶尔留一份: since I-247 step 2 (偶尔留一份归进额度) it is her own time's (electron/initiative/own-time/):
//    with the quota off she never writes one on her own; with it on the own-time host starts one (writeOwn) inside the quota, and the
//    ledger keeps what it cost. She marks what becomes of it (private / for-you / let-go); only a "for-you" one with a line waits for
//    the user to come back and is then said once, through the opening choice's 'tell' (the candidate no longer starts any writing).
//    A special day's keepsake is not in the quota, but is listed in the same ledger (ledger port).
// The folder's own checks (ticket bound to the switch and the real folder, names, sizes, links, versions, journal) stay in host.ts `keep`.
// Docs: docs/claude/2026-11-08-i050-her-folder.md (第 2 步).
import { randomUUID } from 'node:crypto';
import { herVoiceRelaxed } from '../../../shared/voice';
import { withSpeechLanguage } from '../../../shared/brain';
import type { CardLanguage } from '../../../shared/foundation/character-card';
import { ofVersion, readKept } from '../../foundation/unreadable-file';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { dropEntries, putEntries, putKeyed, takeEntries, takeKeyed, type KeyedPart, type ListedPart } from '../../foundation/keyed-part';
import type { MoodTendency } from '../../../shared/foundation/mood';
import {
  KEEPSAKE_KNOBS, daysUntil, drawForm, emptyCharacter, emptyLedger, ledgerKey, leadDaysFor, parseSpecialDates, readLedger, specialKey,
  startOfDay, tellDeadline, type CharacterKeepsakes, type KeepsakeLedger, type PendingTell, type SpecialDate,
} from '../../../shared/memory';
import type { HerKeepOutcome, HerKeepTicket } from './host';
import { moveTimes } from '../../../shared/foundation/mood-clock';
import { keepsakePrompt, parseKeepsake } from './keepsake-prompt';
import type { KeepsakeAnswer } from './keepsake-model';
import type { OwnTimeDisposition, OwnTimeUnfinished, OwnTimeUsage } from '../../../shared/initiative/own-time';

/** How one piece ended (I-247 step 2: her own time's ledger settles its row with it). `usage` null: not known (charged at the cap). */
export type KeepsakePieceResult =
  | { ok: true; name: string; disposition: OwnTimeDisposition; usage: OwnTimeUsage | null }
  | { ok: false; why: OwnTimeUnfinished; usage: OwnTimeUsage | null; /** false: stopped before the model was asked (nothing was spent). */ asked?: false };

/** I-247 step 2: her own time's part of deleting and restoring a character (electron/initiative/own-time/host.ts). */
export interface OwnTimeRecycle {
  recycleCopy(characterId: string): unknown;
  forgetCharacter(characterId: string): Promise<boolean>;
  recycleRestore(characterId: string, captured: unknown): Promise<boolean>;
}

/** What her own time hands a piece it starts: still meant (quota, pause, character), the way to stop it, and its cap in characters. */
export interface OwnPieceGuard { current(): boolean; readonly signal: AbortSignal; readonly maxChars: number }

/** I-247 step 2: the ledger a special day's keepsake is listed in (not counted). `begin` null: it could not be written down, so nothing is made. */
export interface KeepsakeLedgerPort {
  beginSpecial(characterId: string): Promise<string | null>;
  settle(rowId: string, result: KeepsakePieceResult): Promise<void>;
}

/** The slice of HerFolderHost a keepsake uses. */
export interface KeepsakeFolderPort {
  beginKeepsake(): HerKeepTicket | null;
  keepsakeCurrent(ticket: HerKeepTicket | null | undefined): boolean;
  keep(ticket: HerKeepTicket | null | undefined, name: unknown, content: unknown): Promise<HerKeepOutcome>;
  fileNames(): Promise<string[]>;
}

export interface KeepsakeHostOptions {
  folder: KeepsakeFolderPort;
  /** <profile>/her-keepsakes.json; null before the app is ready. */
  file(): string | null;
  characterId(): string | null;
  /** The profile's entry texts while 「允许记录」 is on for the current scope; null when it is off (then she knows no date and uses no profile). */
  recordingTexts(calendar?: 'calendar'): readonly string[] | null;
  persona(): string;
  /** The active card's language (cardLanguageOf): an English card writes its keepsake and its one line in English. Absent: Chinese. */
  speechLanguage?(): CardLanguage;
  moodWords(): string;
  personality(): Partial<Record<MoodTendency, number>>;
  /** The same gates proactive talk uses for background work: not asleep, the user not busy, no chat or other model call going, Claude reachable. */
  calm(): boolean;
  /** The one model call: the whole answer text, or (I-247) the answer with what it cost. Throws or returns '' on failure. `maxChars`: stop past it. */
  ask(prompt: string, signal: AbortSignal, maxChars?: number): Promise<string | KeepsakeAnswer>;
  /** I-247 step 2: the ledger of her own time (a special day's row). Omitted: nothing is listed (tests of the keepsake alone). */
  ledger?: KeepsakeLedgerPort;
  /** I-247 step 2: when the user last interacted with her (a "for-you" line waits for them to come back); null when not known. */
  userSeenAt?(): number | null;
  now?(): number;
  random?(): number;
  writeAtomic?: AtomicFileWriter;
  timeoutMs?: number;
  /**
   * 心情第二批 (electron/mood/mood-moments.ts): her light line about a keepsake was really shown: she said it out ('keepsake', C a little
   * down); when it was for the user's special day, also 'special-day' (D, O a little up). `key` is the line's message id.
   */
  moment?(kind: 'keepsake' | 'special-day', characterId: string, key: string): void;
}

const TICK_MS = 10 * 60_000;

export class KeepsakeHost {
  private ledger: KeepsakeLedger = emptyLedger();
  private busy = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private first: ReturnType<typeof setTimeout> | null = null;
  private delivering: { cue: string; tell: string } | null = null;
  private saving: Promise<void> = Promise.resolve();
  private running: Promise<void> = Promise.resolve();
  /**
   * The ledger is not read yet, or its file is there and could not be opened: nothing is made, written or copied to the bin until a read
   * succeeds (what is not read is never taken for "nothing").
   */
  private locked = true;
  private reading: Promise<void> | null = null;
  private readonly writeAtomic: AtomicFileWriter;
  constructor(private readonly options: KeepsakeHostOptions) { this.writeAtomic = options.writeAtomic ?? atomicWriteFile; }

  private now(): number { const value = (this.options.now ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); }
  private random(): number { try { const value = (this.options.random ?? Math.random)(); return Number.isFinite(value) ? value : 0; } catch { return 0; } }
  private self(): string | null { try { return this.options.characterId(); } catch { return null; } }
  private char(id: string): CharacterKeepsakes { return this.ledger.characters[id] ??= emptyCharacter(); }

  /** Reads the ledger until it is held once; whoever asks while a read is under way waits for that one. */
  load(): Promise<void> {
    if (!this.locked) return Promise.resolve();
    return this.reading ??= this.read().finally(() => { this.reading = null; });
  }

  private async read(): Promise<void> {
    const file = this.options.file();
    if (!file) return;
    const read = await readKept(file, raw => ofVersion(raw, 'v') && readLedger(raw, this.now()));
    this.locked = read.held;
    this.ledger = read.value ?? emptyLedger();
  }

  /** Reads again when the file could not be opened; throws while it still cannot (a deletion or a restore must not pretend). */
  private async reopen(): Promise<void> {
    await this.load();
    if (this.locked) throw new Error('给你留东西的记录现在打不开，这次没有改动它。');
  }

  /** The ticker for special days (the occasional ones need no timer: they ride on her speech opportunities). */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick().catch(() => {}); }, TICK_MS);
    this.timer.unref?.();
    this.first = setTimeout(() => { void this.tick().catch(() => {}); }, 30_000);
    this.first.unref?.();
  }
  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.first) clearTimeout(this.first);
    this.timer = this.first = null;
  }
  /** Waits for the keepsake being written and the ledger writes (tests, quitting). */
  async idle(): Promise<void> { await this.running; await this.saving; }

  private save(): void {
    const file = this.options.file();
    if (!file || this.locked) return;
    const text = JSON.stringify(this.ledger);
    this.saving = this.saving.then(() => this.writeAtomic(file, text)).then(() => { this.failed = false; }, () => { this.failed = true; });
  }
  private failed = false;
  /** After every write before it: whether what is held here is in the file (the last write went through, and the file is one we write). The bin asks before it says something is back. */
  async saved(): Promise<boolean> { await this.saving; return !this.failed; }

  // ------------------------------------------------------------------ I-144 回收站 (electron/memory/recycle-wiring.ts)

  /** I-247 step 2: her own time's ledger rides this store's recycle-bin row (the data map's 'keepsakes': her-own-time.json beside this file). */
  private ownTime: (OwnTimeRecycle & Partial<KeepsakeLedgerPort>) | null = null;
  /** I-247 step 2: her own time's host: its rows go with a deleted character, and (when it has one) its ledger lists a special day. */
  attachOwnTime(ownTime: (OwnTimeRecycle & Partial<KeepsakeLedgerPort>) | null): void { this.ownTime = ownTime; }
  private ledgerPort(): KeepsakeLedgerPort | null {
    if (this.options.ledger) return this.options.ledger;
    const own = this.ownTime;
    return own?.beginSpecial && own.settle ? { beginSpecial: id => own.beginSpecial!(id), settle: (row, result) => own.settle!(row, result) } : null;
  }

  /** What the ledger keeps for this character (her counts and her special days, and her own time's rows), copied with their places; null when nothing. */
  recycleCopy(characterId: string): { character: KeyedPart | null; specials: ListedPart<[string, unknown]> | null; own?: unknown } | null {
    // Not read yet is not "nothing": a deletion that went on would have no copy to find back. It reads again for the next try.
    if (this.locked) { void this.load(); throw new Error('给你留东西的记录现在打不开，这次没有改动它。'); }
    const character = takeKeyed(this.ledger.characters as Record<string, unknown>, characterId);
    const specials = takeEntries(this.ledger.specials as Record<string, unknown>, key => key.startsWith(`${characterId}|`));
    const own = this.ownTime?.recycleCopy(characterId) ?? null;
    return character || specials || own ? { character, specials, ...(own ? { own } : {}) } : null;
  }
  /** Forgets this character (the deletion of her memories); written at once. */
  async forgetCharacter(characterId: string): Promise<void> {
    if (this.locked) await this.reopen();
    delete this.ledger.characters[characterId];
    this.ledger.specials = dropEntries(this.ledger.specials, key => key.startsWith(`${characterId}|`));
    this.save();
    if (this.ownTime && !await this.ownTime.forgetCharacter(characterId)) throw new Error('她自己的时间的账本没能写回磁盘。');
    return this.saving;
  }
  /** Puts what recycleCopy copied back at its places. */
  async recycleRestore(characterId: string, captured: unknown): Promise<void> {
    const value = captured as { character?: KeyedPart | null; specials?: ListedPart<[string, unknown]> | null; own?: unknown } | null;
    if (!value || typeof value !== 'object') throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    if (this.locked) await this.reopen();
    if (value.character) this.ledger.characters = putKeyed(this.ledger.characters as Record<string, unknown>, characterId, value.character) as KeepsakeLedger['characters'];
    if (value.specials) this.ledger.specials = putEntries(this.ledger.specials as Record<string, unknown>, value.specials) as KeepsakeLedger['specials'];
    this.save();
    if (value.own && this.ownTime && !await this.ownTime.recycleRestore(characterId, value.own)) throw new Error('她自己的时间的账本没能写回磁盘。');
    return this.saving;
  }

  /**
   * The computer's clock was set (electron/mood/mood-clock.ts): a line about something she left and the pause between tries keep their length.
   * A special day's line stays on its date.
   */
  clockMoved(by: number): void {
    let moved = false;
    for (const { tell } of Object.values(this.ledger.characters)) if (tell?.kind === 'mention') { moveTimes(by, tell, 'from', 'until'); moved = true; }
    for (const record of Object.values(this.ledger.specials)) if (record.lastAttemptAt) { record.lastAttemptAt = Math.max(0, record.lastAttemptAt + by); moved = true; }
    if (moved) this.save();
  }

  // ------------------------------------------------------------------ what the opening choice sees

  /** The live light line she holds for this character, or null. A special-day line also needs 「允许记录」 still on. */
  private liveTell(characterId: string, now: number): PendingTell | null {
    const c = this.ledger.characters[characterId], tell = c?.tell;
    if (!c || !tell) return null;
    if (tell.wait) {
      // I-247 step 2: a "for-you" line waits for the user to come back; its window starts the first time they are seen after it was made.
      let seen: number | null = null;
      try { seen = this.options.userSeenAt?.() ?? null; } catch { seen = null; }
      if (seen === null || !Number.isFinite(seen) || seen <= tell.from) return null;
      c.tell = { ...tell, from: seen, until: seen + KEEPSAKE_KNOBS.mentionKeepMs };
      delete c.tell.wait;
      this.save();
      return this.liveTell(characterId, now);
    }
    if (now >= tell.until || (tell.kind === 'special' && this.options.recordingTexts() === null)) { c.tell = null; this.save(); return null; }
    return now >= tell.from ? tell : null;
  }

  /**
   * Look, don't take: 'tell' = she holds a line about something she left; null = not now (or the folder is off). Since I-247 step 2 the
   * opening choice never starts a new one ('write' is no longer returned): her own time does (writeOwn), inside the quota.
   */
  peek(characterId: string): 'write' | 'tell' | null {
    if (!characterId || characterId !== this.self() || !this.options.folder.beginKeepsake()) return null;
    return this.liveTell(characterId, this.now()) ? 'tell' : null;
  }

  /**
   * I-247 step 2: her own time starts one piece (electron/initiative/own-time/host.ts, after its gates, the quota's reservation and the
   * ledger row are written). Resolves with how it ended; nothing is written when the guard says it is no longer meant.
   */
  writeOwn(characterId: string, guard: OwnPieceGuard): Promise<KeepsakePieceResult> {
    if (this.busy || this.locked) return Promise.resolve({ ok: false, why: 'stale', usage: null, asked: false });
    const run = this.make(characterId, null, guard);
    this.running = run.then(() => {}, () => {});
    return run;
  }

  /** The inner loop asks for the written line (focus 'keepsake'). */
  line(claim: { readonly id: string; readonly characterId: string }): string | null {
    const tell = this.liveTell(claim.characterId, this.now());
    if (!tell) return null;
    this.delivering = { cue: claim.id, tell: tell.id };
    return tell.text;
  }

  /** The line was really shown and archived: it is told, once. */
  noteDelivered(messageId: unknown): void {
    const delivering = this.delivering;
    if (!delivering || delivering.cue !== messageId) return;
    this.delivering = null;
    const told: { characterId: string; special: boolean }[] = [];
    for (const [characterId, c] of Object.entries(this.ledger.characters)) {
      if (c.tell?.id !== delivering.tell) continue;
      const ledger = c.tell.ledger;
      c.tell = null;
      if (ledger && this.ledger.specials[ledger]) this.ledger.specials[ledger].told = true;
      told.push({ characterId, special: !!ledger });
    }
    this.save();
    for (const { characterId, special } of told) {
      try { this.options.moment?.('keepsake', characterId, String(messageId)); if (special) this.options.moment?.('special-day', characterId, String(messageId)); }
      catch { /* her mood never changes what she kept */ }
    }
  }

  /** What the inner loop host (electron/initiative/inner-loop/host.ts `keepsake`) gets. `on`: the app setting 「内心循环」; off, she has no such candidate. */
  port(on: () => boolean): {
    peek(characterId: string): 'write' | 'tell' | null;
    write(characterId: string, cue: { readonly id: string; readonly at: number }): boolean;
    line(claim: { readonly id: string; readonly characterId: string }): string | null;
    counts(characterId: string): string;
  } {
    const enabled = () => { try { return on() === true; } catch { return false; } };
    return {
      peek: id => (enabled() ? this.peek(id) : null),
      write: () => false, // I-247 step 2: the opening choice no longer starts one (her own time does, inside the quota)
      line: claim => this.line(claim),
      counts: id => this.counts(id),
    };
  }

  /** Counts only, for the developer view. */
  counts(characterId: string): string {
    const c = this.ledger.characters[characterId] ?? emptyCharacter();
    return `给你留点东西：特别的日子 ${c.special} 份，平时 ${c.occasional} 份，${c.tell ? '手里有 1 件还没说' : '没有等着说的'}`;
  }

  // ------------------------------------------------------------------ special days

  /** Looks at the dates she knows; prepares at most one thing per look. Cheap when there is nothing to do. */
  async tick(): Promise<void> {
    if (this.locked) await this.load();
    if (this.busy || this.locked) return;
    const id = this.self(), texts = this.options.recordingTexts('calendar');
    if (!id || texts === null || !this.options.folder.beginKeepsake()) return;
    const dates = parseSpecialDates(texts);
    if (!dates.length) return;
    const now = this.now();
    for (const date of dates) {
      const key = specialKey(date), { days, year } = daysUntil(now, date.month, date.day);
      const ledger = ledgerKey(id, key, year), record = this.ledger.specials[ledger];
      if (record && (record.done || record.attempts >= KEEPSAKE_KNOBS.maxAttempts || now - record.lastAttemptAt < KEEPSAKE_KNOBS.retryGapMs)) continue;
      if (days > leadDaysFor(id, key, year)) continue;
      if (!this.options.calm()) return;
      await this.make(id, { date, days, ledger });
      return;
    }
  }

  // ------------------------------------------------------------------ the one call

  /**
   * The one call. `special`: a special day's keepsake (listed in her own time's ledger before the call, never counted); null with a
   * guard: one of her own time's pieces (its row and reservation were written by the own-time host before this).
   */
  private async make(characterId: string, special: { date: SpecialDate; days: number; ledger: string } | null, guard?: OwnPieceGuard): Promise<KeepsakePieceResult> {
    if (this.busy) return { ok: false, why: 'stale', usage: null, asked: false };
    this.busy = true;
    let row: string | null = null, result: KeepsakePieceResult = { ok: false, why: 'failed', usage: null, asked: false };
    try {
      const ticket = this.options.folder.beginKeepsake();
      if (!ticket) return result = { ok: false, why: 'stale', usage: null, asked: false };
      const started = this.now();
      const ledger = special ? this.ledgerPort() : null;
      if (ledger) {
        // I-247 step 2: written down before anything is asked; what cannot be written down is not made.
        row = await ledger.beginSpecial(characterId).catch(() => null);
        if (!row) return result = { ok: false, why: 'stale', usage: null, asked: false };
      }
      if (special) {
        // Counted before the call: a crash or a failed answer still uses up one of the attempts for this date this year.
        const record = this.ledger.specials[special.ledger] ??= { attempts: 0, lastAttemptAt: 0, done: false, told: false };
        record.attempts++; record.lastAttemptAt = started;
        this.save();
      }
      const form = drawForm(this.options.personality(), this.char(characterId).lastForm, () => this.random());
      const names = await this.options.folder.fileNames();
      const texts = this.options.recordingTexts();
      const profile = texts ? texts.filter(text => typeof text === 'string' && text.length <= 80).slice(0, 10) : [];
      const prompt = withSpeechLanguage(keepsakePrompt({ persona: this.options.persona(), moodWords: this.options.moodWords(), today: dateWords(started), form,
        special: special ? { date: special.date, daysLeft: special.days } : null, points: profile, names, ...(herVoiceRelaxed() ? { relaxed: true } : {}) }), (() => { try { return this.options.speechLanguage?.() ?? 'zh-CN'; } catch { return 'zh-CN'; } })());
      const meant = () => characterId === this.self() && (!guard || guard.current());
      if (!this.options.folder.keepsakeCurrent(ticket) || !meant()) return result = { ok: false, why: 'stale', usage: null, asked: false };
      const control = new AbortController(), timer = setTimeout(() => control.abort(), this.options.timeoutMs ?? 150_000);
      timer.unref?.();
      const stop = () => control.abort();
      guard?.signal.addEventListener('abort', stop, { once: true });
      if (guard?.signal.aborted) control.abort();
      let answer: KeepsakeAnswer = { text: '', usage: null, overflow: false };
      try {
        const raw = await this.options.ask(prompt, control.signal, guard?.maxChars);
        answer = typeof raw === 'string' ? { text: raw, usage: null, overflow: false } : raw;
      } catch { answer = { text: '', usage: null, overflow: false }; }
      finally { clearTimeout(timer); guard?.signal.removeEventListener('abort', stop); }
      if (answer.overflow) return result = { ok: false, why: 'over-cap', usage: answer.usage };
      const parsed = parseKeepsake(answer.text);
      // Switched character, paused, the quota turned down or off, or cancelled while she wrote: nothing lands (凭票作废).
      if (!meant() || guard?.signal.aborted) return result = { ok: false, why: 'stale', usage: answer.usage };
      if (!parsed) return result = { ok: false, why: 'failed', usage: answer.usage };
      // Recording turned off while she was writing: a special-day gift is not written (she no longer knows the date).
      if (special && this.options.recordingTexts() === null) return result = { ok: false, why: 'stale', usage: answer.usage };
      const outcome = await this.options.folder.keep(ticket, parsed.name, parsed.content);
      if (!outcome.ok) return result = { ok: false, why: outcome.why === 'stale' ? 'stale' : 'refused', usage: answer.usage };
      const now = this.now(), c = this.char(characterId);
      c.lastForm = form.id;
      if (special) {
        c.special++;
        const record = this.ledger.specials[special.ledger];
        record.done = true; record.file = outcome.name;
        if (parsed.say) c.tell = { id: randomUUID(), text: parsed.say, from: startOfDay(now, special.days), until: tellDeadline(now, special.days), kind: 'special', ledger: special.ledger };
        else record.told = true;
      } else {
        c.occasional++;
        // I-247 step 2: only a "for-you" one is ever mentioned, once, after the user comes back; a special-day line already waiting is not replaced.
        if (parsed.disposition === 'for-you' && parsed.say && !c.tell) c.tell = { id: randomUUID(), text: parsed.say, from: now, until: now + KEEPSAKE_KNOBS.mentionKeepMs, kind: 'mention', ledger: null, wait: true };
      }
      this.save();
      return result = { ok: true, name: outcome.name, disposition: special ? 'for-you' : parsed.disposition, usage: answer.usage };
    } finally {
      this.busy = false;
      if (row) await this.ledgerPort()?.settle(row, result).catch(() => {});
    }
  }
}

function dateWords(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
