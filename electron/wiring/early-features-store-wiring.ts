/**
 * I-307 早开的新功能: which run opens them, and the small file in the profile (`early-features.json`: what the user switched off again,
 * which stored settings were already opened once with their day; in a throw-away profile also a test's request `open`). No Electron here.
 * A file that cannot be read or understood opens nothing and is never written over. Never carried between profiles (data map).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { DEVELOPMENT_PROFILE_FOLDER, isRealProfileFolder } from '../profile';
import { EDITION } from '../../shared/foundation/edition.mjs';
import { COUNTS_FROM_ON, EARLY_FEATURES, HELD_EARLY, ON_IN_RELEASE, earlyFeature, ownTapOnly, type EarlyFeaturesView, type EarlyNeed } from '../../shared/foundation/early-features';

export const EARLY_FEATURES_FILE = 'early-features.json';
const MAX_FILE_BYTES = 64_000;

/**
 * 'release': the published edition (the Claude edition built from the public snapshot, any real profile) and a stable build from the
 * private repository: every row is shown; only ON_IN_RELEASE is on until the user says otherwise. 'open-edition': the edition the
 * owner of this repository lives with (the installed development channel on its real development profile): everything on the register
 * but HELD_EARLY. 'request': a throw-away profile: only what its own file asks for. 'never': everything else (stable or a source run on
 * a real profile in the private repository, another edition): the file is not even read.
 */
/** The public export writes this true (scripts/release/public-early-features.mjs looks for exactly this line). */
export const PUBLIC_SNAPSHOT: boolean = true;
export type EarlyAccess = 'release' | 'open-edition' | 'request' | 'never';
export function earlyAccess(input: { channel: string | null | undefined; profileDirectory: string; edition?: string; publicSnapshot?: boolean }): EarlyAccess {
  if (!isRealProfileFolder(input.profileDirectory)) return input.channel === 'stable' ? 'never' : 'request';
  if ((input.edition ?? EDITION.id) !== 'claude') return 'never';
  if ((input.publicSnapshot ?? PUBLIC_SNAPSHOT) || input.channel === 'stable') return 'release';
  const development = path.basename(path.resolve(input.profileDirectory)).toLowerCase() === DEVELOPMENT_PROFILE_FOLDER.toLowerCase();
  return input.channel === 'development' && development ? 'open-edition' : 'never';
}

/** A part's own switch for one register row. */
export interface EarlyBinding {
  /** Whether it is on now, when the part's own switch says so; without it the register's layer is the answer. */
  read?(): boolean | undefined;
  /** The user switched the row off or on again. */
  write?(on: boolean): void | Promise<void>;
  /** 'stored' rows: opened once, at the start. `keep` false: the user's own "off" can be told from what is stored, so it is left. */
  open?(): void | Promise<void>;
  keep?(): boolean;
}
/** What a row that is on still waits for before it does anything; null: nothing. */
export type EarlyWaits = ReadonlyMap<string, () => EarlyNeed | null>;
let waiting: Map<string, () => EarlyNeed | null> | undefined;
/** The part says what its row still waits for while it is on (the section must not read as if it already worked). */
export function earlyWaitsFor(id: string, need: () => EarlyNeed | null): void { (waiting ??= new Map()).set(id, need); }

