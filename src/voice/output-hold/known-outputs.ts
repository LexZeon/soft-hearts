/**
 * 2026-12-23 (docs/claude/2026-12-22-sound-device-wait.md): what this window knows of its sound outputs, for ./hold.ts: which real device "the default" is,
 * how long each took to open (./output-pace.ts), whether it is wireless.
 *
 * Since 2026-12-24 her windows are told the ids and names of the outputs from the start (electron/safety/speaker-permission.ts). Where they are not (an
 * older shell, a browser that answers with one blank line) the default is measured as "whatever the system uses", for this run only: tomorrow, or after
 * a device was plugged in, it may be another one. Once the names can be read, that measurement is kept with the device it belongs to.
 */
import { isWireless, realOutput, type DeviceInfo } from '../../../shared/voice/call-devices';
import { REST_MS, type OutputPace, type Pace } from './output-pace';
import { SLOW_OUTPUT_MS } from './knobs';

/** Ask for the names again this often while the default is slow and nobody knows what it is; in a call (a microphone is open: they can be read) while hers has none. */
const ASK_NAMES_MS = 60_000, ASK_IN_CALL_MS = 15_000;

/** The names can be read and not one entry differs. A list of blank lines looks the same before and after anything, so it says nothing. */
function sameDevices(before: readonly DeviceInfo[], after: readonly DeviceInfo[]): boolean {
  const key = (list: readonly DeviceInfo[]) => JSON.stringify(list.map(d => JSON.stringify([d.kind, d.deviceId, d.groupId, d.label])).sort());
  return before.some(d => d.kind === 'audiooutput' && !!d.deviceId) && key(before) === key(after);
}

export class KnownOutputs {
  devices: readonly DeviceInfo[] = [];
  /** The default as it was last measured while it had no name. */
  private blank: { ms: number } | null = null;
  private askedAt = -Infinity;
  private changedAt = -Infinity;
  /** A devicechange whose list has not come yet: until it has, it counts as a change. */
  private unreadAt = -Infinity;
  /** The lists asked for, and the oldest of them whose answer still counts: none asked before a later change, or before the one already here. */
  private asks = 0;
  private oldest = 0;
  private newest: Promise<void> = Promise.resolve();
  /** When this window last had each output open ('' = the default without a name). */
  private readonly openAt = new Map<string, number>();
  constructor(private readonly pace: OutputPace, private readonly list: () => Promise<DeviceInfo[]>, private readonly now: () => number) {}

  /** The real device `id` ('' = the system default) stands for; null when the page may not know. An id somebody chose is a real one, with or without a list. */
  private real(id: string): string | null { return realOutput(this.devices, id)?.deviceId ?? (id || null); }

  paceOf(id: string): Pace | null {
    const device = this.real(id);
    return device !== null ? this.pace.of(device) : this.blank && (this.blank.ms >= SLOW_OUTPUT_MS ? 'slow' : 'quick');
  }
  /** null: it has no name here. */
  wireless(id: string): boolean | null { const device = realOutput(this.devices, id); return device?.label ? isWireless(device.label) : null; }

  /** It is open in this window now: the next opening says nothing about how long a closed one takes. */
  open(id: string): void { this.openAt.set(this.real(id) ?? '', this.now()); }

  /** An output went from asked to playing in `ms`. */
  async opened(id: string, ms: number): Promise<void> {
    const at = this.now();
    await this.read();
    // A device came or went while "the default" opened: which one was timed is not known, and it must not be written to the one that is the default now.
    // It still counts as open now (the default of now), or a quick start right after would be written down as a quick one (2026-12-24).
    if (!id && Math.max(this.changedAt, this.unreadAt) >= at - ms) { this.openAt.set(this.real('') ?? '', at); return; }
    const device = this.real(id), rested = at - ms - (this.openAt.get(device ?? '') ?? -Infinity);
    if (device !== null) this.pace.opened(device, ms, rested);
    else if (ms >= SLOW_OUTPUT_MS || rested >= REST_MS) this.blank = { ms };
    this.openAt.set(device ?? '', at);
  }

  /**
   * A device was plugged in or out: the default without a name may be another one now. Some devices report this at every opening although nothing came or went:
   * a list with names that is the same as before says so, and the time measured meanwhile still counts (2026-12-24, review c629).
   */
  async changed(): Promise<void> { this.unreadAt = this.now(); this.oldest = this.asks + 1; this.blank = null; await this.read(); }

  /**
   * Called every few seconds: a slow default without a name is asked for its name again, now and then. True when there was something to ask. `inCall`: the
   * output her voice is on in an open call; whether it is wireless decides if it stays open, and at an ordinary start nobody had its name (2026-12-23).
   */
  async look(inCall: string | null = null): Promise<boolean> {
    const nameless = inCall !== null ? this.wireless(inCall) === null : this.paceOf('') === 'slow' && this.real('') === null;
    if (!nameless || this.now() - this.askedAt < (inCall !== null ? ASK_IN_CALL_MS : ASK_NAMES_MS)) return false;
    await this.read();
    return true;
  }

  /** Ends when a list that counts is here (or none can be had): one that was overtaken waits for the newest. */
  read(): Promise<void> { return (this.newest = this.ask()); }

  private async ask(): Promise<void> {
    this.askedAt = this.now();
    const ask = ++this.asks;
    let list: DeviceInfo[];
    try { list = await this.list(); } catch { return; /* the last list stands */ }
    if (ask < this.oldest) return this.newest;
    this.oldest = ask;
    if (this.unreadAt > -Infinity && !sameDevices(this.devices, list)) this.changedAt = this.unreadAt;
    this.unreadAt = -Infinity; this.devices = list;
    const device = this.real('');
    if (!this.blank || device === null) return;
    this.pace.opened(device, this.blank.ms); this.blank = null;
  }
}
