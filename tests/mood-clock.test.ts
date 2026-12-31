// The computer's clock put back or ahead, a night asleep, a restart: what her mood and what hangs on it make of each
// (docs/claude/2026-12-24-review-c641-mood.md). `wall` is the clock people set, `up` the time since the computer started.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { BoredomTimingDirector } from '../shared/behaviors/boredom-timing/choose';
import { MoodClock, systemUptimeMs, uptimeFor } from '../electron/mood/mood-clock';
import { respondedSince } from '../electron/mood/unheard';
import { BehaviorMotionController } from '../electron/actions/behavior-motion';
import { BodyMotionController } from '../electron/actions/body-motion';
import * as said from '../electron/wiring/said-words-wiring';
import { MemoryStore } from '../electron/memory';
import { CompanionService } from '../electron/brain/companion';
import { OpeningHost } from '../electron/brain/opening-host';
import { createImpulseHost } from '../electron/initiative/impulse/wiring';
import { ImpulseHost, type ImpulseMoodRead } from '../electron/initiative/impulse/host';
import { InteractionBudgetHost } from '../electron/initiative/interaction-budget/host';
import { HerNeedsHost } from '../electron/mood/her-needs/host';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot, type MoodState } from '../shared/foundation/mood';
import { moveMoodTimes } from '../shared/foundation/mood-clock';

const SECOND = 1_000, MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, T0 = 1_800_000_000_000;
const flat = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const near = (actual: number, expected: number, within: number, what: string) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual}, expected ${expected}`);

async function world(t: TestContext, options: { uptime?: boolean } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-clock-'));
  let wall = T0, up = 5 * HOUR, ran = 0;
  const spoke: number[] = [], seen = new Set<string>();
  const open = async () => {
    // her waits are drawn the same way every time: a drawn one once put two runs 12.06 apart where 12 was allowed (2026-12-25)
    const host = new MoodHost(directory, () => {}, () => wall, { boredomTiming: new BoredomTimingDirector({ random: () => 0.5 }), ...(options.uptime === false ? {} : { uptimeMs: () => up }),
      fatigueClock: { monotonicMs: () => up, wallMs: () => wall, localMinute: () => 14 * 60 } });
    await host.load(); host.activate('gene');
    return host;
  };
  const w = { directory, open, host: await open(), spoke, get wall() { return wall; }, get ran() { return ran; },
    set(by: number) { wall += by; }, asleep(ms: number) { wall += ms; up += ms; },
    /** The app running: a tick a second, noting when she took a chance to speak. */
    live(ms: number) {
      for (let passed = 0; passed < ms; passed += SECOND) {
        wall += SECOND; up += SECOND; ran += SECOND;
        w.host.tick(true);
        const cue = w.host.get().snapshot.cue;
        if (cue?.kind === 'speech' && !seen.has(cue.id)) { seen.add(cue.id); spoke.push(ran); }
      }
    },
    chat(id = 'hello') { w.host.event({ type: 'chat', id, context: 'support', delta: { D: 10, O: 15 } }); },
    state(): MoodState { return (w.host as unknown as { profiles: Map<string, { state: MoodState }> }).profiles.get('gene')!.state; },
  };
  t.after(async () => { await w.host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  return w;
}

// ---------------------------------------------------------------- the arithmetic

test('every time a mood keeps moves with the clock, and nothing else does', () => {
  const at = T0 - 5 * MINUTE;
  const cue = { id: 'c', kind: 'speech' as const, at, until: at + 9_000 };
  // Required: a time added to MoodState later has to be put in here, and is then checked below.
  const full: Required<MoodState> = { ...createMoodState(at), longingEase: 0, lastInteractionAt: at, lastRuaAt: at, lastCryingAt: at, lastLookAt: at, lastMotionAt: at, lastSpeechAt: at, lastBlushAt: at,
    speechTimes: [at - HOUR, at], touchAnswers: [at], lastTouchAnswerAt: at, touchCueAt: at, onlineIdleMs: 7 * MINUTE, boredom: 40, longing: 12,
    freshness: { food: { doses: 1, lastEventAt: at, recoveredAt: at } }, trend: [{ id: 't', at, context: 'positive', delta: { ...flat } }],
    reason: { text: '', at, context: 'neutral', eventId: 'e' }, reunion: { id: 'r', at, longing: 40, crying: false },
    cue: { ...cue, under: { ...cue, kind: 'satisfied' } }, blushCue: { id: 'b', at, until: at + 9_000, strength: 1 } as unknown as MoodState['blushCue'],
    hurt: { at, since: at - HOUR, depth: 5 } as unknown as NonNullable<MoodState['hurt']>, wants: { kind: 'jealous', at, since: at - HOUR, eased: at, depth: 5, cause: '', coaxed: 1 }, waited: { m: 40, at } };
  const before = structuredClone(full);
  moveMoodTimes(full, -3 * HOUR);
  let times = 0;
  const walk = (a: unknown, b: unknown, where: string): void => {
    if (typeof a === 'number' && a > 1e12) { times++; assert.equal(b, a - 3 * HOUR, `${where} moved`); }
    else if (a && typeof a === 'object') for (const key of Object.keys(a)) walk((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${where}.${key}`);
    else assert.equal(b, a, `${where} stays`);
  };
  walk(before, full, 'state');
  assert.ok(times >= 26, `the walked state holds every kind of time (${times})`);
  moveMoodTimes(full, -10 * T0);
  assert.equal(full.updatedAt, 0, 'never below 0: a negative time in the file would block the next load');
});

