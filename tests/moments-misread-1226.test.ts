/**
 * Moments that were recognised wrongly or lost (read-only audit 2026-12-26, second part): a night the user slept through told as a late one, her own
 * alarm for "out of the full-screen program" lost, the half hour of quiet counted for a greeting nobody heard, a loading screen that was gone told
 * as stuck, and the user's reminder kept back during a film because no key was touched. Made-up lines and pictures only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eveningMinute, eveningNightKey } from '../shared/behaviors/moments/bedtime';
import { screenMoment } from '../shared/behaviors/moments/recognise';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { OpeningHost } from '../electron/brain/opening-host';
import { FixedOpeningChoice } from '../shared/behaviors/opening-choice/fake';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot, type MoodCue } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';
import { PresenceJudge } from '../shared/behaviors/user-activity/presence';
import type { PresenceView } from '../shared/senses';
import { WatchSession } from '../electron/senses/watch-notes/session';
import { WatchNotesStore } from '../electron/senses/watch-notes/store';
import { ScreenshotCache } from '../electron/senses/watch-notes/screenshots';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-misread-')); temps.push(dir); return dir; };
const SEC = 1_000, MIN = 60_000;
const local = (d: number, h: number, mi = 0) => new Date(2026, 10, d, h, mi).getTime();
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };

async function rig(now: number, extra: Partial<MomentHostPorts> = {}, dir = temp()) {
  const state = { now, idle: 5, typing: false, presence: null as PresenceView | null, lastInteractionAt: now - 9 * 60 * MIN, unbound: null as { unbound: boolean; fullscreen: boolean } | null };
  const cues: string[] = [], asks: string[] = [], journal: MomentJournalRow[] = [];
  let serial = 0;
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'), async () => {});
  const alarms = new HerAlarms({ store, characterId: () => 'gene', clock: () => state.now, on: () => true });
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => 'gene', localMinute: minuteOf, enabled: () => true, typing: () => state.typing,
    call: () => false, asleep: () => false, visible: () => true, presence: () => state.presence, idleSeconds: () => state.idle, lastInteractionAt: () => state.lastInteractionAt,
    nightKey: n => eveningNightKey(n, minuteOf(n)), restUsed: () => false, state: new MomentStateStore(() => path.join(dir, 'moments-state.json')), reminders: store, alarms,
    unbound: () => state.unbound,
    askSpeech: mode => { asks.push(mode); const cue = { id: `cue${asks.length}`, kind: 'speech' }; const claim = host.claims(cue); if (claim) { cues.push(cue.id); claim.put('inner'); } return true; },
    journal: row => { journal.push(row); }, ...extra,
  };
  const host = new MomentHost(ports);
  await ports.state.load(); await store.load();
  return { host, ports, state, alarms, store, cues, asks, journal, dir };
}
type Rig = Awaited<ReturnType<typeof rig>>;
/** Seven evenings that ended at 23:30, and nothing of the last one yet. */
const evenings = (r: Rig, minute = 23 * 60 + 30) => { for (let d = 14; d < 21; d++) r.ports.state.noteActive(`2026-11-${d}`, minute); };
/** At the computer from one minute to another, a look every minute. */
const at = (r: Rig, from: number, to: number) => { for (r.state.now = from; r.state.now <= to; r.state.now += MIN) r.ports.state.noteActive(eveningNightKey(r.state.now, minuteOf(r.state.now)), minuteOf(r.state.now)); };

// ---------------------------------------------------------------- night-1

test('awake at 03:00 for a moment after going to bed at 23:30: no late night, and in the morning nothing about a late one', async () => {
  const r = await rig(local(21, 21)); evenings(r);
  at(r, local(21, 21), local(21, 23, 30));
  r.state.now = local(22, 3); r.host.tick();
  assert.equal(r.host.view(), null, 'not told that they are still up');
  assert.equal(r.ports.state.bedNights()['2026-11-21'], eveningMinute(23 * 60 + 30));
  assert.equal(r.ports.state.used('late-night', '2026-11-21'), false);
  r.state.now = local(22, 9); r.state.lastInteractionAt = local(22, 3); r.host.tick();
  assert.equal(r.host.view()?.kind, 'first-today');
  assert.doesNotMatch(r.host.promptLine('gene'), /晚睡/u);
});

