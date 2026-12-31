// 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): whose sound starts first. The browser has one audio thread for both windows: when the control window
// asked for the slow output first, the companion could not even open the quick one before it (measured: her first line 14 s late). So the companion goes first,
// and the other window follows once the output is up, which then takes it 0.2 s. A line the other window has to say meanwhile does not wait for this.
import type { AudioOutputTimers } from '../output-parts';

const LOCK = 'softhearts.soundStart', OTHER_WINDOW_MS = 5_000, LIMIT_MS = 70_000, LOOK_MS = 200;
interface Locks { request(name: string, options: { mode: 'shared' | 'exclusive' }, held: () => unknown): Promise<unknown> }

export function startSoundInTurn(audio: { warm(): void; readonly output: string | null }, companion: boolean, timers: AudioOutputTimers,
  locks: Locks | undefined = globalThis.navigator?.locks as Locks | undefined): void {
  const warm = () => { audio.warm(); };
  if (!locks || companion) warm();
  if (!locks) return;
  if (!companion) { timers.set(() => { void locks.request(LOCK, { mode: 'shared' }, warm).catch(warm); }, OTHER_WINDOW_MS); return; }
  void locks.request(LOCK, { mode: 'exclusive' }, () => new Promise<void>(resolve => {
    let left = LIMIT_MS / LOOK_MS;
    const look = () => { if (audio.output !== null || --left <= 0) resolve(); else timers.set(look, LOOK_MS); };
    look();
  })).catch(() => {});
}