test('only a change of the clock is a move: not a night asleep, not a small correction, not the two clocks caught one after the other', () => {
  let wall = T0, up = HOUR; const moved: number[] = [];
  const clock = new MoodClock(() => wall, () => up, by => moved.push(by));
  clock.now();
  wall += 8 * HOUR; up += 8 * HOUR; clock.now();
  for (let i = 0; i < 100; i++) { wall += 1_050; up += 1_000; clock.now(); }
  wall -= 5_000; clock.now();
  assert.deepEqual(moved, []);
  const noted = wall;
  wall += 60_000 - HOUR; up += 60_000; assert.equal(clock.now(), wall);
  assert.deepEqual(moved, [-HOUR]);
  assert.equal(clock.asOf(noted), noted - HOUR, 'noted before: as her times stand now');
  assert.equal(clock.asOf(wall), wall, 'noted since: as it is');
  wall += DAY; clock.now();
  assert.deepEqual(moved, [-HOUR, DAY]);
  assert.equal(clock.asOf(noted), noted - HOUR + DAY, 'through both');
  // An hour that comes round twice: the second one, unless the asker knows it as the first.
  wall += HOUR; up += HOUR; const again = clock.now() - 30 * 60_000; wall -= HOUR; clock.now(); wall += HOUR; up += HOUR; clock.now();
  assert.equal(clock.asOf(again), again, 'the hour as it was the second time'); assert.equal(clock.asOf(again, at => at === again - HOUR), again - HOUR, 'known as the first');
  assert.equal(clock.asOf(again, () => false), again, 'not known at all');
  // Just woken: the wall clock is read before the other one has caught up, then the other one.
  moved.length = 0;
  wall += 8 * HOUR; clock.now(); up += 8 * HOUR; clock.now();
  assert.deepEqual(moved, [8 * HOUR, -8 * HOUR], 'it comes out even: the night counts');
});

test('the app checks against the time since the computer started; a clock of a test has nothing to check against, and only going back is known', () => {
  assert.equal(uptimeFor(Date.now), systemUptimeMs);
  near(systemUptimeMs(), os.uptime() * 1_000, 2_000, 'milliseconds');
  const mine = () => T0;
  assert.equal(uptimeFor(mine), null);
  let wall = T0; const moved: number[] = [];
  const clock = new MoodClock(() => wall, null, by => moved.push(by));
  clock.now(); wall += DAY; clock.now(); wall -= HOUR; clock.now();
  assert.deepEqual(moved, [-HOUR]);
});