test('up at 05:30 every day: not told as a late night, and the usual bedtime stays the evening one', async () => {
  const r = await rig(local(14, 21));
  for (let d = 14; d < 21; d++) { at(r, local(d, 21), local(d, 23)); at(r, local(d + 1, 5, 20), local(d + 1, 5, 40)); }
  assert.equal(r.ports.state.bedNights()['2026-11-20'], eveningMinute(23 * 60));
  at(r, local(21, 21), local(21, 23));
  r.state.now = local(22, 5, 30); r.host.tick();
  assert.equal(r.host.view()?.kind, 'first-today');
  assert.doesNotMatch(r.host.promptLine('gene'), /晚睡/u);
  // An evening without the computer: the early morning is not that evening either.
  const none = await rig(local(22, 5, 30)); evenings(none); none.host.tick();
  assert.equal(none.host.view()?.kind, 'first-today');
  assert.doesNotMatch(none.host.promptLine('gene'), /晚睡/u);
  assert.equal(none.ports.state.bedNights()['2026-11-21'], undefined);
});

test('really up until 03:30: the late night is seen, and the next morning says so once they have slept', async () => {
  const r = await rig(local(21, 21)); evenings(r);
  at(r, local(21, 21), local(22, 0, 14));
  r.state.now = local(22, 0, 15); r.host.tick();
  assert.equal(r.host.view()?.kind, 'late-night');
  r.host.done('cue1', true);
  at(r, local(22, 0, 16), local(22, 3, 30));
  assert.equal(r.ports.state.bedNights()['2026-11-21'], eveningMinute(3 * 60 + 30));
  r.state.now = local(22, 11); r.host.tick();
  assert.match(r.host.promptLine('gene'), /昨晚比平时晚睡/u);
});

test('still up at five in the morning is not "went to bed late last night": they have not slept yet', async () => {
  const r = await rig(local(21, 21)); evenings(r); r.ports.state.remember('late-night', '2026-11-21');
  at(r, local(21, 21), local(22, 5));
  r.state.now = local(22, 5, 1); r.host.tick();
  assert.equal(r.host.view()?.kind, 'first-today');
  assert.doesNotMatch(r.host.promptLine('gene'), /晚睡/u);
});

test('an evening out is still an evening: gone from 20:05 to 23:40, then up until 01:30', async () => {
  const r = await rig(local(21, 20)); evenings(r);
  at(r, local(21, 20), local(21, 20, 5)); at(r, local(21, 23, 40), local(22, 1, 30));
  assert.equal(r.ports.state.bedNights()['2026-11-21'], eveningMinute(90));
  // Someone who goes to bed at 21:30 and is up for a moment at 01:00 has slept, though it is not two yet.
  const early = await rig(local(21, 20)); evenings(early, 21 * 60 + 30);
  at(early, local(21, 20), local(21, 21, 20)); at(early, local(22, 1), local(22, 1, 5));
  assert.equal(early.ports.state.bedNights()['2026-11-21'], eveningMinute(21 * 60 + 20));
});

// ---------------------------------------------------------------- fullscreen-1 and -2

const out = (r: Rig, minutes = 5) => { r.state.unbound = { unbound: true, fullscreen: true }; r.host.tick(); r.state.now += minutes * MIN; r.state.unbound = { unbound: true, fullscreen: false }; r.host.tick(); };
const noted = (r: Rig) => r.alarms.takeMarkers(['alarm|on=fullscreen-back|note=问问打得怎么样']);
const daytime = async (extra: Partial<MomentHostPorts> = {}) => { const r = await rig(local(22, 14), extra); r.state.lastInteractionAt = r.state.now; return r; };

