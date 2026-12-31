/**
 * I-006 第 1 步 "陪你做事", host side (docs/claude/2026-11-06-i006-step1.md): whether the user is at the keyboard and mouse, so she can go
 * quiet and do her own things while the user is absorbed.
 *
 * What it reads, once per second inside the mood tick that already exists (no timer of its own): how many seconds since the user last
 * touched the keyboard or mouse (Electron `powerMonitor.getSystemIdleTime()`), whether the screen is locked or the computer asleep, and
 * whether one of her own windows has the focus. It never learns which key, which window or where the pointer went.
 *
 * The switch 「知道你是不是在忙」 (privacy page; default ON, the user's answer of 2026-11-06 12:51). Off: nothing is read, not even once
 * (the lock and sleep events are ignored too), and her behaviour is exactly what it was. The only thing written to disk is that switch
 * (`<profile>/user-activity.json`, only when the user changes it): the state itself lives in memory (shared/behaviors/user-activity).
 * A saved switch that cannot be read is off (docs/claude/2026-12-25-privacy-promises.md): the user may have turned it off.
 *
 * This file imports no Electron: electron/senses/user-activity-wiring.ts supplies `powerMonitor` and the windows, so tests drive it with a
 * fake clock and fake idle seconds.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { makeFolder } from '../foundation/at-once';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { UnreadableSidecar } from '../foundation/unreadable-sidecar';
import { UserActivityTracker } from '../../shared/behaviors/user-activity/track';
import { PresenceJudge } from '../../shared/behaviors/user-activity/presence';
import { parseScreenLook } from '../../shared/behaviors/user-activity/screen-look';
import { USER_ACTIVITY_KNOBS } from '../../shared/behaviors/user-activity/knobs';
import {
  STAGE_AWAY_IDLE_SECONDS, UNKNOWN_ACTIVITY, type AwayStretch, type PresenceContext, type PresencePretend, type PresenceView, type ScreenLook, type UserActivityHost, type UserActivityPretend,
  type UserActivitySwitchView, type UserActivityView,
} from '../../shared/behaviors/user-activity/interface';

export type PowerEventName = 'lock-screen' | 'unlock-screen' | 'suspend' | 'resume';
export interface UserActivityPorts {
  /** `<profile>` folder, or null (tests with no file: the switch lives in memory). */
  directory(): string | null;
  /** powerMonitor.getSystemIdleTime(): whole seconds since the last keyboard or mouse input. Called only while the switch is on. */
  idleSeconds(): number;
  /** One of her windows has the focus. */
  windowFocused(): boolean;
  /** powerMonitor.on; the host listens to nothing more than these four. */
  power?: { on(event: PowerEventName, listener: () => void): unknown };
  /**
   * Is the screen locked right now, asked of the system (powerMonitor.getSystemIdleState). No event tells of a screen that was locked before
   * the switch came on or before the app started. Called only while the switch is on: once as it comes on, then each second only for as long
   * as that answer was yes (the unlocking may come without an event as well).
   */
  lockedNow?(): boolean;
  /** The switch changed: both windows hear it. */
  broadcast?(view: UserActivitySwitchView): void;
  clock?(): number;
  tracker?: UserActivityHost;
  write?: AtomicFileWriter;
  /**
   * I-066 你现在方便吗 (shared/behaviors/user-activity/presence.ts). All optional; absent = not known.
   *  - lastInteractionAt: the user's own last words to her or touch (never a visitor's): with the keyboard and mouse, when the user was last there;
   *    switch off: the only thing that counts as present;
   *  - person: the local camera (P1) sees somebody (true) / nobody (false), only while its sensing runs;
   *  - screen: the opt-in screen look. `on` is the user's own screen-sharing switch (and no "别看" holding): off, no look ever;
   *    `capture` one downscaled frame (memory only); `ask` the small model's answer for it (electron/senses/user-activity-look.ts).
   *  - looked: one closed journal line per look (the category or 'failed'; never the picture or any words).
   */
  lastInteractionAt?(): number | null;
  person?(): boolean | null;
  screen?: { on(): boolean; capture(signal: AbortSignal): Promise<string | null>; ask(picture: string, signal: AbortSignal): Promise<string>;
    /** A call or meeting program is in front now (the program name read while sharing; yes or no only). */
    callInFront?(): boolean };
  looked?(verdict: ScreenLook | 'failed'): void;
}

type Register = (method: string, operation: (sender: number, ...args: any[]) => unknown, controlOnly?: boolean) => void;
const FILE = 'user-activity.json';