// ---------------------------------------------------------------- her mood while the app runs

test('the clock put back or ahead while she is there: her mood goes on as if nobody had touched it', async t => {
  const plain = await world(t); plain.chat(); plain.live(5 * MINUTE + SECOND);
  const next = plain.host.get().snapshot; plain.live(30 * MINUTE); const later = plain.host.get().snapshot;
  for (const by of [-HOUR, DAY, 3 * DAY, -T0 + HOUR]) {
    const w = await world(t); w.chat(); w.live(5 * MINUTE);
    w.set(by); w.live(SECOND);
    const now = w.host.get().snapshot;
    for (const key of ['D', 'O', 'E', 'N', 'C'] as const) near(now.values[key], next.values[key], 0.02, `${by} ${key} a second later`);
    near(now.longing, 0, 0.01, `${by}: no days without you`);
    w.live(30 * MINUTE);
    const then = w.host.get().snapshot;
    for (const key of ['D', 'O', 'E', 'N', 'C'] as const) near(then.values[key], later.values[key], 0.02, `${by} ${key} half an hour later`);
    assert.ok(then.boredom > 30, `${by}: she gets bored as usual (${then.boredom})`);
    near(then.boredom, later.boredom, 12, `${by}: and as fast`);
  }
});

test('put back right after she spoke first: her next line comes after her usual interval, not after the clock has come round', async t => {
  const w = await world(t); w.chat();
  while (!w.spoke.length && w.ran < 3 * HOUR) w.live(SECOND);
  assert.equal(w.spoke.length, 1);
  w.set(-3 * HOUR); w.live(100 * MINUTE);
  assert.equal(w.spoke.length, 2, 'within the interval of her card, as on any other day');
});

test('a night asleep is a night: her mood is back at her usual self in the morning', async t => {
  const w = await world(t); w.chat(); w.live(MINUTE);
  w.asleep(8 * HOUR); w.live(SECOND);
  near(w.host.get().snapshot.values.O, w.host.get().parameters.baseline.O, 0.1, 'O');
});

test('a line charged before the move gives its quota back after it, a claimed glance is still hers, and an answer after it is an answer', async t => {
  const w = await world(t); w.chat();
  while (!w.spoke.length && w.ran < 3 * HOUR) w.live(SECOND);
  const cue = w.host.get().snapshot.cue!, claim = { id: cue.id, at: cue.at };
  w.state().lastLookAt = null; // her own looks have a wait of their own
  assert.equal(w.host.unansweredSpeech(claim.at), 0, 'the one being asked about does not count');
  w.set(-HOUR); w.live(SECOND);
  assert.equal(w.host.unansweredSpeech(claim.at), 0);
  assert.equal(respondedSince(w.host, 'gene', claim.at), false, 'nothing from you yet');
  w.host.event({ type: 'attention', id: 'glance', kind: 'look', claimed: { id: claim.id, kind: 'speech', at: claim.at } });
  assert.equal(w.host.get().snapshot.cue?.id, 'glance');
  w.host.releaseSpeech(claim);
  assert.deepEqual(w.state().speechTimes, []); assert.equal(w.host.unansweredSpeech(), 0);
  w.chat('answer');
  assert.equal(respondedSince(w.host, 'gene', claim.at), true, 'you wrote after her line, whatever the clock said');
});

test('it is still saved after the clock went back', async t => {
  const w = await world(t); w.chat(); await w.host.flush();
  w.set(-HOUR); w.live(SECOND); w.chat('later'); await w.host.flush();
  const saved = JSON.parse(await readFile(path.join(w.directory, 'mood-state.json'), 'utf8')).profiles[0].state;
  assert.ok(saved.recentEventIds.includes('later'));
  assert.ok(saved.updatedAt <= w.wall, 'nothing of it lies ahead of the clock');
});