test('her alarm for "out of the full-screen program" wakes during the greeting\'s half hour too', async () => {
  const r = await daytime();
  out(r);
  assert.equal(r.host.view()?.kind, 'fullscreen-back'); r.host.done('cue1', true);
  assert.ok(noted(r));
  r.state.now += 5 * MIN; out(r);
  assert.deepEqual(r.journal.at(-1), { characterId: 'gene', kind: 'fullscreen-back', outcome: 'skipped', why: 'cooldown' });
  r.state.now += SEC; r.host.tick();
  assert.equal(r.host.view()?.kind, 'her-alarm');
  assert.match(r.host.promptLine('gene'), /问问打得怎么样/u);
});

test('and when something else was in her hand at that second', async () => {
  const r = await daytime();
  assert.ok(noted(r));
  r.host.chatTurn('三分钟后提醒我喝水');
  r.state.unbound = { unbound: true, fullscreen: true }; r.host.tick();
  r.state.now += 5 * MIN; r.state.typing = true; r.host.tick();
  assert.equal(r.host.view()?.kind, 'reminder');
  r.state.now += SEC; r.state.unbound = { unbound: true, fullscreen: false }; r.host.tick();
  r.state.now += 20 * SEC; r.state.typing = false; r.host.tick(); r.host.done('cue1', true);
  r.state.now += SEC; r.host.tick();
  assert.equal(r.host.view()?.kind, 'her-alarm');
  // Somebody else at the computer came out of it: that is not the user.
  const other = await daytime({ visitor: () => true });
  assert.ok(noted(other)); out(other);
  assert.equal(other.alarms.due('gene', other.state.now + MIN), null);
});

test('once per time out: the greeting first, then the alarm, never the alarm twice', async () => {
  const r = await daytime();
  assert.ok(noted(r)); out(r);
  assert.equal(r.host.view()?.kind, 'fullscreen-back'); r.host.done('cue1', true);
  r.state.now += SEC; r.host.tick();
  assert.equal(r.host.view()?.kind, 'her-alarm'); r.host.done('cue2', true);
  for (let i = 0; i < 60; i++) { r.state.now += 15 * SEC; r.host.tick(); }
  assert.equal(r.cues.length, 2);
});

test('a greeting that never reached her does not start the half hour; one that did, or that her budget turned down, does', async () => {
  const r = await daytime();
  r.state.typing = true; out(r);
  r.state.now += 10 * SEC; r.state.unbound = { unbound: true, fullscreen: true }; r.host.tick();
  assert.deepEqual(r.journal.at(-1), { characterId: 'gene', kind: 'fullscreen-back', outcome: 'skipped', why: 'switch' });
  r.state.typing = false; r.state.now += 20 * MIN; r.state.unbound = { unbound: true, fullscreen: false }; r.host.tick();
  assert.equal(r.host.view()?.kind, 'fullscreen-back');
  assert.match(r.host.promptLine('gene'), /约 20 分钟/u);
  r.host.done('cue1', true);
  r.state.now += 5 * MIN; out(r);
  assert.equal(r.cues.length, 1, 'she said it ten minutes ago');
  const budget = await daytime({ askSpeech: () => { const claim = budget.host.claims({ id: 'b', kind: 'speech' }); budget.asks.push('capped'); claim?.put('budget'); return true; } });
  out(budget); budget.state.now += 5 * MIN; out(budget);
  assert.equal(budget.asks.length, 1, 'turned down once: not rolled again at every time out');
});

test('offered and then cut by the user\'s typing, or never answered: no half hour; her own silence still starts it', async () => {
  for (const [name, fail] of [['cut', (r: Rig) => r.host.done('cue1', false, undefined, true)], ['never answered', (r: Rig) => { r.state.now += 2 * MIN; r.host.tick(); }]] as const) {
    const r = await daytime();
    out(r); fail(r);
    r.state.now += 20 * MIN; out(r);
    assert.equal(r.host.view()?.kind, 'fullscreen-back', name);
    assert.equal(r.cues.length, 2, name);
  }
  const quiet = await daytime();
  out(quiet); quiet.host.silent('cue1'); quiet.host.done('cue1', false);
  quiet.state.now += 5 * MIN; out(quiet);
  assert.equal(quiet.cues.length, 1, 'she chose to say nothing ten minutes ago');
});

