/**
 * 知道你别的程序的窗口在哪: the switch, and when anything is read.
 *
 * Off as shipped, and off whenever the saved switch cannot be read. Off: no helper runs and nothing is held. On: the helper runs only while
 * the reading has a use (you are there, she is shown and awake, the screen is not locked, 「她真的看过去」 is on); the moment one of these ends, the
 * helper is stopped and the reading is dropped. The reading lives in this object only: it is handed to her looking when asked and goes
 * nowhere else (no file, journal, log, diagnostics, page or model; the switch's own file holds the switch alone). A reading older than
 * STALE_MS is no reading. No Electron here: electron/wiring/window-places-wiring.ts gives the ports.
 */
import { makeFolder } from '../../foundation/at-once';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import type { WindowPlacesReading, WindowPlacesView } from '../../../shared/senses/window-places';
import type { PlacesReader } from './reader';

export const PLACES_FILE = 'window-places.json';
/** As shipped, and in every edition: off. A sense; only the user's own word turns it on (shared/foundation/early-features.ts NOT_OPENED_EARLY). */
export const WINDOW_PLACES_DEFAULT = false;
/** The helper speaks once a second; quiet for longer than this, what it last said is no longer known to be true. */
export const STALE_MS = 3_500;
/** A helper that ended by itself is started again after this, twice as long each time, at most RETRY_MOST_MS. */
const RETRY_MS = 5_000, RETRY_MOST_MS = 5 * 60_000;
/** After the helper was stopped it is not started again sooner than this: the switch clicked on and off, or she coming and going, starts one, not ten. */
export const REST_MS = 1_000;
/** Nobody touched the keyboard or the mouse for this long: you are away (the same time as I-066's, shared/behaviors/user-activity/knobs.ts). */
export const NOBODY_S = 5 * 60;
/** A switch that could not be written is tried again after this. */
const SAVE_AGAIN_MS = 5_000;

export interface WindowPlacesPorts {
  /** `<profile>` folder, or null (tests: the switch lives in memory). */
  directory(): string | null;
  /** null: this system has no reader. */
  reader: PlacesReader | null;
  /** The reading has a use now. 'no-use': 「她真的看过去」 is off; 'wait': you are away, it is locked, she sleeps or is not on screen. */
  use(): 'yes' | 'no-use' | 'wait';
  broadcast?(view: WindowPlacesView): void;
  clock?(): number;
  write?: AtomicFileWriter;
}
/** Has the reading a use now? 「她真的看过去」 off: none at all. Locked, you away, she asleep or not to be seen: not now. Anything not known counts as no. */
export function windowPlacesUse(now: { looking: boolean; locked: boolean; shown: boolean; asleep: boolean; userAway: boolean }): 'yes' | 'no-use' | 'wait' {
  if (now.looking !== true) return 'no-use';
  return now.locked === false && now.asleep === false && now.userAway === false && now.shown === true ? 'yes' : 'wait';
}
export interface ScreenPower { on(event: 'lock-screen' | 'unlock-screen' | 'suspend' | 'resume', then: () => void): void; /** powerMonitor.getSystemIdleState(seconds): 'active', 'idle' (nobody touched the keys or the mouse for that long), 'locked'… */ state(seconds: number): unknown }
/**
 * The screen is locked, the computer asleep, or nobody at the keys for NOBODY_S. The events say so at once (`moved`); the system's own answer covers a screen that was locked
 * before the app started (no event tells that). "Nobody at the keys" is asked of the system itself, so that
 * "it stops when you walk away" holds while 「知道你是不是在忙」 is off too. Only "somebody is here" counts as here.
 */
export function screenAway(power: ScreenPower, moved: () => void): () => boolean {
  let locked = false, asleep = false;
  power.on('lock-screen', () => { locked = true; moved(); }); power.on('unlock-screen', () => { locked = false; moved(); });
  power.on('suspend', () => { asleep = true; moved(); }); power.on('resume', () => { asleep = false; moved(); });
  return () => { if (locked || asleep) return true; try { return power.state(NOBODY_S) !== 'active'; } catch { return true; } };
}
type Register = (method: string, operation: (sender: number, ...args: any[]) => unknown, controlOnly?: boolean) => void;
const NOT_A_SWITCH = '「知道你别的程序的窗口在哪」的开关不正确。';

