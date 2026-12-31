/**
 * 646-1, 646-5, 646-6, 647-3 (docs/claude/2026-12-25-audit-c646-648-clock.md): the computer's clock is set by hand while she has something in hand.
 * Every wait goes on for as long as it had left, once; an hour of the day stays that hour; a sleep of the computer is still time that passed.
 * One place notices (electron/mood/mood-clock.ts) and tells. Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { WaitForAnswer } from '../electron/initiative/moments/wait-answer';
import { OpeningHost } from '../electron/brain/opening-host';
import { OpeningChoiceDirector } from '../shared/behaviors/opening-choice/choose';
import { createUserActivity } from '../electron/senses/user-activity';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { ALARM_KNOBS } from '../shared/behaviors/alarms/knobs';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';
import type { PresenceView } from '../shared/senses';
import { userClock } from './helpers/user-clock';
import { seeded } from './helpers/seeded';
import { app } from './helpers/own-lines-app';
import { day } from './helpers/clock-twin';

const SEC = 1000, MIN = 60_000, HOUR = 60 * MIN, NOW = new Date(2026, 11, 24, 14, 0).getTime();
const HERE = { presence: 'idle', interrupt: 'yes', source: 'input' } as PresenceView;
const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 30 }); });

/** The real moments host with the real reminders and alarms, told of a moved clock as the app tells it. `says`: what becomes of her line. */
async function moments(over: Partial<MomentHostPorts> = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-clock-')); temps.push(dir);
  const c = userClock(NOW), s = { visitor: false, says: 'said' as 'said' | 'kept' | 'refused', lines: [] as string[], at: [] as number[], rows: [] as MomentJournalRow[], presence: HERE, cues: 0 };
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'), async () => {}); await store.load(); // nothing is written: the tests look at what she holds
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: c.now });
  const waits = new WaitForAnswer({ on: () => true, characterId: () => 'gene', conversation: () => 'c1', call: () => false, sounding: () => false, answering: () => false, presence: () => s.presence,
    quiet: () => false, contacts: () => [], clock: c.now, journal: row => { s.rows.push(row); } });
  const host: MomentHost = new MomentHost({ characterId: () => 'gene', localMinute: () => 14 * 60, enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => s.presence,
    idleSeconds: () => 5, lastInteractionAt: () => c.wall - MIN, nightKey: () => '', restUsed: () => true, state: new MomentStateStore(() => null), reminders: store, alarms, waits, clock: c.now, random: () => 1,
    visitor: () => s.visitor, journal: row => { s.rows.push(row); },
    askSpeech: () => {
      if (s.says === 'refused') { s.cues++; return false; }
      const id = `cue${++s.cues}`; host.claims({ id, kind: 'speech' })!.put('inner'); s.lines.push(host.waited('gene') || host.promptLine('gene')); s.at.push(c.wall);
      queueMicrotask(() => host.done(id, s.says === 'said')); return true;
    }, ...over });
  c.follow(host);
  const run = async (ms: number, step = SEC) => { for (let left = ms; left > 0; left -= step) { c.pass(step); host.tick(); await Promise.resolve(); } };
  return { c, s, store, alarms, waits, host, run, flush: () => store.flush() };
}

for (const kind of ['her alarm', 'the user\'s reminder'] as const) {
  test(`646-1 ${kind}: put off, then the clock set back before its hour: not said before that hour, and said once when it comes again`, async () => {
    const m = await moments();
    const at = NOW + 2 * MIN;
    const id = (kind === 'her alarm' ? m.store.addHer('gene', { at, on: null, talk: null, note: '问问面试' }, NOW) : m.store.add('gene', { dueAt: at, what: '交报告', guessed: false }, NOW))!.id;
    m.s.says = 'kept'; await m.run(2 * MIN + 5 * SEC);
    assert.equal(m.s.lines.length, 1, 'asked at its hour; it did not come out');
    m.c.set(-HOUR); m.s.says = 'said';
    await m.run(59 * MIN);
    assert.equal(m.s.lines.length, 1, 'nothing before its hour'); assert.equal(m.store.stateOf(id), 'due');
    await m.run(10 * MIN);
    assert.equal(m.s.lines.length, 2); assert.ok(m.s.at[1]! >= at && m.s.at[1]! < at + 6 * MIN, 'at its hour (or the try it had put off)');
    assert.equal(m.store.stateOf(id), 'fired');
    await m.run(HOUR, 10 * SEC); assert.equal(m.s.lines.length, 2); await m.flush();
  });
}

