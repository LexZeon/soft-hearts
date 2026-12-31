/**
 * 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): while the first output of her list is still opening (13 s on the user's laptop speakers), a line
 * of hers is played on the next output of the same list that is ready at once. From the first line after the first one is up she is back there; never in the
 * middle of a line, and nothing outside the user's own list is ever used.
 *
 * Why this is not simply a second AudioContext: the browser has one audio thread for everything. While the slow output opens, nothing else can be opened,
 * and making an AudioContext, for whatever output, asks the slow DEFAULT one first and stops the page meanwhile. Measured (blank Electron 45 page, real
 * devices): what plays already is not touched by it. So the stand-in is one media element, opened on the quick output BEFORE the slow one is asked for
 * (0.15 s), fed with silence and then with her voice by the page itself (./small-context.ts, ./flac-mp4.ts): 45 s without a stand of its clock while
 * the slow one opened and closed beside it. It costs her about 0.3 s of delay and depends on the page not stopping, so it goes as soon as it is not needed.
 *
 * `StandIn` is driven by ../audio-output.ts: `open()` before the slow output is asked for, `take()` for a line, `retire()` once the first output is up.
 */
import type { AudioOutputLease, AudioOutputTimers } from '../output-parts';
import { FLAC_MP4_TYPE, FlacMp4 } from './flac-mp4';
import { SmallContext } from './small-context';
import { STAND_IN_AHEAD_MS, STAND_IN_OPEN_LIMIT_MS } from './knobs';

export interface StandInElement {
  /** Plays what is given, piece after piece, on the output it was made for. Rejects when it cannot (any more). */
  append(bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  play(): Promise<void>;
  readonly currentTime: number;
  volume: number;
  close(): void;
}
export interface StandInPorts {
  /** The output that stands in when `wanted` ('' = the system default) is to be waited for; null: none (./choose.ts). */
  choose(wanted: string): Promise<string | null>;
  /** The user's list still has this output (asked before every line). Omitted: it does. */
  listed?(id: string): boolean;
  /** Its device is still there (looked at while it is open). Omitted: it is. */
  present?(id: string): boolean;
  create(sinkId: string): Promise<StandInElement> | null;
  now(): number;
  timers: AudioOutputTimers;
  /** It went from asked to playing in `ms` (../output-hold/output-pace.ts). */
  opened?(id: string, ms: number): void;
}

const RATE = 48_000, STEP_MS = 20, PIECE = RATE / 50;

interface Open { readonly id: string; readonly element: StandInElement; readonly context: SmallContext; alive: boolean; retired: boolean; /** A line was cut: nothing before this second of it is heard. */ mutedUntil: number; /** When it was opened, or last carried a line. */ usedAt: number }
const MEASURE_LIMIT_MS = 60_000;
/** Its clock stands for this long of looking (not of time: a page that stops looks at nothing) although there is sound to play: its device is gone. */
const GONE_MS = 1_000;
/** While a line plays, what is already known of it is written this far ahead: the page stops for up to half a second when the first output's AudioContext is made beside it. Not more: ../playback-clock.ts trusts an output's delay up to 0.5 s, and her mouth follows that. */
const LINE_AHEAD_MS = 480;
/** It carries no line for this long: closed, whoever forgot it (a sound that goes on keeps the computer awake). Longer than the longest wait for a first output (../media-wake.ts: 60 s and 120 s). */
const FORGOTTEN_MS = 200_000;

export class StandIn {
  private current: Open | null = null;
  private opening: Promise<boolean> | null = null;
  /** The first output is still waited for (open() was called, retire() was not). */
  private wanted = false;
  private readonly leases = new Set<AudioOutputLease>();
  private level = 1;
  /** Lines played on it (tests, diagnostics). */
  lines = 0;
  constructor(private readonly ports: StandInPorts) {}

  /** A line of hers plays on it now. */
  get speaking(): boolean { return this.leases.size > 0; }
  /** Its clock, for the watch of her sound device; null when nothing of hers plays here. */
  get clock(): number | null { return this.speaking && this.current ? this.current.element.currentTime : null; }

