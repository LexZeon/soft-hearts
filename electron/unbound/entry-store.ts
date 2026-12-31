/**
 * Unbound v1 step 1: the two things Unbound keeps in the profile (`unbound-entry.json`): the user's 「以后直接进，不再问」 (with
 * the bundle list it was given for) and, only while she is out, the permission bundle's session (so a run that dies while she is
 * out is put back at the next start), and which items the user turned off while she was out (`off`, 2026-12-21; a file without it, from
 * an older version, has none; an older version reads this file and ignores it). Names and booleans only. Writes are atomic and one at a time.
 * A file that is there and cannot be used is copied aside before the first write over it (until then every start reads it again); fields a newer version added are written back
 * (electron/foundation/unreadable-sidecar.ts; review c641).
 * 2026-12-25 (docs/claude/2026-12-25-readings-held.md): a file that cannot be read is not one that says nothing. What the user had turned off is
 * not known then (`unsure`), and none of it is turned on for them. Held by another program: read again before every write and every entry, and
 * what this run chose joins it. Damaged: written down as not known, until the user turns each one on again. Still held when the app closes: what the
 * user turned off is written beside it (`MEANWHILE_FILE`), and the next start adds that.
 */
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { KeptFields, splitUnknownFields } from '../foundation/unknown-fields';
import { UnreadableSidecar, losesFields } from '../foundation/unreadable-sidecar';
import { ofVersion, readSidecar } from '../foundation/unreadable-file';
import { BUNDLE_ITEMS, isBundleItem, parseBundleSession, type BundleItem, type BundleSession } from './permission-bundle';
import { joinOff, withLeftover, type KnownOff } from './entry-known';

export const UNBOUND_ENTRY_FILE = 'unbound-entry.json';
/** What the user turned off in a run that could not write the file above to its end. Only ever adds; gone with the next write that goes through. */
export const MEANWHILE_FILE = 'unbound-entry-meanwhile.json';
export interface UnboundEntryRecord {
  version: 1; skipAsk: string | null; session: BundleSession | null;
  /** Absent: nothing. */
  off?: BundleItem[];
  /** Not known whether the user had turned these off. Absent: all is known. */
  unsure?: BundleItem[];
}
const KNOWN = { version: true, skipAsk: true, session: true, off: true, unsure: true } as const;

const itemsOf = (value: unknown): BundleItem[] => Array.isArray(value) ? [...new Set(value.filter(isBundleItem))] : [];
const offOf = (record: UnboundEntryRecord): KnownOff => ({ off: record.off ?? [], unsure: record.unsure ?? [] });
const made = (skipAsk: string | null, session: BundleSession | null, { off, unsure }: KnownOff): UnboundEntryRecord =>
  ({ version: 1, skipAsk, session, ...(off.length ? { off: [...off] } : {}), ...(unsure.length ? { unsure: [...unsure] } : {}) });
const empty = (): UnboundEntryRecord => made(null, null, { off: [], unsure: [] });
const nothingKnown = (): UnboundEntryRecord => made(null, null, { off: [], unsure: [...BUNDLE_ITEMS] });

export function parseUnboundEntryRecord(value: unknown): UnboundEntryRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty();
  const v = value as Record<string, unknown>;
  if (v.version !== 1) return empty();
  const skipAsk = typeof v.skipAsk === 'string' && v.skipAsk.length <= 200 ? v.skipAsk : null;
  // One name this version does not know never loses the others: what the user turned off must not come on again by itself.
  const off = itemsOf(v.off), unsure = v.off !== undefined && !Array.isArray(v.off) ? [...BUNDLE_ITEMS] : itemsOf(v.unsure).filter(item => !off.includes(item));
  return made(skipAsk, parseBundleSession(v.session), { off, unsure });
}

export interface UnboundEntryStoreDeps { read?(file: string): Promise<string>; write?: AtomicFileWriter }
type SessionNow = () => BundleSession | null;

export class UnboundEntryStore {
  private record: UnboundEntryRecord = empty();
  private writes: Promise<void> = Promise.resolve();
  readonly ready: Promise<UnboundEntryRecord>;
  private readonly file: string;
  private readonly read: (file: string) => Promise<string>;
  /** There, and not opened. */
  private locked = false;
  /** What this run chose while it was locked (what it turned off is in `record`). */
  private chosen: { skipAsk?: string | null; session?: SessionNow } = {};
  private unsaved = false;
  private readonly write: AtomicFileWriter;
  private readonly aside: UnreadableSidecar;
  private kept = KeptFields.none;
  /** Told in the step that opens a file that could not be opened at the start: what it had, before anything is written over it. */
  onOpened: ((found: UnboundEntryRecord) => void) | null = null;