test('646-1 in her hand when the clock is set back: it leaves her hand, no try is spent, nothing is written about it', async () => {
  const m = await moments();
  const item = m.store.addHer('gene', { at: NOW + MIN, on: null, talk: null, note: '问问面试' }, NOW)!;
  m.s.says = 'refused'; await m.run(MIN + 5 * SEC);
  assert.equal(m.host.view()?.kind, 'her-alarm');
  m.c.set(-HOUR); await m.run(20 * SEC);
  assert.equal(m.host.view(), null); assert.deepEqual(m.s.rows, []); assert.equal(m.store.stateOf(item.id), 'due');
  m.c.set(HOUR); m.s.says = 'said'; await m.run(10 * SEC);
  assert.equal(m.s.lines.length, 1, 'set right again: said'); await m.flush();
});

test('an alarm and a reminder whose hour the clock jumped over are still said, however far it jumped; a day later they are not', async () => {
  for (const [jump, lines] of [[ALARM_KNOBS.lateHours + 2, 1], [MOMENT_KNOBS.reminder.lateHours + 2, 1]] as const) {
    const m = await moments(), at = NOW + 30 * MIN;
    if (jump < 10) m.store.addHer('gene', { at, on: null, talk: null, note: '问问面试' }, NOW); else m.store.add('gene', { dueAt: at, what: '交报告', guessed: false }, NOW);
    await m.run(MIN); m.c.set(jump * HOUR); await m.run(10 * SEC);
    assert.equal(m.s.lines.length, lines); await m.flush();
    const slept = await moments(); // the computer slept as long: that time did pass
    if (jump < 10) slept.store.addHer('gene', { at, on: null, talk: null, note: '问问面试' }, NOW); else slept.store.add('gene', { dueAt: at, what: '交报告', guessed: false }, NOW);
    await slept.run(MIN); slept.c.pass(jump * HOUR); await slept.run(10 * SEC);
    assert.equal(slept.s.lines.length, 0, 'too late after a real sleep'); await slept.flush();
  }
});

test('an hour already past when the clock is moved ahead keeps its real lateness: not given up for the move, and not given the whole window again', async () => {
  const late = MOMENT_KNOBS.reminder.lateHours * HOUR;
  const m = await moments(), c = m.c;
  const one = m.store.add('gene', { dueAt: NOW + MIN, what: '交报告', guessed: false }, NOW)!;
  c.pass(HOUR); c.now(); c.set(late); c.now(); // an hour late in real time, however far the clock goes
  assert.ok(m.store.due('gene', c.now()).item, 'still to be said');
  c.pass(late - 2 * HOUR); m.store.due('gene', c.now()); assert.equal(m.store.stateOf(one.id), 'due');
  c.set(MIN); c.now(); c.pass(2 * HOUR); m.store.due('gene', c.now()); // more really passed than a late one is kept
  assert.equal(m.store.stateOf(one.id), 'missed'); await m.flush();
});

test('an alarm that waits for something and has no hour waits as many days as before, whichever way the clock goes', async () => {
  for (const by of [-2 * 24 * HOUR, 2 * 24 * HOUR]) {
    const m = await moments(); // three days it waits
    const item = m.store.addHer('gene', { at: null, on: 'hug', talk: null, note: '说谢谢' }, NOW)!;
    await m.run(2 * SEC); m.c.set(by); await m.run(2 * SEC);
    assert.equal(m.store.views('gene', m.c.wall)[0]?.at, null, 'still without an hour');
    m.c.pass(2 * 24 * HOUR); await m.run(2 * SEC); assert.equal(m.store.stateOf(item.id), 'due', 'two days waited');
    assert.equal(m.store.event('gene', 'hug', m.c.now()), 1, 'and it still hears what it waits for');
    m.c.pass(1.5 * 24 * HOUR); m.store.views('gene', m.c.now()); assert.equal(m.store.stateOf(item.id), 'missed', 'three and a half: given up'); await m.flush();
  }
});