  /** Open it if one is needed for `wanted`. Resolves when that is settled, within STAND_IN_OPEN_LIMIT_MS: true when it plays. Never rejects. */
  open(wanted: string): Promise<boolean> {
    this.wanted = true;
    if (this.current && this.listed(this.current)) { this.current.retired = false; return Promise.resolve(true); }
    return this.opening ??= this.begin(wanted).catch(() => false).finally(() => { this.opening = null; });
  }

  /** A line of hers on it: null when it is not open. Waits for one that is being opened. */
  async take(startMs = 0): Promise<AudioOutputLease | null> {
    if (this.opening) await this.opening;
    const open = this.current;
    if (!open || open.retired && !this.speaking) return null;
    if (!this.listed(open)) { this.retire(); return null; } // taken off the list since: the line that plays ends there, no other one begins there
    const lease: AudioOutputLease = { context: open.context as unknown as AudioContext, startMs, limited: false, release: () => {
      if (!this.leases.delete(lease)) return;
      if (this.leases.size) return;
      if (open.context.busy) { open.context.clear(); open.mutedUntil = open.context.currentTime; open.element.volume = 0; } // cut off: what is already on its way is not heard any more
      open.usedAt = this.ports.now();
      if (open.retired) this.close(open);
    } };
    this.leases.add(lease); this.lines++;
    return lease;
  }

  /** The first output is up (or was given up): close this one as soon as no line plays on it. */
  retire(): void { this.wanted = false; const open = this.current; if (!open) return; open.retired = true; if (!this.speaking) this.close(open); }

  /** Her voice quieter while the user talks over her, as ../output-bus.ts does on the first output. */
  duck(level: number): void { this.level = Math.max(0, Math.min(1, level)); }

  dispose(): void { this.wanted = false; if (this.current) this.close(this.current); }

  private listed(open: Open): boolean { return this.ports.listed?.(open.id) !== false; }

  private async begin(wanted: string): Promise<boolean> {
    let late = false, limit: unknown = null;
    const up = (async () => {
      const id = await this.ports.choose(wanted); // the browser's one audio thread answers this too: inside the limit
      if (id === null || late) return false;
      const asked = this.ports.now(), making = this.ports.create(id);
      if (!making) return false;
      const element = await making, context = new SmallContext(RATE, () => element.currentTime, () => this.ports.now()), track = new FlacMp4(RATE);
      const open: Open = { id, element, context, alive: true, retired: false, mutedUntil: 0, usedAt: this.ports.now() };
      const end = () => { open.alive = false; element.close(); return false; };
      // Given up (`late`), it is still started and timed, so that a slow one is known and not asked next time. An append or a start that never answers ends with the timing.
      let stuck: unknown = null;
      const never = new Promise<void>(resolve => { stuck = this.ports.timers.set(resolve, MEASURE_LIMIT_MS); });
      try {
        await Promise.race([never, (async () => { await element.append(track.head); await this.write(open, track); await element.play(); })()]);
        this.pump(open, track);
        while (element.currentTime < 0.02 && this.ports.now() - asked < MEASURE_LIMIT_MS) await this.pause(STEP_MS / 2);
      } catch { return end(); } finally { this.ports.timers.clear(stuck); }
      this.ports.opened?.(id, this.ports.now() - asked);
      if (late || !this.wanted || this.speaking || !open.alive) return end(); // a line on the one that is open ends where it began; one whose device failed meanwhile is nobody's
      if (this.current) this.close(this.current);
      this.current = open;
      return true;
    })().catch(() => false);
    const over = new Promise<boolean>(resolve => { limit = this.ports.timers.set(() => { late = true; resolve(false); }, STAND_IN_OPEN_LIMIT_MS); });
    try { return await Promise.race([up, over]); } finally { this.ports.timers.clear(limit); }
  }