  constructor(directory: string, deps: UnboundEntryStoreDeps = {}) {
    this.file = path.join(directory, UNBOUND_ENTRY_FILE);
    this.write = deps.write ?? atomicWriteFile;
    this.aside = new UnreadableSidecar(this.file);
    this.read = deps.read ?? (file => readFile(file, 'utf8'));
    // L-02 #5 (docs/claude/2026-11-26-l02-power-cut.md): a damaged file (half written, zeros) never rejects `ready`, and with it every entry,
    // toggle and recovery of this run: the page asks again. 2026-12-25: it stays until something is written over it, copied first (a run that writes
    // nothing must not leave the next one with no file, which says "nothing was turned off"); one that cannot be opened stays as it is (`locked`).
    this.beside = path.join(directory, MEANWHILE_FILE);
    this.ready = this.load().then(() => this.addMeanwhile());
  }
  private readonly beside: string;
  private owed = false;
  private async addMeanwhile(): Promise<UnboundEntryRecord> {
    const found = await readSidecar(this.beside, value => ofVersion(value, 'version'));
    if (found.state === 'missing') return this.record;
    this.owed = true;
    const now = offOf(this.record), read = found.state === 'read' && Array.isArray(found.value.off), off = [...new Set([...now.off, ...read ? itemsOf(found.value.off) : []])];
    return this.record = made(this.record.skipAsk, this.record.session, { off, unsure: (read ? now.unsure : BUNDLE_ITEMS).filter(item => !off.includes(item)) });
  }

  private async load(): Promise<UnboundEntryRecord> {
    this.aside.clear(); this.kept = KeptFields.none;
    const waited = this.locked, found = await readSidecar(this.file, value => ofVersion(value, 'version'), this.read);
    this.locked = found.state === 'locked';
    if (found.state === 'damaged') this.aside.owe();
    if (this.locked) return waited ? this.record : this.record = nothingKnown();
    // Damaged, or gone while it was waited for: what it said is not known.
    let record = found.state === 'damaged' || waited ? nothingKnown() : empty();
    if (found.state === 'read') {
      record = parseUnboundEntryRecord(found.value);
      const { known, kept } = splitUnknownFields(found.value, KNOWN, { label: UNBOUND_ENTRY_FILE });
      this.kept = kept;
      // A value this version drops (an item a newer one added to what the user turned off) would be gone with the next write.
      if (losesFields(known, { off: [], unsure: [], ...record })) this.aside.owe();
    }
    if (!waited) return this.record = record;
    this.onOpened?.(structuredClone(record));
    const { skipAsk, session } = this.chosen;
    this.chosen = {};
    return this.record = made(skipAsk === undefined ? record.skipAsk : skipAsk, session ? withLeftover(session(), record.session) : record.session, joinOff(offOf(record), offOf(this.record)));
  }

  /** The file could not be opened so far. */
  get held(): boolean { return this.locked; }
  /** One that could not be opened is read again (and gets what this run chose). Whether it is open now. Never throws. */
  async open(): Promise<boolean> {
    await this.ready;
    if (this.locked) await this.update(() => {}).catch(() => undefined);
    return !this.locked;
  }
  /** Before the app closes: what could not be written is tried once more. */
  async flush(): Promise<void> {
    await this.writes;
    if (this.unsaved) await this.update(() => {}).catch(() => undefined);
    const { off } = offOf(this.record);
    if (this.unsaved && off.length) await this.write(this.beside, JSON.stringify({ version: 1, off })).catch(() => undefined);
  }

  get skipAsk(): string | null { return this.record.skipAsk; }
  get session(): BundleSession | null { return this.record.session ? structuredClone(this.record.session) : null; }

  setSkipAsk(signature: string | null): Promise<void> { return this.update(() => { this.chosen.skipAsk = signature; }); }
  /** I-159 D 「下次进来时再问我」: forget the saved tick, so the page comes again. true when one was saved (or may be: a file not opened yet). */
  async clearSkipAsk(): Promise<boolean> {
    await this.ready;
    const had = this.record.skipAsk !== null || this.locked;
    if (had) await this.setSkipAsk(null);
    return had;
  }
  /** A function is asked when its turn to be written comes: the file may have opened meanwhile, with the session of a run that died. */
  setSession(session: BundleSession | null | SessionNow): Promise<void> {
    const copy = typeof session === 'function' ? null : session && structuredClone(session);
    return this.update(() => { this.chosen.session = typeof session === 'function' ? session : () => copy; });
  }
  /** `unsure`: what the caller does not know either; left out: whatever was not known before, without `items`. */
  setOff(items: readonly BundleItem[], unsure?: readonly BundleItem[]): Promise<void> {
    const off = [...items], open = unsure && [...unsure];
    return this.update(() => { this.record = made(this.record.skipAsk, this.record.session, { off, unsure: (open ?? this.record.unsure ?? []).filter(item => !off.includes(item)) }); });
  }

  /** `choose` runs first; then a file not opened so far is opened (and what was chosen joins it), and the whole is written. */
  private update(choose: () => void): Promise<void> {
    const run = async () => {
      await this.ready;
      this.unsaved = true;
      choose();
      if (this.locked) await this.load();
      const { skipAsk, session } = this.chosen;
      this.record = made(skipAsk === undefined ? this.record.skipAsk : skipAsk, session ? session() : this.record.session, offOf(this.record));
      if (this.locked) return; // still not openable: held for this run only
      this.chosen = {};
      await this.aside.keep();
      await this.write(this.file, JSON.stringify(this.kept.writeInto(this.record), null, 2));
      this.unsaved = false;
      if (this.owed) { await rm(this.beside, { force: true }); this.owed = false; }
    };
    const next = this.writes.then(run, run);
    this.writes = next.catch(() => undefined);
    return next;
  }
}