for (const [name, by] of [['ahead', 35 * MIN], ['back', -HOUR]] as const) {
  test(`647-3 a moment in her hand and the clock put ${name}: tried again after the same fifteen seconds, dropped after the same half hour`, async () => {
    const m = await moments({ ownFolder: { reply: () => m.s.cues ? null : '看看她的文件', ask: () => null, ended: () => {}, live: () => true } as never });
    m.s.says = 'refused'; await m.run(SEC);
    assert.equal(m.s.cues, 1);
    m.c.set(by); await m.run(10 * SEC);
    assert.equal(m.s.cues, 1, 'not yet'); assert.equal(m.host.view()?.kind, 'own-folder-reply');
    await m.run(6 * SEC); assert.equal(m.s.cues, 2, 'its next try');
    await m.run(29 * MIN, 5 * SEC); assert.equal(m.host.view()?.kind, 'own-folder-reply', 'its window is not over');
    await m.run(MIN); assert.equal(m.host.view(), null, 'and is over when it should be'); await m.flush();
  });
}

for (const [name, by] of [['ahead', 2 * MIN], ['ahead past the end', HOUR], ['back', -HOUR]] as const) {
  test(`646-6 the clock put ${name} while she waits for an answer: asked once, after the two minutes she meant`, async () => {
    const m = await moments();
    m.waits.userTurn(m.c.wall, 'r1'); m.waits.take(null, 'r1', 120, '明天是我生日。'); m.waits.shown('r1');
    await m.run(30 * SEC); m.c.set(by);
    await m.run(85 * SEC); assert.equal(m.s.lines.length, 0, 'not before');
    await m.run(15 * SEC); assert.equal(m.s.lines.length, 1); assert.match(m.s.lines[0]!, /过了一小会儿/u, 'and what she is told is how long it really was');
    await m.run(10 * MIN, 5 * SEC); assert.equal(m.s.lines.length, 1); await m.flush();
  });
}

test('646-6 a real sleep of the computer while she waits is still nobody there, with the clock set in the same night too', async () => {
  for (const set of [0, HOUR, -HOUR]) {
    const m = await moments();
    m.waits.userTurn(m.c.wall, 'r1'); m.waits.take(null, 'r1', 120, '明天是我生日。'); m.waits.shown('r1');
    await m.run(30 * SEC); m.c.pass(20 * MIN); m.c.set(set);
    await m.run(30 * SEC);
    assert.equal(m.s.lines.length, 0); assert.deepEqual(m.s.rows.map(row => `${row.outcome}:${row.why ?? ''}`).slice(-1), ['skipped:away']); await m.flush();
  }
});

for (const [name, by] of [['back', -3 * HOUR], ['ahead', 3 * HOUR]] as const) {
  test(`646-5 a turn held for a visitor and the clock put ${name}: kept, brought up when the user is back, given up after the same two hours`, () => {
    for (const back of [true, false]) {
      const c = userClock(NOW), offered: MoodCue[] = [], released: MoodCue[] = [], rows: { outcome: string }[] = [];
      let visitor = true;
      const opening = new OpeningHost({
        loop: { claims: () => false, asleep: () => false, silence: () => {}, quietNow: () => ({ quiet: false }), restReminderDue: () => false, canTake: () => true, offerOpportunity: (cue: MoodCue) => { offered.push(cue); return true; } } as never,
        innerOn: () => true, developerMode: () => false, clock: c.now, releaseSpeech: cue => { released.push(cue as MoodCue); }, random: () => 0, visitor: () => visitor,
        presence: { view: () => ({ presence: 'present', interrupt: 'yes', source: 'input' }) as unknown as PresenceView }, journal: (row: { outcome: string }) => rows.push(row),
      });
      c.follow(opening);
      const at = c.now();
      assert.equal(opening.claim({ id: 'held', kind: 'speech', at, until: at + 3_000 }, {}, { characterId: 'gene', snapshot: { primary: 'calm' } as never, parameters: DEFAULT_MOOD_PARAMETERS }), 'held');
      const live = (minutes: number) => { for (let i = 0; i < minutes; i++) { c.pass(MIN); opening.tick(); } };
      live(5); c.set(by); live(100);
      assert.deepEqual([offered, released], [[], []], 'an hour and three quarters: still held');
      if (back) {
        visitor = false; opening.tick();
        assert.equal(offered.length, 1);
        assert.equal(c.asOf(offered[0]!.at), at + by, 'her mood finds the turn it paid for by when it was noted');
      } else { live(20); assert.deepEqual([offered.length, released.map(cue => cue.id)], [0, ['held']], 'given up after two hours, and given back'); }
    }
  });
}

