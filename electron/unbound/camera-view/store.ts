/**
 * I-271: the user's full-screen camera, kept in the profile (`unbound-camera.json`; the data map's row 'unbound-camera'): seven numbers, nothing
 * about the user. One for everyone on stage and every screen. Read once when the page first asks; written atomically, one write at a time;
 * 「回到原样」 removes the file. A missing, unreadable or odd file: nothing set; one that is there and cannot be used is copied aside before the first
 * change of it, and fields a newer version added are written back (electron/foundation/unreadable-sidecar.ts; review c641).
 */
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { KeptFields, splitUnknownFields } from '../../foundation/unknown-fields';
import { UnreadableSidecar, fieldsOf } from '../../foundation/unreadable-sidecar';
import { NEUTRAL_SETUP, isNeutral, parseCameraSetup, type CameraSetup } from '../../../shared/unbound/camera-view';

export const UNBOUND_CAMERA_FILE = 'unbound-camera.json';
export interface CameraStoreDeps { read?(file: string): Promise<string>; write?: AtomicFileWriter; remove?(file: string): Promise<void> }

export class UnboundCameraStore {
  private now: CameraSetup = { ...NEUTRAL_SETUP };
  private loading: Promise<void> | null = null;
  private touched = false;
  private kept = KeptFields.none;
  private aside: UnreadableSidecar | null = null;
  private writes: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(setup: CameraSetup, from: unknown) => void>();

  constructor(private readonly directory: () => string | null, private readonly deps: CameraStoreDeps = {}) {}

  private get file(): string | null { const directory = this.directory(); return directory ? path.join(directory, UNBOUND_CAMERA_FILE) : null; }

  async load(): Promise<CameraSetup> {
    this.loading ??= (async () => {
      const file = this.file;
      if (!file) { this.loading = null; return; }
      const aside = this.aside = new UnreadableSidecar(file);
      try {
        const value = JSON.parse(await (this.deps.read ?? (target => readFile(target, 'utf8')))(file)) as Record<string, unknown> | null;
        const setup = value?.version === 1 ? parseCameraSetup(value) : null;
        if (!value || !setup) { aside.owe(); return; }
        this.kept = splitUnknownFields(value, fieldsOf(NEUTRAL_SETUP, { version: true }), { label: UNBOUND_CAMERA_FILE }).kept;
        if (!this.touched) this.now = setup;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') aside.owe(); } // none kept
    })();
    await this.loading;
    return { ...this.now };
  }
  /** What the user set. `from`: who said it (it is not told back). */
  set(setup: CameraSetup, from: unknown): void {
    this.touched = true; this.now = { ...setup };
    const file = this.file;
    if (file) {
      const run = async () => {
        await this.load(); // what is there is known before it is written over, also when the first thing asked is a change
        await this.aside?.keep();
        if (isNeutral(setup)) { await (this.deps.remove ?? (target => rm(target, { force: true })))(file); this.kept = KeptFields.none; }
        else await (this.deps.write ?? atomicWriteFile)(file, JSON.stringify(this.kept.writeInto({ version: 1, ...setup }), null, 2));
      };
      this.writes = this.writes.then(run, run).catch(error => { console.error('unbound camera not kept', error); });
    }
    for (const listener of this.listeners) listener({ ...setup }, from);
  }
  subscribe(listener: (setup: CameraSetup, from: unknown) => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  /** Everything said so far is on the disk (tests, quitting). */
  settled(): Promise<void> { return this.writes; }
}
