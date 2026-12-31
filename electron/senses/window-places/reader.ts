/** Runs the helper (helper.ts) and turns its lines into readings. Windows only; started and stopped by host.ts, never by itself. */
import type { PlaceRect, WindowPlacesReading } from '../../../shared/senses/window-places';
import { windowsPowerShell } from '../foreground-app';
import { placesHelperScript, readPlacesLine } from './helper';

/** The part of a child process it needs (the app hands in electron/unbound/off-main-spawn.ts: a start that does not hold the mouse up). */
export interface PlacesHelper { onData(listener: (chunk: string) => void): void; onExit(listener: () => void): void; kill(): void; readonly ended: boolean }
export type PlacesSpawn = (command: string, args: readonly string[]) => PlacesHelper;
export interface PlacesReader {
  /** `heard`: every line the helper sent (null: it could not tell); `ended`: it stopped on its own. */
  start(heard: (reading: WindowPlacesReading | null) => void, ended: () => void): void;
  stop(): void;
}
type Told = Exclude<ReturnType<typeof readPlacesLine>, string | undefined>;
/** Longer than any line it sends. */
const LONGEST = 4_096;

export class WindowsPlacesReader implements PlacesReader {
  private child: PlacesHelper | null = null;
  private run = 0;
  /** Forgets what the running helper said last: stopped, nothing of it stays, not even until its process has gone. */
  private drop: () => void = () => {};
  /** `toDip`: screen pixels → Electron's coordinates (screen.screenToDipRect: each display by its own scale). */
  constructor(private readonly spawn: PlacesSpawn, private readonly toDip: (rect: PlaceRect) => PlaceRect, private readonly parentPid = process.pid) {}

  start(heard: (reading: WindowPlacesReading | null) => void, ended: () => void): void {
    this.stop();
    const run = this.run;
    let child: PlacesHelper;
    try { child = this.spawn(windowsPowerShell(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(placesHelperScript(this.parentPid), 'utf16le').toString('base64')]); }
    catch { queueMicrotask(() => { if (run === this.run) ended(); }); return; }
    this.child = child;
    // The pixels are kept, not the reading: a display unplugged or scaled anew moves every place though no window moved ("=").
    let buffer = '', last: Told | null = null;
    child.onData(chunk => {
      if (run !== this.run) return;
      buffer += chunk;
      for (let at = buffer.indexOf('\n'); at >= 0 && run === this.run; at = buffer.indexOf('\n')) {
        const line = readPlacesLine(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
        if (line === undefined) continue;
        if (line !== 'same') last = line === 'unknown' ? null : line;
        heard(last && this.reading(last, run));
      }
      if (buffer.length > LONGEST) { buffer = ''; last = null; heard(null); }
    });
    this.drop = () => { last = null; buffer = ''; };
    // Its end is its last word: a line still in its pipe can come after it, and is not heard.
    child.onExit(() => { if (run !== this.run) return; this.run++; this.child = null; last = null; buffer = ''; ended(); });
  }

  stop(): void {
    this.run++;
    this.drop(); this.drop = () => {};
    const child = this.child; this.child = null;
    if (child && !child.ended) { try { child.kill(); } catch { /* gone */ } }
  }

  private reading(line: Told, run: number): WindowPlacesReading | null {
    try {
      return { run, front: line.front, windows: line.windows.map(w => { const r = this.toDip({ x: w.left, y: w.top, width: w.right - w.left, height: w.bottom - w.top }); return { id: w.id, rect: { x: r.x, y: r.y, width: r.width, height: r.height } }; }) };
    } catch { return null; }
  }
}