// ---------------------------------------------------------------- a restart

test('a file from "later" (put back while she was shut) is read as saved just now; another start on the right clock changes nothing', async t => {
  const w = await world(t); w.chat(); w.live(5 * MINUTE); await w.host.flush();
  const before = w.host.get().snapshot;
  w.set(-HOUR); w.host = await w.open();
  near(w.host.get().snapshot.values.O, before.values.O, 0.02, 'as she was');
  near(w.host.get().snapshot.longing, 0, 0.01, 'longing');
  assert.equal(w.state().lastInteractionAt, w.wall - 5 * MINUTE, 'you wrote five minutes ago');
  w.live(30 * MINUTE);
  assert.ok(w.host.get().snapshot.values.O < before.values.O - 3, 'and she goes on from there');
  assert.ok(w.host.get().snapshot.boredom > 30);
  await w.host.flush();
  const kept = w.host.get().snapshot.values.O;
  w.host = await w.open();
  near(w.host.get().snapshot.values.O, kept, 0.02, 'the next start');
});

test('shut for a night on an honest clock: a night passed, as before', async t => {
  const w = await world(t); w.chat(); w.live(MINUTE); await w.host.flush();
  w.asleep(20 * HOUR); w.host = await w.open();
  near(w.host.get().snapshot.values.O, 50, 0.1, 'O');
  near(w.host.get().snapshot.longing, (20 * HOUR + MINUTE - 12 * HOUR) / HOUR * 1.5, 0.1, 'longing');
});

test('her tiredness: a file from "later" leaves no hours in which no rest counts', async t => {
  const w = await world(t); w.live(SECOND); await w.host.flush();
  w.set(-HOUR); w.host = await w.open(); w.live(SECOND); await w.host.flush();
  const saved = JSON.parse(await readFile(path.join(w.directory, 'fatigue-state.json'), 'utf8')).profiles[0];
  assert.ok(saved.wallMs <= w.wall, `saved at ${saved.wallMs - w.wall} ms from now`);
});

// ---------------------------------------------------------------- her face and her body

test('her next face is made for now, not for an hour that is over, and a face already shown is not shown again', () => {
  let now = T0, n = 0;
  const faces = new BehaviorMotionController(() => now, () => `plan-${++n}`);
  const snap = { ...getMoodSnapshot(createMoodState(T0)), primary: 'happy' as const };
  snap.cue = { id: 'hi', kind: 'satisfied', at: now, until: now + 4_000 };
  const first = faces.update(snap, 'scope', true);
  assert.ok(first.reaction && first.state);
  now += 500; now -= HOUR; faces.clockMoved(-HOUR);
  snap.cue = { ...snap.cue, at: snap.cue.at - HOUR, until: snap.cue.until - HOUR };
  const same = faces.update(snap, 'scope', true);
  assert.equal(same.reaction?.id, first.reaction!.id, 'the one that is showing goes on');
  assert.equal(same.state?.at, first.state!.at - HOUR);
  now += 60_000; snap.cue = null; faces.update(snap, 'scope', true);
  (snap as { primary: string }).primary = 'sad';
  const sad = faces.update(snap, 'scope', true).state!;
  assert.ok(sad && sad.at <= now, `the stage plays no face from the future (${sad?.at - now} ms ahead)`);
});

test('her idle body keeps a clock too: after a move back it can be asked again', () => {
  let now = T0;
  const body = new BodyMotionController(() => now, () => 'epoch');
  body.configureQa('idle.neutral');
  const gates = { ready: true, visible: true, enabled: true, idle: true, blocked: false } as never;
  body.observe('scope', gates);
  now -= HOUR; body.observe('scope', gates);
  now += SECOND; body.observe('scope', gates);
  assert.equal((body as unknown as { lastNow: number }).lastNow, now, 'it reads the new clock, not the old high mark');
});

