// One rule for a small settings file of its own ("sidecar") that is there but cannot be used: damaged, half written, or written by a newer
// version (docs/claude/2026-12-24-audit-c637-638-settings.md, c638-15/16/17). The store runs on its defaults and says so here (`owe`); before
// the FIRST write over that file its bytes are copied beside it as `<name>.unreadable-<time>`; when even the copy cannot be made, the write
// is refused and the file stays as it is. Reading alone never moves or copies anything, so going back to the newer version finds its own file.
// A readable file with fields this version does not know keeps them in place instead (KeptFields, unknown-fields.ts; the table: fieldsOf).
// The other way, moving the file aside as soon as it is read and found unusable, is unreadable-file.ts (which to use: its header).
// Each such name is in the data map (electron/foundation/data-map-rows-*.ts). settings.json has its own, stricter care (unreadable-settings.ts).
import { constants } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import type { KnownFields } from './unknown-fields';

/** Why a change is refused while the file can neither be read nor copied (shown where the change failed). */
export const UNREADABLE_SIDECAR_SAVE_REFUSED = '这一项的设置文件现在读不出来，也没能留一份底，原文件没有动；这次的改动没有保存。';

export class UnreadableSidecar {
  private owed = false;
  constructor(private readonly file: string, private readonly deps: { copy?: typeof copyFile; now?: () => number; log?: (line: string) => void } = {}) {}

  /** A load starts: nothing is known to be wrong with the file. */
  clear(): void { this.owed = false; }
  /** The file is there and holds something this version cannot use or would lose. */
  owe(): void { this.owed = true; }

  /** Before a write over the file: the copy, once. Throws when the bytes cannot be kept. */
  async keep(): Promise<void> {
    if (!this.owed) return;
    const kept = `${this.file}.unreadable-${new Date((this.deps.now ?? Date.now)()).toISOString().replace(/[:.]/gu, '-')}`;
    try { await (this.deps.copy ?? copyFile)(this.file, kept, constants.COPYFILE_EXCL); }
    catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw new Error(UNREADABLE_SIDECAR_SAVE_REFUSED);
      this.owed = false; return; // gone meanwhile: nothing to keep
    }
    this.owed = false;
    (this.deps.log ?? (line => console.warn(line)))(`${path.basename(this.file)}: could not be used; kept as ${path.basename(kept)}`);
  }
}

/** The fields a store knows, for splitUnknownFields: those of a value that has every one of them (its defaults), plus what is retired or optional. */
export function fieldsOf(complete: object, more: KnownFields = {}): KnownFields {
  return { ...Object.fromEntries(Object.entries(complete).map(([key, value]) =>
    [key, value && typeof value === 'object' && !Array.isArray(value) ? fieldsOf(value as object) : true] as const)), ...more };
}

/** Whether `raw` holds a field `used` does not (at any depth of plain objects and lists): writing `used` back would lose it. */
export function losesFields(raw: unknown, used: unknown): boolean {
  if (Array.isArray(raw)) return !Array.isArray(used) || raw.length > used.length || raw.some((item, index) => losesFields(item, used[index]));
  if (!raw || typeof raw !== 'object') return false;
  if (!used || typeof used !== 'object' || Array.isArray(used)) return true;
  return Object.entries(raw).some(([key, value]) => !Object.hasOwn(used, key) || losesFields(value, (used as Record<string, unknown>)[key]));
}