test('what was on the screen in an earlier full-screen program is not told of the next one', async () => {
  let seen: { event: 'game-over'; at: number; describedAt: number } | null = null;
  const r = await daytime({ watching: () => true, screen: () => seen });
  r.state.typing = true; r.host.chatTurn('三分钟后提醒我喝水');
  r.state.unbound = { unbound: true, fullscreen: true }; r.host.tick();
  r.state.now += 4 * MIN; r.host.tick(); // the reminder has the slot, so what is on the screen is only noticed
  seen = { event: 'game-over', at: r.state.now, describedAt: r.state.now }; r.host.tick();
  r.state.now += 2 * MIN; r.state.unbound = { unbound: true, fullscreen: false }; r.host.tick();
  r.state.now += 20 * SEC; r.state.typing = false; r.host.tick(); r.host.done('cue1', true);
  r.state.now += 20 * MIN; out(r);
  assert.equal(r.host.view()?.kind, 'fullscreen-back');
  assert.doesNotMatch(r.host.promptLine('gene'), /输了/u);
});

// ---------------------------------------------------------------- film-2

function session() {
  const dir = temp(), w = { now: local(22, 14), thumb: new Uint8Array(576).fill(10), fail: false, shown: true, asked: 0 };
  const watch = new WatchSession({ now: () => w.now, characterId: () => 'gene', conditions: () => ({ watch: true, screen: true }),
    capture: async () => w.shown ? 'data:image/jpeg;base64,X' : null, prepare: url => ({ thumb: Uint8Array.from(w.thumb), picture: url }),
    describe: async () => { w.asked++; if (w.fail) throw new Error('no answer'); return JSON.stringify({ description: '一个转圈的加载图标', keywords: [], event: 'loading' }); }, summarize: async () => '',
    notes: new WatchNotesStore(dir), screenshots: new ScreenshotCache(dir, () => w.now) });
  const run = async (seconds: number, draw: (i: number) => void = () => {}) => { for (let i = 0; i < seconds / 10; i++) { draw(i); w.now += 10 * SEC; await watch.tick(); await watch.settled(); } };
  return { watch, w, run, stuck: () => screenMoment(watch.screenEvent('gene'), w.now) };
}
/** `share` of the picture drawn in another grey, somewhere else each time (a spinner turning). */
const spinner = (thumb: Uint8Array, share: number, i: number) => { thumb.fill(10); for (let n = 0; n < thumb.length * share; n++) thumb[(i * 37 + n) % thumb.length] = 200; };

test('a loading screen that stays is stuck, its spinner turning or not', async () => {
  const s = session();
  await s.run(110, i => spinner(s.w.thumb, 0.03, i));
  assert.equal(s.w.asked, 1);
  assert.equal(s.stuck()?.event, 'stuck');
});

test('a loading screen that is gone is not stuck, though nothing described the next picture', async () => {
  // The game goes on and the look at it fails (or the hour's looks are used up).
  const failed = session(); await failed.run(10); failed.w.fail = true;
  await failed.run(100, () => failed.w.thumb.fill(200));
  assert.equal(failed.stuck(), null);
  // From a dark loading screen to a dark scene: too small a change to look again, and another picture all the same.
  const dark = session(); await dark.run(10);
  await dark.run(100, () => { dark.w.thumb.fill(10); dark.w.thumb.fill(120, 0, 100); });
  assert.equal(dark.w.asked, 1);
  assert.equal(dark.stuck(), null);
  // Loaded, played, and loading again: it did not turn all that time.
  const again = session(); await again.run(10);
  await again.run(100, i => { again.w.thumb.fill(10); if (i === 4) again.w.thumb.fill(120, 0, 100); });
  assert.equal(again.stuck(), null);
  // The screen could not be read since: nobody knows.
  const blind = session(); await blind.run(10); blind.w.shown = false; await blind.run(100);
  assert.equal(blind.stuck(), null);
});

test('the film goes on: the picture moved within the last minute; paused, or not seen, it does not', async () => {
  const s = session();
  const playing = () => (s.watch as unknown as { playing(id: string): boolean }).playing('gene');
  await s.run(60); assert.equal(playing(), false, 'a still picture');
  await s.run(60, i => s.w.thumb.fill(i % 2 ? 60 : 160)); assert.equal(playing(), true);
  assert.equal((s.watch as unknown as { playing(id: string): boolean }).playing('hana'), false);
  await s.run(70); assert.equal(playing(), false, 'paused');
});

