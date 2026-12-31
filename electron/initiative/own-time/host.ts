// 她自己的时间 (I-247 step 2, docs/claude/2026-11-27-i247-step2-ledger-quota.md): the host of her own time. It keeps the ledger
// (<profile>/her-own-time.json: the quota, pause, scope, and per character every piece with what it cost), looks every ten minutes
// whether she may make one (local gates only: nothing is spent to look), and when every gate is clear writes the row and the
// reservation down FIRST, then asks the keepsake to write one letter (electron/initiative/her-folder/keepsake.ts writeOwn).
//
// What it holds to (tests/i247-own-time.test.ts; mutations i247b-* in scripts/dev/mutations/initiative.json):
//  - the quota is off by default; opening it or a bigger tier from the page asks the user in a dialog (confirmRaise); the channel's
//    set_setting asks with the user's words and its own dialog, then calls with 'confirmed'; smaller or off never asks;
//  - nothing is asked of the model unless a whole per-piece cap is left this week, and the row is on disk (her state and the one
//    thing to tell her come from that same row: what cannot be written down is not done);
//  - only what this host's own call cost goes in: it reads the cost from the call's own answer (settle), never from the turn-usage
//    outlet, so her chat, a call and every other background call can never land in this ledger;
//  - a piece whose ticket went stale (character changed, paused, quota turned down or off, letters turned off, cancelled) writes
//    nothing into her folder; what it cost is still listed;
//  - a piece found "doing" at start is listed "unfinished" and counts its reservation.
import { randomUUID } from 'node:crypto';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { ofVersion, readKept } from '../../foundation/unreadable-file';
import type { MoodTendency } from '../../../shared/foundation/mood';
import { OWN_TIME_KNOBS, type OwnTimeKnobs } from '../../../shared/behaviors/own-time/knobs';
import {
  emptyOwnTimeCharacter, emptyOwnTimeLedger, lettersOf, noteWeek, ownTimeBudget, ownTimeView, quotaRaises, readOwnTimeControlRequest, readOwnTimeLedger, tierOf,
  type OwnTimeCharacter, type OwnTimeControlRequest, type OwnTimeLedger, type OwnTimeQuota, type OwnTimeRow, type OwnTimeSkip, type OwnTimeView,
} from '../../../shared/initiative/own-time';
import { ownTimeChatLine } from '../../../shared/initiative/own-time-words';
import type { KeepsakeLedgerPort, KeepsakePieceResult, OwnPieceGuard } from '../her-folder/keepsake';
import { gapWhen, type OwnTimeWhen } from './when';

export interface OwnTimeHostOptions {
  /** <profile>/her-own-time.json; null before the app is ready. */
  file(): string | null;
  characterId(): string | null;
  /** The active card's language (her facts are written in it). */
  language(): 'zh-CN' | 'en';
  /** A folder she can write in now: her own, else the shared one while it is on. */
  folderReady(): boolean;
  /** The live gates the ledger does not know (asleep, a chat going, the user busy, a limit just hit, another call running): the first that holds, or null. */
  why(): OwnTimeSkip | null;
  /** The keepsake's writeOwn: one letter, written into her folder by the folder's own checks. */
  make(characterId: string, guard: OwnPieceGuard): Promise<KeepsakePieceResult>;
  /** The subscription's seven-day window (share used, reset time), or null when not known. */
  subscription(): { used: number; resetsAt: number } | null;
  personality(): Partial<Record<MoodTendency, number>>;
  /** 「她主动找你说话」: 1 = 适中, > 1 = 少一点 (her own pieces get farther apart). */
  talkScale(): number;
  /** A raise from the page (opening the quota, a bigger tier) asks the user here (the app's own dialog). True only for a clear yes. */
  confirmRaise(from: OwnTimeQuota, to: OwnTimeQuota): Promise<boolean>;
  /** Takes one of her files back into her recycle bin (the folder's own trash). False when it is no longer there. */
  withdraw(name: string): Promise<boolean>;
  /** Something the page or the tray shows changed. */
  changed?(): void;
  now?(): number;
  random?(): number;
  writeAtomic?: AtomicFileWriter;
  knobs?: OwnTimeKnobs;
  when?: OwnTimeWhen;
}