/**
 * The switch alone. No file: the default, on. One that is there and cannot be read or understood: off, until the user chooses again; it stays as
 * it is (so it is off at the next start too), and a damaged one is copied aside before that choice is written over it.
 */
class SwitchStore {
  private value = true;
  private loaded: 'no' | 'ready' = 'no';
  /** Copies a damaged file aside before the first write over it (electron/foundation/unreadable-sidecar.ts). */
  private aside: UnreadableSidecar | null = null;
  /** The newest choice is not on the disk yet: tried again when the app quits. */
  private unsaved = false;
  /** The user changed the switch before the saved value was read: their choice wins over the file (Codex X-338 window). */
  private touched = false;
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly options: { file: () => string | null; write?: AtomicFileWriter }) {}

  async load(): Promise<void> {
    const file = this.options.file();
    if (!file) { this.loaded = 'ready'; return; }
    let damaged = false;
    try {
      const text = await readFile(file, 'utf8');
      damaged = true;
      const raw = JSON.parse(text) as { version?: unknown; enabled?: unknown };
      if (!raw || typeof raw !== 'object' || raw.version !== 1 || typeof raw.enabled !== 'boolean') throw new Error('Invalid user-activity file');
      if (!this.touched) this.value = raw.enabled;
    } catch (error) {
      if (!this.touched) this.value = !damaged && (error as NodeJS.ErrnoException)?.code === 'ENOENT';
      if (damaged && !this.aside) { this.aside = new UnreadableSidecar(file); this.aside.owe(); }
    }
    this.loaded = 'ready';
  }
  /**
   * Codex X-338: until the saved switch is known (a file to read and `load` not finished), nothing is followed or read. Otherwise a
   * switch saved off still took lock/sleep events in the first moments after launch (the default is on), and kept them after the load.
   * No file to read (no folder) is known at once.
   */
  get ready(): boolean { return this.loaded !== 'no' || this.touched || this.options.file() === null; }
  get enabled(): boolean { return this.value; }
  set(value: boolean): void {
    if (typeof value !== 'boolean') throw new Error('“知道你是不是在忙”的开关不正确。');
    // Codex X-339 E13: before the saved value is read, the file may hold the opposite of the in-memory default, so a switch to the
    // same value as the default is still saved (else the file's old value comes back after a restart).
    const unread = this.loaded === 'no';
    this.touched = true;
    if (this.value === value && !unread) return;
    this.value = value;
    this.save();
  }
  private save(): void {
    const file = this.options.file();
    if (!file) return;
    this.unsaved = true;
    this.queue = this.queue.then(async () => {
      if (!this.unsaved) return;
      const value = this.value;
      await makeFolder(path.dirname(file));
      await this.aside?.keep();
      await (this.options.write ?? atomicWriteFile)(file, JSON.stringify({ version: 1, enabled: value }));
      this.unsaved = this.value !== value;
    }).catch(() => {});
  }
  /** Everything written; a choice that could not be written (the file was held) is tried once more. */
  async flush(): Promise<void> { await this.queue; if (this.unsaved) { this.save(); await this.queue; } }
}