for (const [name, by] of [['ahead', 2 * HOUR], ['back', -HOUR]] as const) {
  test(`646-5 the clock put ${name} after she chose to say something: when that was is read as long ago as before, moved once`, () => {
    const c = userClock(NOW), read: number[] = [], chooser = new OpeningChoiceDirector();
    const opening = new OpeningHost({ chooser, asOf: at => { const as = c.asOf(at); read.push(as); return as; }, innerOn: () => true, developerMode: () => false, clock: c.now, releaseSpeech: () => {}, random: () => 0,
      loop: { claims: () => false, asleep: () => false, silence: () => {}, quietNow: () => ({ quiet: false }), restReminderDue: () => false, canTake: () => true, offerOpportunity: () => true } as never });
    c.follow(opening);
    const ask = (id: string) => { const at = c.now(); opening.claim({ id, kind: 'speech', at, until: at + 3_000 }, {}, { characterId: 'gene', snapshot: { primary: 'calm', boredom: 0, lastInteractionAt: null } as never, parameters: DEFAULT_MOOD_PARAMETERS }); };
    ask('first'); const chose = chooser.last('gene')!.at;
    c.pass(3 * HOUR); c.now(); c.set(by); c.now(); ask('next');
    assert.equal(read.at(-1)! - chose, by);
  });
}

test('how long the user was away, and the greeting for it, are not made up by the clock', async () => {
  for (const by of [-3 * HOUR, 3 * HOUR]) {
    const c = userClock(NOW), s = { input: c.up };
    const activity = createUserActivity({ directory: () => null, idleSeconds: () => (c.up - s.input) / 1000, windowFocused: () => false, clock: c.now });
    c.follow(activity); await activity.load();
    const live = (ms: number, here: boolean) => { for (let left = ms; left > 0; left -= SEC) { c.pass(SEC); if (here) s.input = c.up; activity.tick(); } };
    live(MIN, true); live(20 * MIN, false); assert.equal(activity.presence().presence, 'away');
    c.set(by); live(20 * MIN, false); live(2 * SEC, true);
    assert.deepEqual([activity.presence().presence, activity.presence().awayMinutes], ['back', 40]);
    const stretch = activity.awayStretch()!; assert.equal(Math.round((stretch.to - stretch.from) / MIN), 40);
    c.set(by); activity.tick(); assert.equal(activity.presence().presence, 'back', 'she still knows they are just back');
    const moved = activity.awayStretch()!; assert.deepEqual([moved.from, moved.to], [stretch.from + by, stretch.to + by]);
  }
});

for (const [name, by] of [['ahead', 2 * MIN], ['back', -HOUR]] as const) {
  test(`the app's own wiring, the clock put ${name} while she waits for an answer: everyone is told once, she is asked once and in time`, async () => {
    const a = await app(undefined, '{"text":"还在忙吗"}', { own: true });
    try {
      a.waits.userTurn(a.clock.now, 'r1'); a.waits.take(null, 'r1', 120, '明天见。'); a.waits.shown('r1');
      await a.step(30); a.clock.now += by; await a.step(80);
      assert.equal(a.offered.length, 0, 'not before the two minutes she meant');
      await a.step(20); await a.shown();
      const asked = a.journal.filter(row => (row as { kind?: string }).kind === 'wait-answer').map(row => (row as { outcome: string }).outcome);
      assert.deepEqual(asked, ['set', 'asked', 'spoke']);
      await a.step(300); assert.equal(a.offered.length, 0, 'and not again');
    } finally { await a.done(); }
  });
}