test('through her mood: a minute after the clock went back the stage gets a face it will play', async t => {
  const w = await world(t); w.chat(); w.live(10 * SECOND);
  w.set(-HOUR); w.live(MINUTE); w.chat('again');
  const reaction = w.host.get().behavior?.reaction;
  assert.ok(reaction, 'your message gets its face');
  assert.ok(reaction.at <= w.wall, `made for now (${reaction.at - w.wall} ms ahead)`);
});

// ---------------------------------------------------------------- what keeps times beside her mood

test('her own life: what she is at lasts as long as it had left, and you were here as long ago as before', () => {
  let now = T0;
  const host = new HerLifeHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, clock: () => now, random: () => 0.5 });
  const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS); parameters.frequency.motionIntervalMs = 5 * MINUTE;
  let heard = T0;
  const tick = () => host.tick('gene', { now, expressions: true, canExpress: true, phase: 'idle', lastInteractionAt: heard, fatigue: 'awake', parameters, mood: 'calm', localMinute: 14 * 60 });
  tick(); for (let i = 0; i < 10; i++) { now += MINUTE; tick(); }
  const own = host.view('gene')!;
  assert.notEqual(own.activity, 'company');
  for (const by of [-HOUR, DAY]) {
    const before = host.view('gene')!;
    now += by; heard += by; host.clockMoved(by); tick();
    const after = host.view('gene')!;
    assert.equal(after.activity, own.activity);
    assert.deepEqual([after.since, after.until], [before.since + by, before.until + by]);
  }
});

test('her needs, her balance: what was waiting waits as long as it had left', () => {
  let now = T0;
  const needs = new HerNeedsHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, lift: () => {}, clock: () => now, random: () => 0 });
  const tick = () => needs.tick('gene', { now, day: '2027-01-15', expressions: true, canExpress: true, phase: 'idle', lastInteractionAt: null, fatigue: 'awake', boredom: 80, mood: 'calm',
    channels: { ...flat }, parameters: { baseline: { ...flat }, weights: { ...DEFAULT_MOOD_PARAMETERS.weights } }, localMinute: 15 * 60 });
  tick(); for (let i = 0; i < 30 * 60; i++) { now += SECOND; tick(); }
  now -= 3 * HOUR; needs.clockMoved(-3 * HOUR);
  let waited = 0;
  while (!needs.view('gene') && waited < 60) { for (let i = 0; i < 60; i++) { now += SECOND; tick(); } waited++; }
  assert.ok(waited >= 9 && waited <= 13, `forty minutes in all, thirty of them were over (${waited})`);
  const since = needs.view('gene')!.since;
  now += DAY; needs.clockMoved(DAY); tick();
  assert.equal(needs.view('gene')!.since, since + DAY, 'the one she has goes on');

  const budget = new InteractionBudgetHost({ clock: () => now });
  for (let i = 0; i < 6; i++) budget.credit('gene', 'message', `m${i}`, now);
  const had = budget.room('gene', 'speak').balance;
  now += 3 * DAY; budget.clockMoved(3 * DAY);
  assert.equal(budget.room('gene', 'speak').balance, had, 'three days ahead: nothing was used up');
  now -= 4 * DAY; budget.clockMoved(-4 * DAY); now += 3 * HOUR;
  near(budget.room('gene', 'speak').balance, had - 3, 0.6, 'and three hours later about half of what was earned is gone');
});