export function createUserActivity(ports: UserActivityPorts) {
  const clock = () => { try { const value = (ports.clock ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); } catch { return Date.now(); } };
  const store = new SwitchStore({ file: () => { const dir = ports.directory(); return dir ? path.join(dir, FILE) : null; }, write: ports.write });
  const tracker: UserActivityHost = ports.tracker ?? new UserActivityTracker();
  const judge = new PresenceJudge();
  let looking: AbortController | null = null, lookStarted = 0, lookToken = 0;
  let locked = false, asleep = false;
  /** `locked` is what the system answered, not an event: asked again until it says no. */
  let lockedByAsking = false;
  const askLocked = (): void => { try { locked = lockedByAsking = ports.lockedNow?.() === true; } catch { locked = lockedByAsking = false; } };
  /** Overhaul step 7: the stage's away pace (the switch view's `away`), told to the windows when it changes. */
  let stageAway = false, stageGone = false;
  let lastIdle: { at: number; seconds: number } | null = null;
  // On: the switch is known (loaded) and on. Before the saved value is read, as when off, the host knows nothing at all.
  const on = () => store.ready && store.enabled;
  // The four system events are followed only while the switch is on: switched off, the host knows nothing at all.
  const follow = (event: PowerEventName, apply: () => void) => { try { ports.power?.on(event, () => { if (on()) apply(); }); } catch { /* No power events: lock and sleep are simply not known. */ } };
  follow('lock-screen', () => { locked = true; lockedByAsking = false; });
  follow('unlock-screen', () => { locked = lockedByAsking = false; });
  follow('suspend', () => {
    asleep = true;
    // The computer may be gone before the next second (or tell of its sleep only on waking): the absence starts here, at the last input known.
    const now = clock();
    if (lastIdle && now >= lastIdle.at) judge.tick({ now, idleSeconds: lastIdle.seconds + (now - lastIdle.at) / 1000, locked, asleep: true, windowFocused: false }, null, false, read(ports.lastInteractionAt, null));
  });
  follow('resume', () => { asleep = false; });

  const unknownNow = (): UserActivityView => { tracker.reset(); judge.reset(); looking?.abort(); looking = null; locked = lockedByAsking = false; asleep = false; return UNKNOWN_ACTIVITY; };
  const read = <T>(get: (() => T) | undefined, fallback: T): T => { try { return get ? get() : fallback; } catch { return fallback; } };
  const screenOn = () => !!ports.screen && read(() => ports.screen!.on() === true, false);
  /** Screen sharing off (or "别看", or Claude unavailable): the verdict and a look in flight go at once. */
  const dropScreen = () => { looking?.abort(); looking = null; judge.forgetScreen(); };
  const presenceContext = (): PresenceContext => {
    const at = read(ports.lastInteractionAt, null), person = read(ports.person, null), sharing = screenOn();
    if (!sharing && (judge.verdict(clock()) !== null || judge.lookInFlight())) dropScreen();
    return { switchOn: on(), lastInteractionAt: typeof at === 'number' && Number.isFinite(at) ? at : null,
      activity: on() ? tracker.view(clock()) : null, person: person === true || person === false ? person : null, screenOn: sharing };
  };
  const presence = (now = clock()): PresenceView => judge.judge(now, presenceContext());
  /** One screen look, in the background; the verdict lands in the judgment (cached), the picture is dropped right after. */
  const askLook = (now = clock()): boolean => {
    const screen = ports.screen;
    if (!screen) return false;
    const token = judge.beginLook(now, presenceContext());
    if (token === null) return false;
    const controller = new AbortController();
    looking = controller; lookStarted = now; lookToken = token; // the one-second tick aborts it after look.timeoutSec (no timer of its own)
    void (async () => {
      let verdict: ScreenLook | null = null;
      try {
        let picture: string | null = await screen.capture(controller.signal);
        if (picture && !controller.signal.aborted && screenOn()) {
          const answer = await screen.ask(picture, controller.signal);
          picture = null;
          if (!screenOn() && looking === controller) dropScreen(); // sharing went off meanwhile: no verdict, no row
          verdict = controller.signal.aborted ? null : parseScreenLook(answer);
        }
      } catch { verdict = null; }
      if (looking !== controller) return; // switched off or sharing ended meanwhile: dropped
      looking = null;
      judge.endLook(token, verdict, clock());
      try { ports.looked?.(verdict ?? 'failed'); } catch { /* The journal never changes the judgment. */ }
    })();
    return true;
  };
  const switchView = (): UserActivitySwitchView => ({ enabled: store.enabled, ...(stageAway ? { away: true as const } : {}), ...(stageGone ? { gone: true as const } : {}) });
  const noteStageAway = (away: boolean, gone = false) => {
    if (away === stageAway && gone === stageGone) return;
    stageAway = away; stageGone = gone;
    try { ports.broadcast?.(switchView()); } catch { /* A closed window misses one update. */ }
  };
  const setEnabled = (value: unknown): UserActivitySwitchView => {
    if (typeof value !== 'boolean') throw new Error('“知道你是不是在忙”的开关不正确。');
    store.set(value);
    if (value && !locked) askLocked();
    if (!value) { unknownNow(); stageAway = stageGone = false; }
    const next = switchView();
    try { ports.broadcast?.(next); } catch { /* A closed window misses one update. */ }
    return next;
  };

  return {
    store, tracker,
    /** 她的一天: whether the screen is locked / the computer asleep, as followed above; null whenever the switch is off or not yet read (then nobody may say locked or sleep). Reads nothing new. */
    powerState: (): { locked: boolean; asleep: boolean } | null => (on() ? { locked, asleep } : null),
    /** Reads the saved switch; saved off clears anything known before (belt and braces: nothing is taken before it is ready). */
    load: async () => { await store.load(); if (!store.enabled) unknownNow(); else if (!locked) askLocked(); },
    flush: () => store.flush(),
    /** The state now. Off (or not yet known): always 说不准. */
    view: (): UserActivityView => on() ? tracker.view(clock()) : UNKNOWN_ACTIVITY,
    /**
     * The existing one-second tick. Off: not one read. A pretended state (developer test command): not one read either, so a real-window
     * test never touches the real keyboard and mouse. A failed read is 说不准 and starts nothing.
     */
    tick: (now = clock()): UserActivityView => {
      lastIdle = null;
      // I-066: a screen look that takes too long is dropped here, on the existing second (failed: counted, no verdict).
      if (looking && now - lookStarted > USER_ACTIVITY_KNOBS.presence.look.timeoutSec * 1000) {
        looking.abort(); looking = null;
        judge.endLook(lookToken, null, now);
        try { ports.looked?.('failed'); } catch { /* The journal never changes the judgment. */ }
      }
      if (!on()) { noteStageAway(false); return UNKNOWN_ACTIVITY; }
      if (lockedByAsking && !tracker.pretending(now) && !judge.pretending(now)) askLocked();
      let idleSeconds: number | null = null;
      if (!tracker.pretending(now) && !judge.pretending(now)) { try { idleSeconds = ports.idleSeconds(); } catch { idleSeconds = null; } }
      let focused = false;
      try { focused = ports.windowFocused() === true; } catch { focused = false; }
      if (typeof idleSeconds === 'number' && Number.isFinite(idleSeconds) && idleSeconds >= 0 && !locked && !asleep) lastIdle = { at: now, seconds: idleSeconds };
      const sample = { now, idleSeconds, locked, asleep, windowFocused: focused };
      // Overhaul step 7: the stage's away pace: no input for two minutes, the screen locked or the computer asleep (powerMonitor only).
      noteStageAway(locked || asleep || (typeof idleSeconds === 'number' && Number.isFinite(idleSeconds) && idleSeconds >= STAGE_AWAY_IDLE_SECONDS), locked || asleep);
      // I-066: the same reading feeds 你现在方便吗 (and the local camera's "somebody in front", when it runs).
      const person = read(ports.person, null);
      judge.tick(sample, person === true || person === false ? person : null, screenOn() && read(() => ports.screen!.callInFront?.() === true, false), read(ports.lastInteractionAt, null));
      return tracker.tick(sample);
    },
    /** I-066 你现在方便吗: the one shared judgment (presence / interrupt / source). Switch off: only her recent interactions count. */
    presence,
    /** The computer's clock was moved (electron/mood/mood-clock.ts, through attachMood): how long the user is away or busy is told to her, so it stays what it was. */
    clockMoved: (by: number): void => { judge.clockMoved(by); tracker.clockMoved?.(by); lookStarted += by; if (lastIdle) lastIdle = { ...lastIdle, at: lastIdle.at + by }; },
    /** I-309: the last long stretch without the user that is over (from when to when); null whenever it is not known (the switch off, just started). */
    awayStretch: (now = clock()): AwayStretch | null => (on() ? judge.away(now) : null),
    /** I-066: the judgment wants a screen look (sharing on, unsure, within the hourly count): start one in the background. */
    askLook,
    /** I-066: screen sharing turned off (or "别看"): the verdict and a look in flight are dropped at once. */
    screenChanged: (sharing: boolean) => { if (!sharing) dropScreen(); },
    /** Developer view and tests: the looks in the past hour and the fresh verdict (a category, never a picture). */
    lookView: (now = clock()) => ({ looks: judge.looksInLastHour(now), verdict: judge.verdict(now), inFlight: judge.lookInFlight() }),
    /**
     * I-006 step 3: the seconds since the last keyboard or mouse input as of the last tick, for "the browser has been in front while you
     * were away". null whenever it is not known: switch off, locked or asleep, a failed read, a pretended state, or an old reading.
     */
    idleSeconds: (now = clock()): number | null => on() && lastIdle && now >= lastIdle.at && now - lastIdle.at <= 5_000 ? lastIdle.seconds : null,
    /** Developer test command: pretend one state for a few minutes (false: the switch is off). */
    pretend: (kind: UserActivityPretend | PresencePretend | null): boolean => {
      if (!on()) return false;
      const now = clock();
      // I-066: 假装我不在 / 回来了 / 在开会 live in the presence judgment; the busy state stops pretending meanwhile (and the reverse).
      if (kind === 'away' || kind === 'back' || kind === 'meeting') { tracker.pretend(null, now); judge.pretend(kind, now); }
      else { judge.pretend(null, now); tracker.pretend(kind, now); }
      return true;
    },
    setEnabled,
    switchView,
    register: (scopedHost: Register) => {
      scopedHost('getUserActivity', () => switchView(), false);
      // The switch: the control window only (隐私与设置); the agent channel calls the same operation.
      scopedHost('setUserActivity', (_sender, value) => setEnabled(value), true);
    },
  };
}