// ---------------------------------------------------------------- film-3

/** The real judgment, a screen shared, no key for ten minutes, and the opening host as the app has it. */
async function film(filmPlaying: () => boolean, person: boolean | null = null) {
  const judge = new PresenceJudge(), offered: string[] = [], looks = { asked: 0 };
  const view = () => judge.judge(r.state.now, { switchOn: true, lastInteractionAt: null, activity: null, person, screenOn: true });
  const mood = { characterId: 'gene', snapshot: getMoodSnapshot(createMoodState(local(22, 14)), local(22, 14)), parameters: DEFAULT_MOOD_PARAMETERS } as Pick<MoodView, 'characterId' | 'snapshot' | 'parameters'>;
  let opening: OpeningHost, serial = 0;
  const r: Rig = await rig(local(22, 14), { presence: view, filmPlaying,
    askSpeech: () => { opening.claim({ id: `c${++serial}`, kind: 'speech', at: r.state.now, until: r.state.now + 3_000 } as MoodCue, { moment: c => r.host.claims(c) }, mood); return true; } } as Partial<MomentHostPorts>);
  opening = new OpeningHost({ innerOn: () => true, developerMode: () => false, clock: () => r.state.now, releaseSpeech: () => {}, random: () => 0, chooser: new FixedOpeningChoice(['mood']),
    presence: { view, look: () => { looks.asked++; }, characterId: () => 'gene' },
    loop: { offerOpportunity: (_cue: unknown, focus?: string) => { offered.push(focus ?? '-'); return true; }, canTake: () => true, claims: () => false, asleep: () => false,
      silence: () => true, restReminderDue: () => false, quietNow: () => ({ asleep: false, drowsy: false, night: false, quiet: false }) } } as unknown as ConstructorParameters<typeof OpeningHost>[0]);
  r.state.lastInteractionAt = r.state.now;
  const run = (seconds: number, locked = false) => { for (let i = 0; i < seconds; i++) { r.state.now += SEC; r.state.idle++; judge.tick({ now: r.state.now, idleSeconds: r.state.idle, locked, asleep: false, windowFocused: false }); r.host.tick(); } };
  return { r, run, offered, looks, view };
}

test('the user\'s reminder is said during a film they watch together without touching a key, and no look at the screen is spent on it', async () => {
  const f = await film(() => true);
  f.r.host.chatTurn('十分钟后提醒我关火');
  f.run(9 * 60 + 58); assert.equal(f.view().presence, 'away', 'as far as the keys tell');
  f.run(5);
  assert.deepEqual(f.offered, ['moment']);
  assert.equal(f.r.host.view()?.kind, 'reminder');
  assert.equal(f.looks.asked, 0);
});

test('no film, a locked computer, a camera that sees nobody: the reminder waits as before', async () => {
  for (const [name, playing, person, locked] of [['no film', false, null, false], ['locked', true, null, true], ['nobody', true, false, false]] as const) {
    const f = await film(() => playing, person);
    f.r.host.chatTurn('十分钟后提醒我关火');
    f.run(12 * 60, locked);
    assert.deepEqual(f.offered, [], name);
    assert.equal(f.r.host.view()?.why, 'away', name);
  }
});

test('nothing of her own is said more during a film: only the reminder the user asked for passes', async () => {
  const f = await film(() => true);
  f.run(6 * 60);
  assert.ok(noted(f.r)); f.r.alarms.event('fullscreen-back');
  f.run(3 * 60);
  assert.equal(f.r.host.view()?.kind, 'her-alarm');
  assert.deepEqual(f.offered, []);
});

test('the film is wired in: a video in front, and the picture moving', () => {
  const wiring = readFileSync(new URL('../electron/wiring/initiative-moments-wiring.ts', import.meta.url), 'utf8');
  assert.match(wiring, /filmPlaying: id => screenActivityNow\(\) === 'video' && watchTogether\?\.session\.playing\(id\) === true,/u);
});