test('what makes her speak first: put ahead, a rest she is keeping is kept; put back, it does not grow', () => {
  let now = T0; const talks: number[] = [];
  let heard = now;
  const mood = (): ImpulseMoodRead => ({ characterId: 'gene', values: { D: 90, O: 90, E: 20, N: 80, C: 20 }, baseline: { ...flat }, evidence: 1, boredom: 100, longing: 60, A: 0.1,
    personality: DEFAULT_MOOD_PARAMETERS.weights, lastInteractionAt: heard, unanswered: 0, primary: 'happy', context: 'neutral', reason: null } as unknown as ImpulseMoodRead);
  const host = new ImpulseHost({ clock: () => now, random: () => 0, mood, quiet: () => ({ asleep: false, quiet: false }), canExpress: () => true, talk: () => 'more',
    talkNow: () => { talks.push(ran); return true; }, glanceNow: () => false, lift: () => {} } as never);
  let ran = 0;
  const live = (ms: number) => { for (let i = 0; i < ms; i += SECOND) { now += SECOND; ran += SECOND; host.tick(); } };
  while (!talks.length && ran < 5 * HOUR) live(SECOND);
  assert.equal(talks.length, 1);
  const st = (host as unknown as { states: Map<string, { refractoryUntil: number; lastTick: number }> }).states.get('gene')!;
  st.refractoryUntil = now + 20 * MINUTE;
  for (const by of [DAY, -2 * DAY]) { now += by; heard += by; host.clockMoved(by); assert.equal(st.refractoryUntil - now, 20 * MINUTE, String(by)); assert.equal(st.lastTick, now); }
});

test('the impulse hears of a move from the mood it reads, once', () => {
  const followers: unknown[] = [];
  const mood = { get: () => ({ characterId: 'gene', expressions: true, parameters: DEFAULT_MOOD_PARAMETERS, snapshot: getMoodSnapshot(createMoodState(T0)), fatigue: { A: 0.5 } }),
    onClockMoved: (...more: unknown[]) => { followers.push(...more); }, unansweredSpeech: () => 0, welcomeAttention: () => true, glanceAttention: () => true, moments: { note: () => true } };
  const host = createImpulseHost({ mood: () => mood as never, budget: () => null, opening: () => ({ expectReach() {}, cancelReach() {} }), quiet: () => ({ asleep: false, quiet: false }), presence: () => null,
    canExpress: () => true, talk: () => undefined, journal: () => {}, clock: () => T0, random: () => 0.99 });
  host.tick(); host.tick();
  assert.deepEqual(followers, [host]);
});

test('her pick of what to say: answered before the clock went back stays answered', () => {
  const asked: { moments: readonly string[] }[] = [];
  let seen = T0 + MINUTE;
  const loop = { offerOpportunity: () => true, canTake: () => true, claims: () => false, asleep: () => false, silence: () => true, restReminderDue: () => false,
    quietNow: () => ({ asleep: false, drowsy: false, night: false, quiet: false }) };
  const chooser = { choose: (_id: string, now: { moments: readonly string[] }) => { asked.push(now); return null; }, settle: () => {}, last: () => ({ id: 'mood', at: T0 }), recent: () => [] };
  const claim = (asOf?: (at: number) => number) => new OpeningHost({ loop, chooser, innerOn: () => true, clock: () => T0, releaseSpeech: () => {}, ...(asOf ? { asOf } : {}) } as never)
    .claim({ id: `cue-${asked.length}`, kind: 'speech', at: T0, until: T0 + 9_000 }, {} as never,
      { characterId: 'gene', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { ...getMoodSnapshot(createMoodState(T0)), lastInteractionAt: seen } } as never);
  claim(at => at);
  seen -= HOUR; claim(at => at - HOUR);
  assert.equal(asked.length, 2);
  for (const now of asked) assert.ok(!now.moments.includes('unanswered'), now.moments.join());
});