/** How a quota change arrived: a click on the page (a raise asks in a dialog here), or already consented to (the channel's words and dialog). */
export type OwnTimeQuotaVia = 'settings' | 'confirmed';

export class OwnTimeHost implements KeepsakeLedgerPort {
  private ledger: OwnTimeLedger = emptyOwnTimeLedger();
  private timer: ReturnType<typeof setInterval> | null = null;
  private first: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<boolean> = Promise.resolve(true);
  private locked = true; // not read yet, or there and not opened: see her-folder/keepsake.ts
  private reading: Promise<void> | null = null;
  private running: Promise<void> = Promise.resolve();
  private piece: { id: string; characterId: string; generation: number; control: AbortController } | null = null;
  /** Grows whenever permission is taken away (quota down or off, paused, letters off): a ticket from before writes nothing. */
  private generation = 0;
  private readonly knobs: OwnTimeKnobs;
  private readonly when: OwnTimeWhen;
  private readonly writeAtomic: AtomicFileWriter;
  constructor(private readonly options: OwnTimeHostOptions) {
    this.knobs = options.knobs ?? OWN_TIME_KNOBS; this.when = options.when ?? gapWhen; this.writeAtomic = options.writeAtomic ?? atomicWriteFile;
  }

  private now(): number { const value = (this.options.now ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); }
  private random(): number { try { const value = (this.options.random ?? Math.random)(); return Number.isFinite(value) ? value : 0; } catch { return 0; } }
  private self(): string | null { try { return this.options.characterId() || null; } catch { return null; } }
  private char(id: string): OwnTimeCharacter { return this.ledger.characters[id] ??= emptyOwnTimeCharacter(); }
  private resetsAt(): number | null { try { return this.options.subscription()?.resetsAt ?? null; } catch { return null; } }
  private notify(): void { try { this.options.changed?.(); } catch { /* the page may be gone */ } }

  load(): Promise<void> {
    if (!this.locked) return Promise.resolve();
    return this.reading ??= this.read().finally(() => { this.reading = null; });
  }

  private async read(): Promise<void> {
    const file = this.options.file();
    if (!file) return;
    const read = await readKept(file, raw => ofVersion(raw, 'v'));
    this.locked = read.held; // there and not opened: the quota reads as off and nothing is written until a later read succeeds
    const { ledger, repaired } = readOwnTimeLedger(read.value, this.knobs);
    this.ledger = ledger;
    if (repaired.length) await this.persist();
  }

