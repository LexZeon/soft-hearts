import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { acceptWakeEvent, advanceFatigue, createFatigue, DEFAULT_FATIGUE_PARAMETERS, fatigueSnapshot, fatigueTerms,
  type FatigueChannels, type FatigueClock, type FatigueParameters, type FatiguePhase, type FatigueState,
  type SleepEntryBlockers, type WakeEvent } from '../../shared/mood/fatigue';
import type { FatigueRestNote, FatigueView } from '../../shared/mood/fatigue-runtime';
import { FATIGUE_TEST_F, FATIGUE_TEST_HOLD_MS, type TestFatiguePhase } from '../../shared/foundation/mood-presets';
import { fallingAsleepOn } from '../../shared/behaviors/falling-asleep';
import { makeFolder } from '../foundation/at-once';
import { UnreadableSidecar } from '../foundation/unreadable-sidecar';
import { writeMoodFile } from './mood-file';
import { SleepNight } from './sleep-night';
import type { HerMoodSource } from '../../shared/mood/reading';
import { lookAfterWake, lookHeld, lookPhase, lookWake, type SleepLook } from './sleep-look';
import { closedSpan, type LastStop } from '../../shared/foundation/app-session';
import { moveTimes } from '../../shared/foundation/mood-clock';
import { MOOD_MOMENT_KNOBS } from '../../shared/foundation/mood-moments';

export interface FatigueHostClock { monotonicMs(): number; wallMs(): number; localMinute(wallMs: number): number }
export const SYSTEM_FATIGUE_CLOCK: FatigueHostClock = {
  monotonicMs: () => performance.now(), wallMs: () => Date.now(),
  localMinute: wall => { const date = new Date(wall); return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60; },
};
interface SavedProfile { A: number; F: number; W: number; phase: FatiguePhase; wallMs: number }
/** I-078 第 2 步: a real sleep the user ended: by explicit words ("醒醒") or by touches and messages adding up; her sleep pressure then. */
export interface FatigueWoken { readonly kind: 'explicit' | 'interaction'; readonly A: number; readonly wallMs: number }
/** `wallMs`: the saved high-water mark (never goes back); `lastWall`: the wall clock at the last advance (for a long pause). */
interface LiveProfile { state: Readonly<FatigueState>; channels: FatigueChannels; baseline: FatigueChannels; wallMs: number; lastWall: number }
const idValid = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finiteWall = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 8.64e15;
const copyChannels = (v: FatigueChannels): FatigueChannels => ({ D: v.D, O: v.O, E: v.E, N: v.N, C: v.C });
// A fresh owned logical epoch can represent one bounded offline interval even
// when performance.now() is near zero. Old-process monotonic values are not read.
const LOGICAL_EPOCH_MS = 86_400_000;
const CLOSED: SleepEntryBlockers = Object.freeze({ chat: true, tts: true, manualMotion: true });