export class WindowPlaces {
  private enabled: boolean = WINDOW_PLACES_DEFAULT;
  private touched = false;
  private saving: Promise<void> = Promise.resolve();
  private saveAgainAt: number | null = null;
  private running = false; private starts = 0;
  private held: { reading: WindowPlacesReading; at: number } | null = null;
  private retryAt = -Infinity; private retries = 0; private restUntil = -Infinity;
  private told = '';
  constructor(private readonly ports: WindowPlacesPorts) {}
  private now(): number { return this.ports.clock?.() ?? performance.now(); }

  async load(): Promise<void> {
    const dir = this.ports.directory();
    if (!dir) return;
    let saved: boolean = WINDOW_PLACES_DEFAULT;
    try { const raw = JSON.parse(await readFile(path.join(dir, PLACES_FILE), 'utf8')) as { version?: unknown; enabled?: unknown } | null; saved = raw?.version === 1 && raw.enabled === true; }
    catch { saved = WINDOW_PLACES_DEFAULT; }
    if (!this.touched) this.enabled = saved;
    this.tick();
  }

  /** The user's switch. */
  set(value: unknown): WindowPlacesView {
    if (typeof value !== 'boolean') throw new Error(NOT_A_SWITCH);
    if (value && !this.ports.reader) throw new Error('这个系统还不支持「知道你别的程序的窗口在哪」。');
    this.touched = true; this.enabled = value; this.retries = 0; this.retryAt = -Infinity;
    this.save();
    this.tick();
    return this.view();
  }
  /** Not written (a full disk, a file held by another program): tried again. An "off" also takes the old file away, so that no old "on" comes back after a restart. */
  private save(): void {
    const dir = this.ports.directory(), value = this.enabled; this.saveAgainAt = null;
    if (!dir) return;
    const file = path.join(dir, PLACES_FILE);
    this.saving = this.saving.then(async () => { await makeFolder(dir); await (this.ports.write ?? atomicWriteFile)(file, JSON.stringify({ version: 1, enabled: value })); })
      .catch(async () => { this.saveAgainAt = this.now() + SAVE_AGAIN_MS; if (!value) await rm(file, { force: true }); }).catch(() => {});
  }

  /** Once a second, and at once when the screen locks or the switch changes: the helper runs exactly while it should. */
  tick(): void {
    if (this.saveAgainAt !== null && this.now() >= this.saveAgainAt) this.save();
    const wanted = this.wanted();
    if (!wanted) this.stop();
    else if (!this.running && this.now() >= Math.max(this.retryAt, this.restUntil)) this.start();
    else if (this.held && this.now() - this.held.at > STALE_MS) this.held = null;
    this.tell();
  }
  private wanted(): boolean { return this.enabled && !!this.ports.reader && this.ports.use() === 'yes'; }

  private start(): void {
    this.running = true;
    const start = ++this.starts, over = () => !this.running || start !== this.starts; // stopped, or another one runs: this one is not heard, and its end is not that one's
    this.ports.reader!.start(reading => {
      if (over()) return;
      this.held = reading ? { reading, at: this.now() } : null;
      if (reading) this.retries = 0;
    }, () => {
      if (over()) return;
      this.running = false; this.held = null;
      this.retryAt = this.now() + Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** Math.min(10, this.retries++));
    });
  }
  private stop(): void {
    if (this.running) { this.running = false; this.ports.reader?.stop(); this.restUntil = this.now() + REST_MS; }
    this.held = null;
  }

  /** Where the windows are now, or null: off, not to be read now, not known, or too old. */
  read(): WindowPlacesReading | null {
    if (!this.wanted()) { this.stop(); return null; }
    if (!this.held || this.now() - this.held.at > STALE_MS) return null;
    return this.held.reading;
  }

  view(): WindowPlacesView {
    if (!this.ports.reader) return { enabled: false, state: 'unsupported' };
    if (!this.enabled) return { enabled: false, state: 'off' };
    const use = this.ports.use();
    return { enabled: true, state: use === 'no-use' ? 'no-use' : use === 'yes' && this.running ? 'reading' : 'waiting' };
  }
  private tell(): void {
    const view = this.view(), key = `${view.enabled} ${view.state}`;
    if (key === this.told) return;
    this.told = key;
    try { this.ports.broadcast?.(view); } catch { /* a closed window misses one update */ }
  }

  flush(): Promise<void> { return this.saving; }
  /** The app is closing: the helper goes with it. */
  dispose(): void { this.stop(); }

  register(scopedHost: Register): void {
    scopedHost('getWindowPlaces', () => this.view(), true);
    scopedHost('setWindowPlaces', (_sender: number, value: unknown) => this.set(value), true); // the control window; the agent channel calls the same operation
  }
}
