// The user's own last choice of 「允许记录」, for every character (it looked reset on each launch because it
// was kept per character), when it was made, and when it was off (moved out of user-profile.ts with the off times, docs/claude/2026-12-25-behind-gap.md).
import type { AtomicFileDependencies } from '../foundation/atomic-file';
import { RecordingChoiceFile } from './recording-choice-file';
import { RecordingGaps } from './recording-gaps';

export class RecordingSwitch {
  /** undefined: not read yet; null: never chosen since the file exists, so the old per-scope marker decides (profiles from before keep their value until the next click). */
  choice: boolean | null | undefined = undefined;
  /** When that choice last changed the switch (null: not recorded). Her day reads it to know where an off stretch began (her-day/off-stretch.ts). */
  private at: number | null = null;
  private readonly file: RecordingChoiceFile;
  readonly gaps: RecordingGaps;
  constructor(directory: string, atomic?: AtomicFileDependencies) { this.file = new RecordingChoiceFile(directory, atomic); this.gaps = new RecordingGaps(directory); }
  private retry?: ReturnType<typeof setTimeout>;
  private click = 0;
  private attempt = Promise.resolve();
  offWrite: 'writing' | 'failed' | undefined;

  cancelRetry(): void {
    this.click++;
    clearTimeout(this.retry);
    this.offWrite = undefined;
  }

  /** Read once in a run. */
  async load(now: number): Promise<void> {
    if (this.choice !== undefined) return;
    const read = await this.file.read();
    await this.gaps.load(read, now);
    if (this.choice === undefined) { this.choice = read.on; this.at = read.at; } // a click during the read wins
  }
  /** The user chose. `flipped`: only a real flip moves the time (the same choice again does not). */
  choose(on: boolean, flipped: boolean, now: number, marker: () => Promise<boolean>, changed?: () => void): void {
    this.cancelRetry();
    if (flipped) this.at = now;
    this.choice = on;
    if (!on) this.offWrite = 'writing';
    const click = this.click, at = this.at;
    // One failed file is enough to warn, even if the other write has not returned yet.
    const observe = (ok: boolean) => {
      if (!ok && click === this.click && this.offWrite === 'writing') {
        this.offWrite = 'failed';
        changed?.();
      }
      return ok;
    };
    // Repeat only the failed write, never the consent transition or the start of the gap.
    const write = (globalDone = false, markerDone = false) => {
      this.attempt = Promise.all([globalDone || this.file.save(on, at).then(observe), markerDone || marker().then(observe)]).then(([global, local]) => {
        if (on || click !== this.click) return;
        if (!global || !local) {
          this.retry = setTimeout(() => write(global, local), 5000);
          this.retry.unref?.();
          return;
        }
        this.offWrite = undefined;
        changed?.();
      });
    };
    write();
    this.gaps.turned(on, now);
  }
  last(): { on: boolean; at: number | null } | null { return typeof this.choice === 'boolean' ? { on: this.choice, at: this.at } : null; }
  settled(): Promise<void> { return Promise.all([this.attempt, this.file.settled(), this.gaps.settled()]).then(() => undefined); }
}