/** Character-scoped sidecar; no provider identity, timer, renderer capability or reward. */
export class FatigueHost {
  private readonly file: string;
  /** Some of the file did not read: it is copied beside itself before the first write over it. */
  private readonly aside: UnreadableSidecar;
  private readonly session = randomUUID();
  private readonly saved = new Map<string, SavedProfile>();
  private readonly live = new Map<string, LiveProfile>();
  private active = '';
  /** I-308: how she lies tonight; a small file of its own. */
  readonly nights: SleepNight;
  /** Developer test look (setTestPhase): memory only. */
  private testPhase: SleepLook | null = null;
  private blockers: SleepEntryBlockers = CLOSED;
  /** I-022: how the previous run ended (electron/app-session/), for the first return of the character it had on screen. */
  private lastStop: Readonly<{ characterId: string | null; closedMs: number; exact: boolean }> | null = null;
  private lastStopUsed = false;
  /** I-022: per character, the last time off screen counted as rest (the developer panel; memory only). */
  private readonly rests = new Map<string, FatigueRestNote>();
  private ready = false;
  /** 体验记录: told when the active character's phase changes (A, F, W and the clock and mood terms; numbers only). */
  private phaseObserver: ((change: { characterId: string; from: FatiguePhase; to: FatiguePhase; A: number; F: number; W: number; clock: number; mood: number }) => void) | null = null;
  setPhaseObserver(observer: FatigueHost['phaseObserver']): void { this.phaseObserver = observer; }
  private blockedSave = false;
  private notice = '';
  private queue: Promise<boolean> = Promise.resolve(true);
  constructor(private readonly directory: string, private readonly clock: FatigueHostClock = SYSTEM_FATIGUE_CLOCK,
    private readonly parameters: Readonly<FatigueParameters> = DEFAULT_FATIGUE_PARAMETERS) {
    this.file = path.join(directory, 'fatigue-state.json'); this.nights = new SleepNight(directory, () => clock.wallMs());
    this.aside = new UnreadableSidecar(this.file);
  }
  private now(): FatigueClock {
    const monotonic = this.clock.monotonicMs(), wall = this.clock.wallMs();
    if (!Number.isFinite(monotonic) || monotonic < 0 || !finiteWall(wall)) throw new Error('疲倦时钟不正确。');
    return { monotonicMs: LOGICAL_EPOCH_MS + monotonic, localMinute: this.clock.localMinute(wall) };
  }
  async load(): Promise<void> {
    await this.nights.load();
    const pending = new Map<string, SavedProfile>();
    try {
      const info = await stat(this.file);
      if (info.size > 262144) throw new Error('Fatigue sidecar too large');
      const value: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (!object(value) || value.version !== 1 || !Array.isArray(value.profiles)) throw new Error('Invalid fatigue store');
      let lost = Object.keys(value).length !== 2;
      for (const row of value.profiles) {
        const saved = object(row) && idValid(row.characterId) && !pending.has(row.characterId) ? this.readRow(row) : null;
        if (saved) pending.set((row as { characterId: string }).characterId, saved);
        lost ||= !saved || Object.keys(row as object).length !== 6;
      }
      this.saved.clear(); for (const [id, value] of pending) this.saved.set(id, value);
      if (lost) this.aside.owe(); else this.aside.clear();
      this.blockedSave = false; this.notice = '';
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      this.blockedSave = true;
      this.notice = '疲倦状态无法读取，原 fatigue-state.json 已保留；本次疲倦更改仅留在内存。';
    }
  }
  /** One character's row. A number past its range is the nearest inside it (mood-saved.ts has the rule); one that cannot be read is null, and costs only her. */
  private readRow(row: Record<string, unknown>): SavedProfile | null {
    const { A, F, W, wallMs, phase } = row, number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    if (!number(A) || !number(F) || !number(W) || !number(wallMs)) return null;
    const inside = (v: number, high = 1) => Math.min(high, Math.max(0, v));
    try {
      const restored = createFatigue(this.now(), { A: inside(A), F: inside(F), W: inside(W, this.parameters.maxW), phase: (phase ?? '') as FatiguePhase }, this.parameters);
      return { A: restored.A, F: restored.F, W: restored.W, phase: restored.phase, wallMs: inside(wallMs, this.clock.wallMs()) }; // from "later": just now, or no rest of hers counts until then
    } catch { return null; }
  }
  activate(id: string, channels: FatigueChannels, baseline: FatigueChannels): FatigueView {
    if (!idValid(id)) throw new Error('疲倦角色编号不正确。');
    const clock = this.now(), wall = this.clock.wallMs();
    let profile = this.live.get(id);
    if (!profile) {
      if (new Set([...this.saved.keys(), ...this.live.keys(), id]).size > 128) throw new Error('疲倦角色存档已达到上限。');
      const saved = this.saved.get(id);
      // I-022: how long she was off screen, counted as rest. The first character back after a start, when the previous run had
      // her on screen, gets the app's closed time (the same number as the journal's 应用启动 line); otherwise her own last save.
      let stop: { readonly closedMs: number; readonly exact: boolean } | null = null;
      if (this.lastStop && !this.lastStopUsed) { this.lastStopUsed = true; if (saved && this.lastStop.characterId === id) stop = this.lastStop; }
      const since = saved ? closedSpan(saved.wallMs, wall).ms : 0;
      // An estimated stop is "at most": she was awake on screen at her own last save, so the rest is never longer than since then.
      const closedMs = !stop ? since : !saved ? 0 : stop.exact ? stop.closedMs : Math.min(stop.closedMs, since);
      const counted = Math.min(this.parameters.maxOfflineMs, closedMs);
      // The rest starts at the local time she left (not now's), so the night part of it is the night.
      let state = createFatigue({ monotonicMs: clock.monotonicMs - counted, localMinute: this.clock.localMinute(wall - counted) }, saved, this.parameters);
      const before = state;
      state = advanceFatigue(state, { clock, channels, baseline, blockers: this.blockers, mode: 'offline' }, this.parameters);
      this.noteRetreat(id, before.phase, state.phase); // the offline clamp under a blocker counts as held back too (c602)
      if (saved && closedMs > 0) this.noteRest(id, stop ? 'closed' : 'away', closedMs, counted, stop ? stop.exact : true, before, state, wall);
      profile = { state, channels: copyChannels(channels), baseline: copyChannels(baseline), wallMs: Math.max(saved?.wallMs ?? 0, wall), lastWall: wall };
      this.live.set(id, profile); this.saved.delete(id);
    } else {
      const before = profile.state, mode = this.active === id ? 'active' : 'offline';
      profile.state = advanceFatigue(profile.state, { clock, channels, baseline, blockers: this.blockers, mode }, this.parameters);
      // Back from another character: the time with the other one was rest for her.
      const away = Math.max(0, clock.monotonicMs - before.monotonicMs);
      this.noteRetreat(id, before.phase, profile.state.phase);
      if (mode === 'offline' && away > 0) this.noteRest(id, 'away', away, Math.min(this.parameters.maxOfflineMs, away), true, before, profile.state, wall);
      profile.channels = copyChannels(channels); profile.baseline = copyChannels(baseline); profile.wallMs = Math.max(profile.wallMs, wall); profile.lastWall = wall;
    }
    this.active = id;
    return this.view(id)!;
  }
  update(id: string, channels: FatigueChannels, baseline: FatigueChannels): FatigueView | undefined {
    const profile = this.live.get(id);
    if (!profile || id !== this.active) return undefined;
    const clock = this.now(), wall = this.clock.wallMs();
    // I-022: a long pause while the app stays open (the computer asleep, the process frozen): both clocks moved on by more than an
    // active gap. The shorter of the two counts as time off screen. A changed system clock moves only the wall one, so it never
    // counts; a wall clock that went back is no pause at all.
    const monoGap = clock.monotonicMs - profile.state.monotonicMs, wallGap = wall - profile.lastWall;
    if (monoGap > this.parameters.maxActiveGapMs && wallGap > this.parameters.maxActiveGapMs) {
      const away = Math.min(monoGap, wallGap), before = profile.state;
      profile.state = advanceFatigue(profile.state, { clock: { monotonicMs: before.monotonicMs + away, localMinute: clock.localMinute }, channels, baseline,
        blockers: this.blockers, mode: 'offline' }, this.parameters);
      this.noteRetreat(id, before.phase, profile.state.phase);
      this.noteRest(id, 'paused', away, Math.min(this.parameters.maxOfflineMs, away), true, before, profile.state, wall);
    }
    const phaseBefore = profile.state.phase;
    profile.state = advanceFatigue(profile.state, { clock, channels, baseline, blockers: this.blockers, mode: 'active' }, this.parameters);
    this.noteRetreat(id, phaseBefore, profile.state.phase);
    if (this.phaseObserver && profile.state.phase !== phaseBefore) {
      try {
        const s = profile.state, terms = fatigueTerms(s, { clock, channels, baseline, blockers: this.blockers, mode: 'active' }, this.parameters);
        this.phaseObserver({ characterId: id, from: phaseBefore, to: s.phase, A: s.A, F: s.F, W: s.W, ...terms });
      } catch { /* Keeping a record never changes her rest. */ }
    }
    profile.channels = copyChannels(channels); profile.baseline = copyChannels(baseline); profile.wallMs = Math.max(profile.wallMs, wall); profile.lastWall = wall;
    return this.view(id);
  }
  /**
   * I-022: how the previous run ended (electron/app-session/ begin(), before the first character wakes). Only `closedMs` and
   * whether it is exact are used, for the character that run had on screen, once.
   */
  setLastStop(value: Pick<LastStop, 'characterId' | 'closedMs' | 'exact'> | null): void {
    if (value === null) { this.lastStop = null; return; }
    if (!object(value) || !(value.characterId === null || idValid(value.characterId)) || typeof value.exact !== 'boolean'
      || typeof value.closedMs !== 'number' || !Number.isFinite(value.closedMs) || value.closedMs < 0) return;
    this.lastStop = Object.freeze({ characterId: value.characterId, closedMs: value.closedMs, exact: value.exact });
  }
  /** I-022: the last time off screen counted as rest for this character (the developer panel shows it; memory only). */
  restNote(id = this.active): FatigueRestNote | undefined { return this.rests.get(id); }
  private noteRest(id: string, kind: FatigueRestNote['kind'], awayMs: number, countedMs: number, exact: boolean,
    before: Readonly<FatigueState>, after: Readonly<FatigueState>, wall: number): void {
    this.rests.set(id, Object.freeze({ kind, at: wall, awayMs, countedMs, exact, before: Object.freeze({ A: before.A, F: before.F }),
      after: Object.freeze({ A: after.A, F: after.F }) }));
  }
  /** The clock was moved (mood-clock.ts): the wall times kept here come along, so her next rest is as long as it was. Her sleep itself runs on the other clock. */
  clockMoved(by: number): void {
    for (const saved of this.saved.values()) moveTimes(by, saved, 'wallMs');
    for (const live of this.live.values()) moveTimes(by, live, 'wallMs', 'lastWall');
    for (const [id, woken] of this.woken) this.woken.set(id, Object.freeze({ ...woken, wallMs: woken.wallMs + by }));
  }
  /** Internal host activity, never a MoodInput or a new renderer approval path. */
  setBlockers(value: SleepEntryBlockers): void {
    if (!object(value) || Object.keys(value).length !== 3 || ['chat', 'tts', 'manualMotion'].some(key => typeof value[key] !== 'boolean'))
      throw new Error('疲倦活动状态不正确。');
    this.blockers = Object.freeze({ chat: value.chat, tts: value.tts, manualMotion: value.manualMotion }); this.ready = true;
  }
  accept(id: string, kind: WakeEvent['kind'], acceptedId: string): FatigueView | undefined {
    return this.acceptWake(id, kind, acceptedId)?.view;
  }
  /**
   * accept() and what it did (I-078 第 2 步): whether this event counted (an id already accepted, a stale or too-quick one does
   * not), and her real phase before and after. A real sleep the user ended (asleep or micro-awake → awake) is remembered as
   * "woken" (explicit words, or touches and messages adding up) with her sleep pressure then, for the waking mood and the reply.
   */
  acceptWake(id: string, kind: WakeEvent['kind'], acceptedId: string): { view: FatigueView; accepted: boolean; from: FatiguePhase; to: FatiguePhase } | undefined {
    const profile = this.live.get(id);
    if (!profile || this.active !== id || typeof acceptedId !== 'string' || !acceptedId || acceptedId.length > 512) return undefined;
    this.update(id, profile.channels, profile.baseline);
    const eventId = `${this.session}:${createHash('sha256').update(JSON.stringify([id, kind, acceptedId])).digest('hex')}`;
    const before = profile.state;
    profile.state = acceptWakeEvent(profile.state, { id: eventId, kind, acceptedAtMonotonicMs: profile.state.monotonicMs }, this.parameters);
    const accepted = profile.state !== before, from = before.phase, to = profile.state.phase;
    if (accepted && (from === 'asleep' || from === 'micro-awake') && to === 'awake')
      this.woken.set(id, Object.freeze({ kind: kind === 'explicit-wake' ? 'explicit' as const : 'interaction' as const, A: profile.state.A, wallMs: this.clock.wallMs() }));
    // A pat or a message wakes a test sleep too (the look ends; the model's own state was never changed). I-078 step 4 on: it stirs her first.
    if (this.testPhase?.id === id && (accepted || !fallingAsleepOn())) this.testPhase = lookAfterWake(this.testPhase, this.clock.monotonicMs(), kind, fallingAsleepOn());
    return { view: this.view(id)!, accepted, from, to };
  }
  /**
   * She was falling asleep and something busy (a voice starting, a reply waiting) sent her back to drowsy: that drowsy is "about to
   * sleep, held back", not an ordinary one, so "醒醒" still wakes her (the words arrive after the busy edge has already moved her
   * phase). Memory only; dropped as soon as she is in any phase other than drowsy.
   */
  private readonly retreated = new Set<string>();
  private noteRetreat(id: string, from: FatiguePhase, to: FatiguePhase): void {
    if (to !== 'drowsy') this.retreated.delete(id);
    else if (from === 'falling-asleep' && (this.blockers.chat || this.blockers.tts || this.blockers.manualMotion)) this.retreated.add(id);
  }
  /** I-078 第 2 步: the last real sleep the user ended, per character (memory only); dropped when she sleeps again. */
  private readonly woken = new Map<string, FatigueWoken>();
  /**
   * The user woke her from a real sleep within `withinMs` (the reply's "刚被叫醒，还有点迷糊"); undefined otherwise. Her own natural
   * waking is never "woken".
   */
  recentlyWoken(id = this.active, withinMs = 180_000): FatigueWoken | undefined {
    const woken = this.woken.get(id), now = this.clock.wallMs();
    return woken && now >= woken.wallMs && now - woken.wallMs <= withinMs ? woken : undefined;
  }
  /**
   * How tired she is, for every line that says it: her phase, or that the user woke her a moment ago ('woken-groggy': before she had slept
   * enough). Awake alone would deny the "没睡够、还有点迷糊" her state line says in the same turn.
   */
  tiredNow(id = this.active, restedA: number = MOOD_MOMENT_KNOBS.restedA): FatiguePhase | 'woken' | 'woken-groggy' | undefined {
    const phase = this.view(id)?.phase, woken = phase === 'awake' ? this.recentlyWoken(id) : undefined;
    return !woken ? phase : woken.A > restedA ? 'woken-groggy' : 'woken';
  }
  /**
   * Developer test command ("测试：困了", electron/safety/test-commands/): for FATIGUE_TEST_HOLD_MS the view of the active character
   * shows (light-)drowsy. Only the view: the sleep model's own state is untouched and the temporary look is never saved.
   * `null` cancels it. False: not the active character.
   */
  setTestPhase(id: string, phase: TestFatiguePhase | null): boolean {
    if (phase === null) { this.testPhase = null; return true; }
    if (!this.live.has(id) || id !== this.active || !(phase in FATIGUE_TEST_F)) return false;
    const since = this.clock.monotonicMs();
    this.testPhase = { id, phase, since, until: since + FATIGUE_TEST_HOLD_MS };
    return true;
  }
  /** "醒醒" while she only looks asleep (the test look): the look ends, as a real sleep would. */
  wakeLook(id: string): void { if (this.testPhase?.id === id) this.testPhase = lookAfterWake(this.testPhase, this.clock.monotonicMs(), 'explicit-wake', false); }
  /** The view with tonight's way to sleep in it (I-308, sleep-night.ts); her own phase decides, not a test look. Off: `view` itself. */
  nightView(id: string, her: HerMoodSource): FatigueView | undefined { return this.nights.on(this.view(id), id, her, this.live.get(id)?.state.phase); }
  /** 心情第二批 (electron/mood/mood-moments.ts): her own sleep phase and its age, never the developer's test look. */
  realPhase(id = this.active): { phase: FatiguePhase; phaseAgeMs: number; woken?: FatigueWoken; heldBack?: true } | undefined {
    const state = this.live.get(id)?.state;
    if (!state) return undefined;
    // I-078 第 2 步: asleep again, so the last waking is over.
    if (state.phase === 'asleep') this.woken.delete(id);
    const woken = state.phase === 'awake' ? this.woken.get(id) : undefined;
    return { phase: state.phase, phaseAgeMs: state.phaseAgeMs, ...(woken ? { woken } : {}), ...(state.phase === 'drowsy' && this.retreated.has(id) ? { heldBack: true as const } : {}) };
  }
  view(id = this.active): FatigueView | undefined {
    const profile = this.live.get(id);
    if (!profile) return undefined;
    const base = fatigueSnapshot(profile.state);
    let test = this.testPhase;
    if (test && (test.id !== id || this.clock.monotonicMs() >= test.until)) { if (test.id === id) this.testPhase = null; test = null; }
    if (test) test = this.testPhase = lookHeld(test, this.clock.monotonicMs(), this.ready && (this.blockers.chat || this.blockers.tts));
    // "测试：睡着了" (asleep) looks asleep: eyes closed, the sleep pose, no gaze; the others only look sleepy.
    const phase = test ? lookPhase(test, this.clock.monotonicMs()) : base.phase, asleep = phase === 'asleep' || phase === 'micro-awake';
    const snapshot = test ? Object.freeze({ ...base, phase, ...(test && phase === 'micro-awake' ? { W: lookWake(test) } : {}), F: FATIGUE_TEST_F[test.phase], fatigueIntensity: FATIGUE_TEST_F[test.phase],
      A: Math.max(base.A, FATIGUE_TEST_F[test.phase]), // I-306: her body reads A (sleepyOf), so the look must reach it too
      sleeping: asleep, gazeAllowed: !asleep }) : base;
    return Object.freeze({ ...snapshot, sleepEntryReady: this.ready, ...(this.notice ? { storageError: this.notice } : {}) });
  }
  /** Called by the existing mood save queue. There is no second periodic timer. */
  async flush(): Promise<boolean> { const [saved] = await Promise.all([this.save(), this.nights.flush()]); return saved; }
  private save(): Promise<boolean> {
    if (this.blockedSave) return Promise.resolve(false);
    const profiles = new Map(this.saved);
    for (const [id, p] of this.live) profiles.set(id, { A: p.state.A, F: p.state.F, W: p.state.W, phase: p.state.phase, wallMs: p.wallMs });
    const data = JSON.stringify({ version: 1, profiles: [...profiles].map(([characterId, value]) => ({ characterId, ...value })) });
    const operation = async (): Promise<boolean> => {
      try {
        await makeFolder(this.directory);
        await this.aside.keep();
        await writeMoodFile(this.file, data);
        this.notice = ''; return true;
      } catch { this.notice = '疲倦状态保存失败，本次更改仅留在内存。'; return false; }
    };
    this.queue = this.queue.then(operation, operation); return this.queue;
  }
}