for (const by of [-HOUR, HOUR]) {
  test(`the app's own wiring: a chance to say something kept for when the user is back is still said after the clock was put ${by < 0 ? 'back' : 'ahead'}, and pays once`, async () => {
    const a = await app(undefined, undefined, { own: true });
    try {
      await a.step(5); a.setPresence('away');
      const before = a.mood.unansweredSpeech();
      assert.equal(a.mood.welcomeAttention(), true); assert.ok(a.loop.opening.held.peek(a.clock.now), 'kept: nobody there');
      a.clock.now += by; await a.step(5); a.loop.opening.tick();
      a.setPresence('back'); a.loop.opening.tick(); await a.step(2); await a.shown();
      assert.equal(a.mood.unansweredSpeech(), before + 1, 'one line of hers waits for an answer');
      // And one she then does not say goes back to the hour it was taken from.
      a.setPresence('away'); a.mood.event({ type: 'chat', id: 'again' }, 'gene'); await a.step(5);
      a.clock.now += 3 * HOUR; a.clock.up += 3 * HOUR; await a.step(1); assert.equal(a.mood.welcomeAttention(), true);
      a.clock.now += by; await a.step(1); assert.equal(a.mood.unansweredSpeech(), 1);
      const show = (id: string) => { a.who.current = id; a.mood.activate(id, structuredClone(DEFAULT_MOOD_PARAMETERS)); };
      show('mumi'); a.loop.opening.tick(); show('gene');
      assert.equal(a.loop.opening.held.peek(a.clock.now), null); assert.equal(a.mood.unansweredSpeech(), 0, 'given back');
    } finally { await a.done(); }
  });
  test(`the app's own wiring, the clock put ${by < 0 ? 'back' : 'ahead'} while she waits: your hand meanwhile is your answer`, async () => {
    for (const hand of [true, false]) {
      const a = await app(undefined, undefined, { own: true });
      try {
        await a.wait(() => { a.clock.now += by; a.clock.now += SEC; a.clock.up += SEC; if (hand) a.mood.moments.answered('gene'); });
        assert.equal(a.notes('spoke-unanswered'), hand ? 0 : 1);
      } finally { await a.done(); }
    }
  });
}

// The touch brain moves its own times with the clock; reading them through MoodHost.asOf as well moved a touch twice, so one from
// before her line was told as an answer to it (clock put a little ahead), and your answer was lost (put back).
test("the app's own wiring, the clock set while she waits: a touch counts as your answer by when you really made it", async () => {
  for (const [by, hand] of [[15 * SEC, false], [15 * SEC, true], [-HOUR, false], [-HOUR, true]] as const) {
    const b = await app(undefined, '{"text":"还在忙吗"}', { own: true });
    try {
      // The real touch brain, told of the clock as attachMood tells it (tests/told-touch-clock.test.ts runs that line).
      const brain = new TouchBrain({ mood: () => b.mood as unknown as TouchMoodPort, dispositions: () => deriveDispositions(null), clock: b.mood.clock, random: () => 0.99, timers: { set: () => 0, clear: () => {} } });
      b.mood.onClockMoved(brain); (b.needs as { touchBrain: unknown }).touchBrain = brain;
      const pass = (ms: number) => { b.clock.now += ms; b.clock.up += ms; };
      const poke = () => { for (let i = 0; i < 2; i++) brain.touch({ kind: 'click', part: 'shoulder', side: null, where: 'unbound', at: b.mood.clock() }); };
      let told = ''; const line = b.waits.line.bind(b.waits); b.waits.line = (id, now) => { const text = line(id, now); told ||= text; return text; };
      if (!hand) { poke(); pass(SEC); }
      b.waits.userTurn(b.clock.now, 'r1'); b.waits.take(null, 'r1', 120, '明天见。'); b.waits.shown('r1');
      if (hand) { pass(SEC); poke(); } else await b.step(20);
      b.clock.now += by; await b.step(130);
      assert.equal(/点了你两下/u.test(told), hand, `${by} ${hand}: ${told}`);
    } finally { await b.done(); }
  }
});

