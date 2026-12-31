/**
 * I-087 牵手、拉钩、击掌：按角色记的小账（shared/behaviors/hands/choose.ts HandsLedger）——今天伸了几次手、上一次什么时候、第一次牵手
 * 有没有过、拉过钩的计划编号。存在 `<配置>/hands/<角色>.json`，原子写入；不混进她的记忆、日记或画像文件；没有任何对话内容。
 * 读不出来的文件这一次会话只在内存里用、不覆盖。
 */
import { makeFolder } from '../../foundation/at-once';
import type { ForgetAround } from '../../foundation/keyed-part';
import { readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { NO_SIGNS, type OurSigns } from '../../../shared/behaviors/hands/half';
import { emptyHandsLedger, forgetPromises, readHandsLedger, type HandsLedger } from '../../../shared/behaviors/hands/choose';

const CHARACTER = /^[A-Za-z0-9_-]{1,100}$/u;

/** A stored file without the promises, or null: none in it, or not one this version knows (electron/memory/recording-clears.ts finishes 「把已经记下的也删掉」). */
export function withoutHandsPromises(raw: Record<string, unknown>): Record<string, unknown> | null {
  const ledger = raw?.v === 1 ? readHandsLedger(raw.ledger) : null, kept = ledger && forgetPromises(ledger);
  return kept && kept !== ledger ? { ...raw, ledger: kept } : null;
}

export class HandsStore {
  private readonly rows = new Map<string, HandsLedger>();
  private readonly blocked = new Set<string>();
  /** 半个暗号: what the two of you do while 「允许记录」 is off: this run only, never written. Forgotten with the ledger. */
  private readonly aside = new Map<string, OurSigns>();
  private readonly loading = new Map<string, Promise<void>>();
  /** What was recorded is being deleted: a ledger read from the disk meanwhile comes without it. */
  private wiping = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly options: { directory(): string | null; write?: AtomicFileWriter }) {}

  private file(characterId: string): string | null {
    const root = this.options.directory();
    return root && CHARACTER.test(characterId) ? path.join(root, 'hands', `${characterId}.json`) : null;
  }

  load(characterId: string): Promise<void> {
    if (!CHARACTER.test(characterId) || this.rows.has(characterId)) return Promise.resolve();
    const running = this.loading.get(characterId);
    if (running) return running;
    const job = (async () => {
      const file = this.file(characterId);
      let ledger = emptyHandsLedger();
      if (file) {
        try {
          const raw = JSON.parse(await readFile(file, 'utf8')) as { v?: unknown; ledger?: unknown };
          const read = raw && raw.v === 1 ? readHandsLedger(raw.ledger) : null;
          if (!read) throw new Error('bad hands file');
          ledger = read;
        } catch (error) { if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') this.blocked.add(characterId); }
      }
      const kept = this.wiping ? forgetPromises(ledger) : ledger;
      this.rows.set(characterId, kept);
      if (kept !== ledger) await this.set(characterId, kept);
    })().finally(() => this.loading.delete(characterId));
    this.loading.set(characterId, job);
    return job;
  }

  loaded(characterId: string): boolean { return this.rows.has(characterId); }
  ledger(characterId: string): HandsLedger | null { return this.rows.get(characterId) ?? null; }

  /**
   * `keep`: 「允许记录」 is on now. What was done while it was off is dropped first, so it never reaches the disk later (real app, 2026-12-23).
   * Off: only what this run did is read, nothing from the file (what is there stays there: docs/claude/2026-12-25-off-is-not-delete.md).
   */
  ours(characterId: string, keep?: boolean): OurSigns {
    if (keep) this.aside.delete(characterId);
    return this.aside.get(characterId) ?? (keep === false ? undefined : this.rows.get(characterId)?.ours) ?? NO_SIGNS;
  }
  /** `keep`: 「允许记录」 is on, so it goes to disk with the ledger; off: kept for this run only, and what the file has stays as it is. */
  setOurs(characterId: string, ours: OurSigns, keep: boolean): Promise<boolean> {
    const ledger = this.rows.get(characterId);
    if (!ledger) return Promise.resolve(false);
    if (keep) { this.aside.delete(characterId); return this.set(characterId, { ...ledger, ours }); }
    this.aside.set(characterId, ours);
    return Promise.resolve(true);
  }

  /** The computer's clock was set: the half she holds out and how long since her last reaches are as they were, in this run's memory and in the file. */
  clockMoved(by: number): void {
    const moved = (ours: OurSigns): OurSigns => ({ ...ours, open: ours.open && { ...ours.open, at: Math.max(0, ours.open.at + by) } });
    for (const [id, ours] of this.aside) this.aside.set(id, moved(ours));
    const since = (at: number) => at && Math.max(0, at + by); // 0: never
    for (const [id, ledger] of this.rows) {
      const { lastOfferAt, lastOwnAt, lastHighFiveAt, lastNotTakenAt, ours } = ledger;
      if (!ours?.open && !lastOfferAt && !lastOwnAt && !lastHighFiveAt && !lastNotTakenAt) continue;
      void this.set(id, { ...ledger, lastOfferAt: since(lastOfferAt), lastOwnAt: since(lastOwnAt), lastHighFiveAt: since(lastHighFiveAt), lastNotTakenAt: since(lastNotTakenAt),
        ...(ours?.open ? { ours: moved(ours) } : {}) });
    }
  }

  /** The new ledger, in memory at once and on disk in order (an unreadable file is never overwritten this session). */
  set(characterId: string, ledger: HandsLedger): Promise<boolean> {
    if (!CHARACTER.test(characterId)) return Promise.resolve(false);
    this.rows.set(characterId, ledger);
    const run = this.queue.then(async () => {
      const file = this.file(characterId);
      if (!file || this.blocked.has(characterId)) return false;
      try {
        await makeFolder(path.dirname(file));
        await (this.options.write ?? atomicWriteFile)(file, JSON.stringify({ v: 1, ledger: this.rows.get(characterId) ?? ledger }) + '\n');
        return true;
      } catch { return false; }
    });
    this.queue = run.catch(() => false);
    return run;
  }

  /**
   * I-144 (删角色并勾选「同时删除她的记忆」, through the recycle bin): this character's ledger goes, file and memory. Also what the bin
   * calls before writing her file back, so no copy held here writes over it. After the queue, so a pending write cannot bring it back.
   */
  forget(characterId: string, around?: ForgetAround): Promise<void> {
    const drop = () => { this.rows.delete(characterId); this.aside.delete(characterId); this.blocked.delete(characterId); };
    const run = this.queue.then(async () => {
      await around?.before?.();
      drop();
      const file = this.file(characterId);
      if (file) await rm(file, { force: true });
      if (around?.after) { await around.after(); drop(); }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * The user chose to delete what was recorded: every character's promises and what the two of you do go. Those of this run at once, then those only on the
   * disk; one being read at this very moment too, so nothing of them is read again when the switch goes on. Resolves when all are written.
   */
  async eraseRecorded(): Promise<void> {
    this.wiping++;
    try {
      this.aside.clear();
      const known = [...this.rows].map(([id, ledger]) => { const kept = forgetPromises(ledger); return kept === ledger ? undefined : this.set(id, kept); });
      const root = this.options.directory();
      let names: string[] = [];
      if (root) { try { names = await readdir(path.join(root, 'hands')); } catch { /* no folder: nobody else */ } }
      for (const name of names) if (name.endsWith('.json')) await this.load(name.slice(0, -5));
      await Promise.all([...known, ...this.loading.values()]);
    } finally { this.wiping--; }
  }
  settled(): Promise<unknown> { return this.queue; }
}