test('sitting beside you without a word: ten minutes are ten minutes, whichever way the clock was moved in the middle of them', async t => {
  for (const by of [-HOUR, DAY]) {
    const w = await world(t), dir = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-clock-said-')), memory = new MemoryStore(dir);
    await memory.load();
    const kept = said.wireSaidWords({ file: () => path.join(dir, 'said-words.json'), memory, recording: () => true, english: () => false, on: () => true, clock: () => w.wall });
    await kept.store.load();
    t.after(async () => { await kept.store.flush(); await memory.flush(); await rm(dir, { recursive: true, force: true }); });
    w.host.company.besideFrom(said.besideNow, said.besideOver); w.host.onClockMoved({ clockMoved: said.besideClockMoved });
    const notes: number[] = [], note = w.host.moments.note.bind(w.host.moments);
    w.host.moments.note = ((kind: string, ...rest: unknown[]) => { const did = (note as (...a: unknown[]) => boolean)(kind, ...rest); if (did && kind === 'quiet-together') notes.push(w.ran); return did; }) as never;
    const scope = { characterId: 'gene', providerScope: 'claude' };
    await memory.beginTurn(scope, { id: 't1', userText: '陪我待会儿', at: w.wall }); said.saidTurn('gene', { id: 't1', scope });
    await memory.appendAssistant(scope, 't1', '好。', w.wall); await memory.finishTurn(scope, 't1', 'complete', w.wall);
    said.takeSaid(['said|keep|beside'], { owner: 'gene', turnId: 't1', scope });
    const since = w.host.get().beside!.since;
    w.live(5 * MINUTE); w.set(by); w.live(4 * MINUTE);
    assert.equal(w.host.get().beside!.since, since + by);
    assert.deepEqual(notes, [], `${by}: nine minutes are not ten`);
    w.live(2 * MINUTE);
    assert.equal(notes.length, 1, `${by}: eleven are`);
  }
});

test('the whole of her hears of it: her own life, her balance and her needs stand beside her mood', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-clock-whole-'));
  let wall = T0; const faked = t.mock.method(Date, 'now', () => wall);
  const companion = new CompanionService(directory, () => {});
  t.after(async () => { faked.mock.restore(); await companion.flush(); await rm(directory, { recursive: true, force: true }); });
  await companion.load(); companion.mood.activate('gene');
  const heard: string[] = [];
  for (const part of ['herLife', 'budget', 'herNeeds'] as const) t.mock.method(companion[part] as { clockMoved(by: number): void }, 'clockMoved', (by: number) => { heard.push(`${part} ${by}`); });
  companion.mood.get(); wall -= HOUR; companion.mood.tick(true);
  assert.deepEqual(heard.sort(), [`budget ${-HOUR}`, `herLife ${-HOUR}`, `herNeeds ${-HOUR}`]);
});

// ---------------------------------------------------------------- a card number that is no number (c641-8)

test('a card baseline that is no number gets in at no door, so no face is ever worked out from one', async t => {
  const w = await world(t); w.chat(); await w.host.flush();
  const file = path.join(w.directory, 'mood-state.json'), good = await readFile(file, 'utf8');
  for (const bad of [NaN, Infinity, undefined, null, '50', 0, 100]) {
    const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS); (parameters.baseline as unknown as Record<string, unknown>).D = bad;
    assert.throws(() => w.host.setParameters(parameters), `the panel: ${String(bad)}`);
    assert.throws(() => w.host.activate('other', parameters), `a new character: ${String(bad)}`);
    const raw = JSON.parse(good); raw.profiles[0].parameters.baseline.D = bad;
    await writeFile(file, JSON.stringify(raw));
    // The file: her mood stays, the bad number is the usual one, and the file as it was is kept beside it before the first write.
    const again = await w.open();
    assert.deepEqual(again.getSavedParameters('gene')!.baseline, DEFAULT_MOOD_PARAMETERS.baseline, `the file: ${String(bad)}`);
    assert.ok(Object.values(again.get().snapshot.values).every(Number.isFinite));
    assert.equal(await readFile(file, 'utf8'), JSON.stringify(raw), 'and the file is left as it was until she is saved');
    await again.flush();
    const kept = (await readdir(w.directory)).filter(name => name.startsWith('mood-state.json.unreadable-'));
    assert.equal(await readFile(path.join(w.directory, kept.sort().at(-1)!), 'utf8'), JSON.stringify(raw));
  }
  await writeFile(file, good);
  for (const value of Object.values(w.host.get().parameters.baseline)) assert.ok(value >= 5 && value <= 95);
});
