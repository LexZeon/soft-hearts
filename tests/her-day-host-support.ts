// Shared fixtures for the her-day host tests (I-287 step 1b): a host on a temporary folder with every outside thing a fake that a test can move:
// the clock, 「允许记录」, which character is shown, whether she is on screen, lock / sleep, her own-life log, how the last run ended.
import { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import type { HerLifeLogEntry } from '../shared/stage';
import { localCalendar } from '../electron/memory/her-day/calendar';
import type { HerDayCard, HerDayJournalLine } from '../electron/memory/her-day/core';
import type { HerDayHost } from '../electron/memory/her-day/host';
import { createHerDay } from '../electron/memory/her-day/wiring';
import { at as localAt, HOUR, MIN } from './her-day-support';

export { HOUR, MIN };
/** UTC+8 all year (the pure tests' calendar): a day is 24 hours. */
export const zone8 = localCalendar(() => 480);
export const FIRST = 'first-card-00000001';
export const SECOND = 'second-card-0000002';
export const stamp = (date: string, hhmm = '00:00') => localAt(date, hhmm);

export interface World {
  dir: string;
  host: HerDayHost;
  /** The fakes: change them and tick. */
  state: {
    now: number; recording: boolean | null; current: string | null; exists: Set<string>; onScreen: boolean; power: { locked: boolean; asleep: boolean } | null;
    life: HerLifeLogEntry[]; lastStop: LastStop | null; card: HerDayCard; note: (text: string) => boolean; journal: HerDayJournalLine[];
    /** Her own-life log per character, when a test needs them apart (otherwise `life` for everyone). */
    lifeBy: Record<string, HerLifeLogEntry[]>;
    /** The switch's own record of the user's last choice of 「允许记录」 and when it was made (recording.json), or null. */
    choice: { on: boolean; at: number | null } | null;
  };
  /** Moves the clock and ticks once. */
  tickAt(now: number): void;
  files(): string[];
  read(file: string): string;
  cleanup(): void;
}

/** These knobs with the clock-stood-still check lifted: a test's ticks are samples of a clock that ran in between (makeWorld clockStalls). */
export const withoutStalls = (knobs: HerDayKnobs): HerDayKnobs => ({ ...knobs, live: { ...knobs.live, stallSeconds: Number.POSITIVE_INFINITY } });

export function makeWorld(options: { start?: number; atomic?: Parameters<typeof createHerDay>[1]['atomic']; directory?: string; calendar?: ReturnType<typeof localCalendar>; knobs?: HerDayKnobs;
  /** Wraps 「允许记录」 the way the app's wiring does (liveRecording): for the master-switch tests. */
  gate?: (recording: () => boolean | null) => () => boolean | null;
  /**
   * The app ticks every second; a test ticks only at the moments it cares about, and by default its ticks are samples of a clock that ran in between
   * (knobs.live.stallSeconds is lifted). True: the ticks are the app's own and a long step between two of them is the clock standing still (step 1j).
   */
  clockStalls?: boolean } = {}): World {
  const dir = options.directory ?? mkdtempSync(path.join(os.tmpdir(), 'her-day-host-'));
  const state: World['state'] = {
    now: options.start ?? stamp('2026-12-10', '09:00'), recording: true, current: FIRST, exists: new Set([FIRST, SECOND]), onScreen: true, power: null, life: [], lastStop: null,
    card: { language: 'zh-CN', bannedPhrases: [], text: '一个普通的角色。' }, note: () => false, journal: [], lifeBy: {}, choice: null,
  };
  const host = createHerDay(dir, {
    recording: options.gate ? options.gate(() => state.recording) : () => state.recording,
    recordingChoice: () => state.choice,
    currentCharacter: () => state.current,
    characters: () => [...state.exists],
    characterExists: id => state.exists.has(id),
    herOnScreen: () => state.onScreen,
    power: () => state.power,
    lifeLog: id => state.lifeBy[id] ?? state.life,
    lastStop: () => state.lastStop,
    card: id => (state.exists.has(id) ? state.card : null),
    looksLikeNote: text => state.note(text),
    journal: line => { state.journal.push(line); },
    now: () => state.now,
    calendar: options.calendar ?? zone8,
    knobs: options.clockStalls ? options.knobs ?? HER_DAY_KNOBS : withoutStalls(options.knobs ?? HER_DAY_KNOBS),
    flushMs: 0,
    maintainMs: 30 * MIN,
    atomic: options.atomic,
  });
  const folder = path.join(dir, 'her-day');
  return {
    dir, host, state,
    tickAt(now) { state.now = now; host.tick(); },
    files: () => (existsSync(folder) ? readdirSync(folder).sort() : []),
    read: file => readFileSync(path.join(folder, file), 'utf8'),
    cleanup: () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* a temporary folder */ } },
  };
}

/** The user flips 「允许记录」 at `at` (the switch remembers the choice and its time, as recording.json does) and the clock ticks there. */
export function flip(world: World, on: boolean, at: number): void {
  world.state.recording = on; world.state.choice = { on, at };
  world.tickAt(at);
}

/** Waits until what the host started in the background has been written. */
export async function settle(world: World): Promise<void> { await world.host.flush(); }