  /** Reads again when the ledger's file could not be opened; throws while it still cannot (a change must not only look made). */
  private async reopen(): Promise<void> {
    await this.load();
    if (this.locked) throw new Error('她自己的时间的账本现在打不开，这次没有改动。');
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick().catch(() => {}); }, this.knobs.lookEveryMs);
    this.timer.unref?.();
    this.first = setTimeout(() => { void this.tick().catch(() => {}); }, 60_000);
    this.first.unref?.();
  }
  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.first) clearTimeout(this.first);
    this.timer = this.first = null;
    this.piece?.control.abort();
  }
  /** The computer's clock was set (electron/mood/mood-clock.ts): the wait for her next piece is as long as it was. The rows keep their dates. */
  clockMoved(by: number): void {
    let moved = false;
    for (const c of Object.values(this.ledger.characters)) if (c.nextAt !== null) { c.nextAt = Math.max(0, c.nextAt + by); moved = true; }
    if (moved) void this.persist();
  }
  /** Waits for the piece being made and the ledger writes (tests, quitting). */
  async idle(): Promise<void> { await this.running; await this.saving; }

  /** One atomic write of the whole ledger; false when it did not reach the disk. Writes queue one after another. */
  private persist(): Promise<boolean> {
    const file = this.options.file();
    if (!file || this.locked) return Promise.resolve(false);
    const text = JSON.stringify(this.ledger);
    this.saving = this.saving.then(() => this.writeAtomic(file, text).then(() => true, () => false));
    return this.saving;
  }

  // ------------------------------------------------------------------ the gates (local: nothing is spent to look)

  /** Why she would not start one now (the first gate that holds), or null when every gate is clear. */
  gate(): OwnTimeSkip | null {
    const ledger = this.ledger, characterId = this.self();
    if (ledger.quota === 'off') return 'quota-off';
    if (ledger.paused) return 'paused';
    if (!ledger.scope.letters) return 'scope-off';
    if (!characterId) return 'no-character';
    if (this.piece) return 'busy';
    if (!ownTimeBudget(ledger, this.now(), this.resetsAt(), this.knobs).canStart) return 'quota-short';
    let sub: { used: number } | null = null;
    try { sub = this.options.subscription(); } catch { sub = null; }
    if (sub && sub.used >= this.knobs.subscriptionStop) return 'subscription-high';
    let live: OwnTimeSkip | null = 'busy';
    try { live = this.options.why(); } catch { live = 'busy'; }
    if (live) return live;
    let ready = false;
    try { ready = this.options.folderReady(); } catch { ready = false; }
    if (!ready) return 'no-folder';
    const c = this.char(characterId), before = c.nextAt;
    const due = this.when.due(c, this.now(), this.whenInput());
    if (c.nextAt !== before) void this.persist();
    return due ? null : 'nothing-to-do';
  }
  private whenInput() {
    let personality: Partial<Record<MoodTendency, number>> = {}, talkScale = 1;
    try { personality = this.options.personality() ?? {}; } catch { personality = {}; }
    try { talkScale = this.options.talkScale(); } catch { talkScale = 1; }
    return { personality, talkScale, random: () => this.random() };
  }

  /** The ten-minute look: through the gates, then one piece. The last reason it did not start is kept (one field, not a row). */
  async tick(): Promise<void> {
    if (this.locked) await this.load();
    if (this.locked) return;
    if (noteWeek(this.ledger, this.now(), this.resetsAt(), this.knobs)) void this.persist();
    const reason = this.gate();
    if (reason) {
      if (this.ledger.lastSkip?.reason !== reason) { this.ledger.lastSkip = { at: this.now(), reason }; void this.persist(); this.notify(); }
      return;
    }
    await this.run(this.self()!);
  }

  // ------------------------------------------------------------------ one piece

  private async run(characterId: string): Promise<void> {
    const tier = tierOf(this.ledger.quota, this.knobs);
    if (!tier) return;
    const c = this.char(characterId), now = this.now(), id = randomUUID();
    const row: OwnTimeRow = { id, at: now, kind: 'letter', name: '', by: 'her', status: 'doing', letters: 0, reserved: tier.perPiece };
    c.rows.push(row); c.untold.push(id);
    if (c.rows.length > this.knobs.rowsKept) c.rows.splice(0, c.rows.length - this.knobs.rowsKept);
    this.when.started(c, now, this.whenInput());
    this.ledger.lastSkip = null;
    // Written down before anything is asked: the row, the reservation, and the one thing to tell her. Not on disk: not done.
    if (!await this.persist()) {
      c.rows = c.rows.filter(item => item.id !== id); c.untold = c.untold.filter(item => item !== id);
      return;
    }
    const control = new AbortController(), piece = { id, characterId, generation: this.generation, control };
    this.piece = piece;
    this.notify();
    const guard: OwnPieceGuard = { current: () => this.meant(piece), signal: control.signal, maxChars: tier.perPiece * this.knobs.charsPerLetter };
    const work = (async () => {
      let result: KeepsakePieceResult;
      try { result = await this.options.make(characterId, guard); } catch { result = { ok: false, why: 'failed', usage: null }; }
      if (this.piece === piece) this.piece = null;
      await this.settle(id, result);
    })();
    this.running = work.catch(() => {});
    await this.running;
  }

  /** Still meant: the same character, nothing taken away since the start, not cancelled. */
  private meant(piece: { characterId: string; generation: number; control: AbortController }): boolean {
    return piece.generation === this.generation && !piece.control.signal.aborted && this.self() === piece.characterId
      && this.ledger.quota !== 'off' && !this.ledger.paused && this.ledger.scope.letters;
  }

  /** KeepsakeLedgerPort: a special day's keepsake is listed before its call (never counted). Null when it could not be written down. */
  async beginSpecial(characterId: string): Promise<string | null> {
    const c = this.char(characterId), id = randomUUID();
    c.rows.push({ id, at: this.now(), kind: 'letter', name: '', by: 'her', special: true, status: 'doing', letters: 0 }); c.untold.push(id);
    if (!await this.persist()) { c.rows = c.rows.filter(row => row.id !== id); c.untold = c.untold.filter(item => item !== id); return null; }
    return id;
  }

  /** KeepsakeLedgerPort: how a piece ended, with what its own call cost (never anything from another call). */
  async settle(rowId: string, result: KeepsakePieceResult): Promise<void> {
    const row = this.findRow(rowId);
    if (!row || row.status !== 'doing') return;
    const letters = lettersOf(result.usage, this.knobs);
    row.endAt = this.now();
    row.status = result.ok ? 'done' : 'unfinished';
    if (result.ok) { row.name = result.name; row.disposition = result.disposition; } else row.why = result.why;
    if (result.usage) row.usage = { ...result.usage };
    // Not asked at all (stopped before the call): nothing was spent. Asked but not known: the whole reservation, marked as a guess.
    if (!result.ok && result.asked === false) row.letters = 0;
    else if (letters === null) { row.letters = row.reserved ?? 0; if (!row.special) row.estimated = true; } else row.letters = letters;
    delete row.reserved;
    await this.persist();
    this.notify();
  }
  private findRow(rowId: string): OwnTimeRow | null {
    for (const c of Object.values(this.ledger.characters)) { const row = c.rows.find(item => item.id === rowId); if (row) return row; }
    return null;
  }

  /** 你要的 (I-050 step 1): a file the user asked her for in the chat, listed beside hers; never counted, no usage (that is the chat's). */
  recordRequested(characterId: string | null, name: string): void {
    if (!characterId || !name) return;
    const c = this.char(characterId);
    c.rows.push({ id: randomUUID(), at: this.now(), kind: 'letter', name: name.slice(0, 200), by: 'you', status: 'done', letters: 0 });
    if (c.rows.length > this.knobs.rowsKept) c.rows.splice(0, c.rows.length - this.knobs.rowsKept);
    void this.persist(); this.notify();
  }

  // ------------------------------------------------------------------ what she knows (her state and the one thing to tell her)

  /**
   * Her line for one chat turn ('' when there is nothing to tell: the turn is exactly as before) and `done`, called after the turn
   * completed: the rows she had not heard of are told, once. A cancelled turn does not call it, so they come again next time.
   */
  chatTurn(characterId: string | null): { line: string; done(): void } {
    if (!characterId) return { line: '', done: () => {} };
    let lang: 'zh-CN' | 'en' = 'zh-CN';
    try { lang = this.options.language() === 'en' ? 'en' : 'zh-CN'; } catch { lang = 'zh-CN'; }
    const now = this.now(), budget = ownTimeBudget(this.ledger, now, this.resetsAt(), this.knobs);
    const line = ownTimeChatLine(this.ledger, characterId, budget, now, lang, this.knobs);
    const told = [...(this.ledger.characters[characterId]?.untold ?? [])];
    return { line, done: () => {
      const c = this.ledger.characters[characterId];
      if (!line || !c || !told.length) return;
      c.untold = c.untold.filter(id => !told.includes(id));
      void this.persist();
    } };
  }

  // ------------------------------------------------------------------ the user's side

  view(characterId: string | null = this.self()): OwnTimeView {
    let sub: { used: number; resetsAt: number } | null = null;
    try { sub = this.options.subscription(); } catch { sub = null; }
    return ownTimeView(this.ledger, characterId, this.now(), sub, this.knobs);
  }

  /**
   * The quota. A raise from the page asks the user first (confirmRaise); 'confirmed' is only for the channel, which asked with the
   * user's words and its own dialog. Smaller or off never asks, and stops a piece in progress. True when it changed.
   */
  async setQuota(level: OwnTimeQuota, via: OwnTimeQuotaVia): Promise<boolean> {
    if (this.locked) await this.reopen();
    const from = this.ledger.quota;
    if (level === from) return false;
    if (quotaRaises(from, level) && via !== 'confirmed') {
      let yes = false;
      try { yes = (await this.options.confirmRaise(from, level)) === true; } catch { yes = false; }
      if (!yes || this.ledger.quota !== from) return false;
    }
    this.ledger.quota = level;
    if (!quotaRaises(from, level)) this.takeAway();
    noteWeek(this.ledger, this.now(), this.resetsAt(), this.knobs);
    await this.persist(); this.notify();
    return true;
  }
  /** 暂停: no new piece, and the one in progress stops (it writes nothing). */
  async setPaused(on: boolean): Promise<void> {
    if (this.locked) await this.reopen();
    if (this.ledger.paused === on) return;
    this.ledger.paused = on;
    if (on) this.takeAway();
    await this.persist(); this.notify();
  }
  async setScope(letters: boolean): Promise<void> {
    if (this.locked) await this.reopen();
    if (this.ledger.scope.letters === letters) return;
    this.ledger.scope = { letters };
    if (!letters) this.takeAway();
    await this.persist(); this.notify();
  }
  private takeAway(): void { this.generation++; this.piece?.control.abort(); }

  /** 撤回: one of her files goes into her recycle bin (from there the folder page brings it back). */
  async withdrawRow(rowId: string): Promise<void> {
    const characterId = this.self(), row = characterId ? this.ledger.characters[characterId]?.rows.find(item => item.id === rowId) : undefined;
    if (!row || !row.name || row.withdrawn || row.status === 'doing') throw new Error('这一件没有可以收回的文件。');
    if (!await this.options.withdraw(row.name)) throw new Error('这一件已经不在她的文件夹里了。');
    row.withdrawn = true;
    await this.persist(); this.notify();
  }

  /** The page's request (it rides the folder page's restore call). True when it was one of these. */
  async control(value: unknown): Promise<boolean> {
    const request: OwnTimeControlRequest | null = readOwnTimeControlRequest(value);
    if (!request) return false;
    if (request.ownTime === 'quota') await this.setQuota(request.level, 'settings');
    else if (request.ownTime === 'pause') await this.setPaused(request.on);
    else if (request.ownTime === 'scope') await this.setScope(request.letters);
    else await this.withdrawRow(request.row);
    return true;
  }

  quota(): OwnTimeQuota { return this.ledger.quota; }
  paused(): boolean { return this.ledger.paused; }

  // ------------------------------------------------------------------ I-144 回收站 (rides the keepsakes' row of the data map)

  recycleCopy(characterId: string): OwnTimeCharacter | null {
    if (this.locked) { void this.load(); throw new Error('她自己的时间的账本现在打不开，这次没有改动。'); } // not "nothing": see keepsake.ts
    const c = this.ledger.characters[characterId];
    return c ? structuredClone(c) : null;
  }
  async forgetCharacter(characterId: string): Promise<boolean> {
    if (this.locked) await this.reopen();
    delete this.ledger.characters[characterId];
    return this.persist();
  }
  async recycleRestore(characterId: string, captured: unknown): Promise<boolean> {
    if (this.locked) await this.reopen();
    if (captured && typeof captured === 'object') {
      const { ledger } = readOwnTimeLedger({ characters: { [characterId]: captured } }, this.knobs);
      if (ledger.characters[characterId]) this.ledger.characters[characterId] = ledger.characters[characterId];
    }
    return this.persist();
  }
}