  /** Keeps STAND_IN_AHEAD_MS written ahead of what is heard, for as long as it is open. */
  private pump(open: Open, track: FlacMp4): void {
    void (async () => {
      for (let at = -1, looks = 0; open.alive;) {
        // Unplugged: the browser may move the element to the system default and report nothing, and that output need not be on the user's list.
        if (this.ports.present?.(open.id) === false) throw new Error('unplugged');
        await this.write(open, track);
        if (open.element.currentTime !== at) { at = open.element.currentTime; looks = 0; } else if (++looks * STEP_MS >= GONE_MS) throw new Error('stands');
        open.context.settle();
        if (!this.speaking && this.ports.now() - open.usedAt > FORGOTTEN_MS) { this.close(open); return; }
        const volume = open.element.volume, to = this.level;
        if (open.element.currentTime < open.mutedUntil) { /* still the rest of a line that was cut */ }
        else if (open.mutedUntil) { open.mutedUntil = 0; open.element.volume = to; }
        else if (volume !== to) open.element.volume = Math.abs(to - volume) < 0.02 ? to : volume + (to - volume) * 0.25;
        await this.pause(STEP_MS);
      }
    })().catch(() => { if (this.current === open) this.lost(open); else { open.alive = false; open.element.close(); } });
  }

  private async write(open: Open, track: FlacMp4): Promise<void> {
    const heard = open.element.currentTime, to = Math.max(heard + STAND_IN_AHEAD_MS / 1000, Math.min(open.context.until, heard + LINE_AHEAD_MS / 1000));
    const missing = Math.floor((to - open.context.currentTime) * RATE / PIECE + 0.999);
    if (missing > 0) await open.element.append(track.next(open.context.render(Math.min(missing, 60) * PIECE)));
  }

  /** The device under it went: whoever plays on it goes on elsewhere (AudioOutputLease.interrupted). */
  private lost(open: Open): void {
    const holders = [...this.leases];
    this.leases.clear(); this.close(open);
    for (const lease of holders) { try { lease.interrupted?.('held'); lease.interrupted?.('lost'); } catch { /* one holder never stops another */ } }
  }

  private close(open: Open): void {
    if (this.current === open) this.current = null;
    open.alive = false;
    try { open.element.close(); } catch { /* gone */ }
  }

  private pause(ms: number): Promise<void> { return new Promise(resolve => { this.ports.timers.set(resolve, ms); }); }
}

/** The real element: a MediaSource behind an object URL (a MediaStream would ask the system default first, on the page's thread). null without one. */
export function createStandInElement(sinkId: string): Promise<StandInElement> | null {
  const g = globalThis as { Audio?: new () => HTMLAudioElement & { setSinkId?(id: string): Promise<void> }; MediaSource?: typeof MediaSource };
  if (!g.Audio || !g.MediaSource?.isTypeSupported(FLAC_MP4_TYPE)) return null;
  const audio = new g.Audio(), source = new g.MediaSource(), url = URL.createObjectURL(source);
  const ready = new Promise<void>(resolve => { source.addEventListener('sourceopen', () => resolve(), { once: true }); });
  const close = () => { audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(url); };
  return (async () => {
    try {
      if (!audio.setSinkId) throw new Error('sink');
      audio.src = url;
      await audio.setSinkId(sinkId); await ready;
      const buffer = source.addSourceBuffer(FLAC_MP4_TYPE);
      source.duration = Infinity;
      return {
        append: (bytes: Uint8Array<ArrayBuffer>) => new Promise<void>((resolve, reject) => {
          if (audio.error || source.readyState !== 'open') { reject(new Error('closed')); return; }
          const over = () => { buffer.removeEventListener('error', failed); resolve(); }, failed = () => { buffer.removeEventListener('updateend', over); reject(new Error('append')); };
          buffer.addEventListener('updateend', over, { once: true }); buffer.addEventListener('error', failed, { once: true });
          try { buffer.appendBuffer(bytes); } catch (error) { reject(error instanceof Error ? error : new Error('append')); }
        }),
        play: () => audio.play(), get currentTime() { return audio.currentTime; }, get volume() { return audio.volume; }, set volume(value: number) { audio.volume = value; }, close,
      };
    } catch (error) { close(); throw error; }
  })();
}