test("the app's own wiring: a turn she did not use goes back to her when the same hour came round twice in between (the clocks caught one after the other at a wake, or set back)", async () => {
  for (const twice of ['wake', 'back']) {
    const a = await app(undefined, undefined, { own: true });
    try {
      await a.step(5); a.setPresence('away'); assert.equal(a.mood.welcomeAttention(), true); assert.equal(a.mood.unansweredSpeech(), 1);
      if (twice === 'wake') { a.clock.up += 25 * MIN; a.mood.clock(); a.clock.now += 25 * MIN; } else { a.clock.now -= 30 * MIN; a.mood.clock(); a.clock.now += 40 * MIN; a.clock.up += 40 * MIN; }
      await a.step(1);
      const show = (id: string) => { a.who.current = id; a.mood.activate(id, structuredClone(DEFAULT_MOOD_PARAMETERS)); };
      show('mumi'); a.loop.opening.tick(); show('gene');
      assert.equal(a.loop.opening.held.peek(a.clock.now), null); assert.equal(a.mood.unansweredSpeech(), 0, twice);
    } finally { await a.done(); }
  }
});

/** Rounds of the two random tests below; thousands by hand: CLOCK_ROUNDS=3000 (docs/claude/2026-12-25-audit-c646-648-clock.md). */
const ROUNDS = Number(process.env.CLOCK_ROUNDS ?? 25), SETTLE = 12 * SEC;

test('alarms and reminders with an hour, the clock set and the computer asleep in any order: each is said once, never before its hour, given up only for time that really passed', async () => {
  for (let round = 1; round <= ROUNDS; round++) {
    const r = seeded(round), pick = <T>(...of: T[]): T => of[Math.floor(r() * of.length)]!, m = await moments(), want = new Map<string, { at: number; hers: boolean; end: 'due' | 'fired' | 'missed' }>();
    const told = new Map<string, number>(); // by its words, the hour shown when it was said
    for (let i = 0; i < 30; i++) {
      if (r() < 0.4 && want.size < 5) {
        const at = m.c.wall + Math.round((r() * 6 + 0.05) * HOUR), hers = r() < 0.5, what = `事${i}`;
        const item = hers ? m.store.addHer('gene', { at, on: null, talk: null, note: what }, m.c.now()) : m.store.add('gene', { dueAt: at, what, guessed: false }, m.c.now());
        want.set(item!.id, { at, hers, end: 'due' });
      }
      // The reference: put past its hour by hand, it is said now; passed in real time, it is late by as much as really passed.
      const by = pick(0, 0, 1, -1) * Math.round(r() * 20 * HOUR), passed = pick(MIN, 20 * MIN, 2 * HOUR, 14 * HOUR), set = m.c.wall + by + SETTLE, end = set + passed;
      for (const one of want.values()) if (one.end === 'due' && end >= one.at) one.end = set < one.at && end - one.at > (one.hers ? ALARM_KNOBS.lateHours : MOMENT_KNOBS.reminder.lateHours) * HOUR ? 'missed' : 'fired';
      const before = m.s.lines.length;
      m.c.set(by); await m.run(SETTLE, SEC); m.c.pass(passed); await m.run(SETTLE, SEC);
      for (const line of m.s.lines.slice(before)) { const what = line.match(/事\d+/u)![0]; assert.ok(!told.has(what), `round ${round}: ${what} said twice`); told.set(what, m.c.wall); }
      for (const [id, one] of want) {
        // Its hour may also come within the few seconds just run.
        if (one.end === 'due' && m.c.wall >= one.at) one.end = 'fired';
        assert.equal(m.store.stateOf(id), one.end, `round ${round}, step ${i}: ${one.hers ? 'her alarm' : 'a reminder'} for ${new Date(one.at).toISOString()}, the clock says ${new Date(m.c.wall).toISOString()}`);
      }
      for (const [id, one] of want) if (one.end !== 'due') want.delete(id);
    }
    await m.flush();
  }
});

test('two of her, one whose clock is set again and again: the same things at the same second, and no time of either left behind or moved twice', async () => {
  let moves = 0;
  for (let seed = 1; seed <= ROUNDS / 5; seed++) {
    const { wrong, moves: made } = await day(seed, 900);
    assert.equal(wrong, null, wrong?.join('\n')); moves += made;
  }
  assert.ok(moves >= ROUNDS / 5, 'the clock was really set');
});