interface Stored { version?: unknown; off?: unknown; on?: unknown; opened?: unknown; from?: unknown; open?: unknown; [key: string]: unknown }
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export class EarlyFeaturesLedger {
  /** The file is there but cannot be read or understood: nothing opens, nothing is written. */
  readonly broken: boolean = false;
  private raw: Stored = {};
  private off = new Set<string>();
  /** Rows held back in this kind of run that the user switched on. */
  private chosen = new Set<string>();
  private opened: Record<string, string> = {};
  /** Rows that count from when they were switched on again (COUNTS_FROM_ON): that time. */
  private since: Record<string, number> = {};
  private writes: Promise<void> = Promise.resolve();
  private readonly file: string;
  private readonly asked: readonly string[] = [];
  private saved: { off: Set<string>; chosen: Set<string>; since: Record<string, number> } | null = null;
  private readonly changes: Record<string, number> = {};

  constructor(directory: string, readonly access: EarlyAccess, private readonly writeFile: AtomicFileWriter = atomicWriteFile,
    read: (file: string) => string = file => readFileSync(file, 'utf8')) {
    this.file = path.join(directory, EARLY_FEATURES_FILE);
    if (access === 'never') return;
    let text: string | null = null;
    try { text = read(this.file); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.broken = true; }
    if (text !== null) {
      try {
        const value: unknown = text.length <= MAX_FILE_BYTES ? JSON.parse(text.replace(/^\uFEFF/, '')) : null;
        if (!plain(value) || (value.version !== undefined && value.version !== 1)
          || (value.off !== undefined && !Array.isArray(value.off)) || (value.on !== undefined && !Array.isArray(value.on)) || (value.opened !== undefined && !plain(value.opened))) throw new Error('not understood');
        this.raw = value;
        this.off = new Set((value.off as unknown[] | undefined ?? []).filter((id): id is string => typeof id === 'string'));
        this.chosen = new Set((value.on as unknown[] | undefined ?? []).filter((id): id is string => typeof id === 'string'));
        this.opened = Object.fromEntries(Object.entries(value.opened as object | undefined ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
      } catch { this.broken = true; }
    }
    if (this.broken) return;
    const all = EARLY_FEATURES.map(item => item.id), open = this.raw.open;
    // A test's `true` leaves out what uses more Claude usage: a test that wants such a row names it.
    this.since = Object.fromEntries(Object.entries(plain(this.raw.from) ? this.raw.from : {}).filter((entry): entry is [string, number] => COUNTS_FROM_ON.has(entry[0]) && Number.isSafeInteger(entry[1])));
    this.asked = access === 'open-edition' || access === 'release' ? all : open === true ? all.filter(id => !ownTapOnly(earlyFeature(id))) : Array.isArray(open) ? all.filter(id => open.includes(id)) : [];
  }

  /** What this run has to do with the register at all (on or switched off again). */
  ids(): readonly string[] { return this.asked; }
  /** Off in this kind of run until the user switches the row on. */
  private held(id: string): boolean {
    if (this.access === 'open-edition') return HELD_EARLY.has(id);
    return this.access === 'release' && !ON_IN_RELEASE.has(id);
  }
  active(id: string): boolean { return this.asked.includes(id) && !this.off.has(id) && !(this.held(id) && !this.chosen.has(id)); }
  activeIds(): string[] { return this.asked.filter(id => this.active(id)); }
  wasOpened(id: string): boolean { return Object.hasOwn(this.opened, id); }

  /** When a row that counts from then was switched on again; null: it never was off. */
  onSince(id: string): number | null { return this.since[id] ?? null; }

  setOff(id: string, off: boolean, now = Date.now()): Promise<void> {
    if (!earlyFeature(id) || !this.asked.includes(id)) return Promise.reject(new Error('Unknown switch.'));
    const change = (this.changes[id] = (this.changes[id] ?? 0) + 1);
    this.saved ??= this.snapshot(); // what the file said before the first click
    // Counts from the moment it starts to work: switched on again, or held until now (never on in this edition).
    if (COUNTS_FROM_ON.has(id)) { if (off) delete this.since[id]; else if (this.off.has(id) || (this.held(id) && !this.chosen.has(id))) this.since[id] = now; }
    if (off) { this.off.add(id); this.chosen.delete(id); } else { this.off.delete(id); if (this.held(id)) this.chosen.add(id); }
    return this.save(() => { if (this.changes[id] === change) this.restore(id); }); // a later click on the same row has its own say
  }
  private snapshot() { return { off: new Set(this.off), chosen: new Set(this.chosen), since: { ...this.since } }; }
  /** A write failed: this row goes back to what the file holds; a later write of anything else must not carry the failed click along. */
  private restore(id: string): void {
    const saved = this.saved!;
    for (const [now, then] of [[this.off, saved.off], [this.chosen, saved.chosen]] as const) { if (then.has(id)) now.add(id); else now.delete(id); }
    if (saved.since[id] === undefined) delete this.since[id]; else this.since[id] = saved.since[id];
  }
  markOpened(id: string, day: string): Promise<void> { this.opened[id] = day; return this.save(); }
  /** It could not be opened after all: tried again at the next start. */
  forgetOpened(id: string): Promise<void> { delete this.opened[id]; return this.save(); }

  private save(failed?: () => void): Promise<void> {
    if (this.broken || this.access === 'never') return Promise.resolve();
    const run = async () => {
      const written = this.snapshot();
      await this.writeFile(this.file, JSON.stringify({ ...this.raw, version: 1, off: [...written.off], ...(written.chosen.size || this.raw.on !== undefined ? { on: [...written.chosen] } : {}), opened: this.opened, from: Object.keys(written.since).length ? written.since : undefined }, null, 2));
      this.saved = written;
    };
    const result = this.writes.then(run, run).catch(error => { failed?.(); throw error; }); // put back before the next write reads it
    this.writes = result.then(() => undefined, () => undefined);
    return result;
  }
}

/**
 * Once per stored setting and profile: what is open and was never opened before goes on through its own write path. `keep` is asked for
 * all rows before the first write (one write may change what another row's answer is read from). It is written down BEFORE it is opened: a row
 * whose mark cannot be saved is not opened at all, or a later "off" of the user's would be opened again. A failed opening is tried again next start.
 * `active` and `keep` are asked again just before each opening: a later row may have been switched off meanwhile, in the section, over the agent
 * channel or by its own switch.
 */
export async function openStored(ledger: EarlyFeaturesLedger, bindings: ReadonlyMap<string, EarlyBinding>, today: string = new Date().toLocaleDateString('sv-SE'),
  log: (line: string) => void = line => console.warn(line)): Promise<void> {
  const unopened = [...bindings].filter(([id, binding]) => binding.open && ledger.active(id) && !ledger.wasOpened(id))
    .map(([id, binding]) => ({ id, binding, left: binding.keep?.() === false }));
  for (const { id, binding, left } of unopened) {
    try { await ledger.markOpened(id, today); if (!left && ledger.active(id) && binding.keep?.() !== false) await binding.open!(); }
    catch (error) { await ledger.forgetOpened(id).catch(() => undefined); log(`early feature ${id} was not opened: ${error instanceof Error ? error.message : 'unknown error'}`); }
  }
}

/** What the section and the agent channel see; null where this run opens nothing. */
export function viewOf(ledger: EarlyFeaturesLedger, bindings: ReadonlyMap<string, EarlyBinding>, waits: EarlyWaits = waiting ?? new Map()): EarlyFeaturesView | null {
  if (ledger.access === 'never') return null;
  if (ledger.broken) return ledger.access === 'open-edition' || ledger.access === 'release' ? { rows: [], broken: true } : null;
  const ids = ledger.ids();
  if (!ids.length) return null;
  return { broken: false, rows: EARLY_FEATURES.filter(item => ids.includes(item.id)).map(item => {
    let on = ledger.active(item.id);
    try { on = bindings.get(item.id)?.read?.() ?? on; } catch { /* the layer's answer */ }
    let waitsFor: EarlyNeed | null = null;
    try { waitsFor = on ? waits.get(item.id)?.() ?? null : null; } catch { /* not known: nothing is said */ }
    return { id: item.id, on, since: item.since, restart: item.apply === 'start', ...(waitsFor ? { waitsFor } : {}) };
  }) };
}
