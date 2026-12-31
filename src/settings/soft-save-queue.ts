/**
 * 「软软的」 saving, as logic without a page (C-530: Codex T-776 / T-781, DeepSeek 5; docs/claude/2026-12-14-c530-leftovers.md).
 * One place that knows "edits are pending": every edit is kept until its own receipt is back. What the page shows is what the app has
 * CONFIRMED with every still-pending edit laid on top, so a broadcast or an earlier receipt in between never flips a later slider back,
 * and a failed edit is rolled back alone (the others stay). Saves go out one after the other; the note is told only when the last receipt
 * is in. While anything is pending a 「试一下」 would read the old stored value, so the page keeps its buttons off (`pending`).
 */
import { defaultDeformSettings, normalizeDeformSettings, type DeformPatch, type DeformSettings } from '../../shared/stage';

export type SoftSaveNote = 'saving' | 'saved' | 'defaults' | 'rolled-back' | 'partial';
export interface SoftSavePorts {
  get(): Promise<DeformSettings | null>;
  save(patch: DeformPatch): Promise<DeformSettings>;
  error?(message: string): void;
}

export class SoftSaves {
  private confirmed: DeformSettings = defaultDeformSettings();
  private shown: DeformSettings = this.confirmed;
  private readonly waiting: DeformPatch[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private someFailed = false;
  private count = 0;
  /** True once the app's own answer (the first read, a broadcast or a receipt) has been seen. */
  loaded = false;

  /** `told(note)`: the line for the page, or null when only the values changed. */
  constructor(private readonly ports: SoftSavePorts, private readonly told: (note: SoftSaveNote | null) => void) {}

  /** What to draw: the confirmed settings with every pending edit on top. */
  get settings(): DeformSettings { return this.shown; }
  /** Edits whose receipt is not back yet. */
  get pending(): number { return this.waiting.length; }
  /** Grows with every edit: "did an edit come after this?" (a late trial answer must not overwrite that edit's note). */
  get serial(): number { return this.count; }

  /** The app's own settings as another window, the lab or her Claude changed them (or the first read: then only if nothing else came first). */
  adopt(stored: DeformSettings, first = false): void {
    if (first && this.loaded) return;
    this.confirmed = normalizeDeformSettings(stored); this.loaded = true; this.project();
  }

  edit(patch: DeformPatch, reset = false): void {
    this.count++;
    this.waiting.push(patch);
    this.shown = normalizeDeformSettings(patch, this.shown);
    this.told('saving');
    this.queue = this.queue.then(async () => {
      let failed = false, restored = false;
      try { this.confirmed = normalizeDeformSettings(await this.ports.save(patch), this.confirmed); this.loaded = true; }
      catch (error) {
        failed = true; this.ports.error?.(String(error));
        const stored = await this.ports.get().catch(() => null); // back to what is really stored
        if (stored) { this.confirmed = normalizeDeformSettings(stored); restored = true; }
      }
      this.waiting.shift(); this.project();
      if (this.waiting.length) { this.someFailed ||= failed; this.told('saving'); return; }
      const earlier = this.someFailed; this.someFailed = false;
      // An earlier edit failed, or the stored values could not be read back: the page cannot say "the last settings are back".
      this.told(earlier || (failed && !restored) ? 'partial' : failed ? 'rolled-back' : reset ? 'defaults' : 'saved');
    });
  }

  private project(): void {
    this.shown = this.waiting.reduce((value, patch) => normalizeDeformSettings(patch, value), this.confirmed);
    this.told(null);
  }
}
