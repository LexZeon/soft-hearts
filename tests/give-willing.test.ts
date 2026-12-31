/**
 * I-086 递东西的软上限 (docs/claude/2026-12-22-give-soft-limit.md): no fixed count a day. Her willingness falls with each offer and
 * comes back with time; mood and closeness move it. Days are played out on a clock, with the real opening choice and no model.
 * GIVE_REPORT=1 prints the table of the record (old rule beside the new one). Synthetic data only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_GIVE_LEDGER, giveDay, giveFeelsLike, giveLean, giveWillingness, noteGiveOffer, readGiveLedger, type GiveLedger, type GiveMood,
} from '../shared/behaviors/give/choose';
import { chooseOpening, openingNow } from '../shared/behaviors/opening-choice/choose';
import type { OpeningCandidateId } from '../shared/behaviors/opening-choice/knobs';
import { GiveHost } from '../electron/initiative/give/host';
import { innerLoopNightWindow } from '../shared/initiative/inner-loop';
import type { MoodLabel } from '../shared/foundation/mood';

const HOUR = 3_600_000, MINUTE = 60_000;
const NOON = new Date(2026, 11, 22, 12, 0).getTime();
const base = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

/** Her waking day outside the quiet hours, as the app has it (about 07:34–22:26). */
const NIGHT = innerLoopNightWindow();
const WAKING_HOURS = (NIGHT.start - NIGHT.end) / 60;

/** A kind of day: chances to speak over that waking day (an assumption, not measured) and how she feels. */
interface Day { readonly openings: number; readonly O: number; readonly M: number; readonly primary: MoodLabel }
const DAYS: Readonly<Record<'quiet' | 'ordinary' | 'close' | 'flood', Day>> = {
  quiet: { openings: 10, O: 50, M: 0, primary: 'calm' },
  ordinary: { openings: 20, O: 58, M: 15, primary: 'content' },
  close: { openings: 35, O: 85, M: 45, primary: 'close' },
  /** Not a day anyone has: a chance every five minutes on the warmest mood there is. */
  flood: { openings: 180, O: 100, M: 100, primary: 'close' },
};

type May = (ledger: GiveLedger, now: number, lean: number) => boolean;
const soft: May = giveFeelsLike;
/** What it was before: three a day, 75 minutes apart. */
const before: May = (ledger, now) => (ledger.day === giveDay(now) ? ledger.offers : 0) < 3 && (ledger.lastAt === null || now - ledger.lastAt >= 75 * MINUTE);

/** Gifts per day over `days` days in a row (the ledger carries over the night). */
function play(day: Day, may: May, { hours = WAKING_HOURS, days = 2000, seed = 17, gaps = [] as number[] } = {}): number[] {
  const random = rng(seed), counts: number[] = [];
  const mood: GiveMood = { values: { ...base, O: day.O }, baseline: { ...base }, evidence: 1, longing: day.M, A: 0.1 };
  const lean = giveLean(mood);
  let ledger = EMPTY_GIVE_LEDGER;
  for (let d = 0; d < days; d++) {
    const start = new Date(2027, 0, 1 + d, 0, 0).getTime() + NIGHT.end * MINUTE;
    // The same rate of chances on a shorter day (she was with you for less of it).
    const times = Array.from({ length: Math.round(day.openings * hours / WAKING_HOURS) }, () => start + random() * hours * HOUR).sort((a, b) => a - b);
    const recent: OpeningCandidateId[] = [];
    let given = 0;
    for (const now of times) {
      const give = may(ledger, now, lean.factor);
      const moment = openingNow({ available: { listen: false, screen: false, mood: true, play: true, ...(give ? { give: true } : {}) },
        snapshot: { primary: day.primary, companion: null, boredom: 0, lastInteractionAt: now }, personality: null, need: false,
        quiet: { night: false, drowsy: false }, last: null, leans: { give: lean.reasons.filter(r => r.factor !== 1) } });
      const chosen = chooseOpening(moment, recent, random)?.id ?? 'quiet';
      recent.unshift(chosen);
      recent.length = Math.min(recent.length, 2);
      if (chosen === 'give') { if (given) gaps.push((now - ledger.lastAt!) / MINUTE); given++; ledger = noteGiveOffer(ledger, now, random); }
    }
    counts.push(given);
  }
  return counts;
}
const mean = (counts: number[]) => counts.reduce((sum, n) => sum + n, 0) / counts.length;
const atLeast = (counts: number[], n: number) => counts.filter(c => c >= n).length / counts.length;

test('days on a clock: quiet < ordinary < very close; a fourth gift on a very good day happens and is rare; never a flood', () => {
  const gaps: number[] = [];
  const quiet = play(DAYS.quiet, soft, { gaps }), ordinary = play(DAYS.ordinary, soft, { gaps }), close = play(DAYS.close, soft, { gaps }), flood = play(DAYS.flood, soft, { gaps });
  if (process.env.GIVE_REPORT) {
    const row = (name: string, counts: number[]) => `| ${name} | ${mean(counts).toFixed(2)} | ${[0, 1, 2, 3].map(n => `${(100 * counts.filter(c => c === n).length / counts.length).toFixed(1)}%`).join(' | ')} | ${(100 * atLeast(counts, 4)).toFixed(1)}% | ${Math.max(...counts)} |`;
    for (const [name, day] of Object.entries(DAYS)) { console.log(row(`${name} old`, play(day, before))); console.log(row(`${name} new`, play(day, soft))); }
  }
  assert.ok(mean(quiet) > 1 && mean(quiet) < mean(ordinary) && mean(ordinary) < mean(close), `${mean(quiet)} < ${mean(ordinary)} < ${mean(close)}`);
  assert.ok(mean(close) < 3.3, `a very close day is still a handful (${mean(close)})`);
  assert.ok(atLeast(close, 4) > 0.02 && atLeast(close, 4) < 0.12, `a fourth on a very good day: possible and rare (${atLeast(close, 4)})`);
  assert.ok(atLeast(ordinary, 4) < 0.01 && atLeast(quiet, 4) === 0, 'hardly ever on an ordinary day');
  assert.ok(mean(flood) < 4 && atLeast(flood, 5) === 0, `a chance every five minutes is still no flood (${mean(flood)}, most ${Math.max(...flood)})`);
  const soonest = gaps.reduce((low, gap) => Math.min(low, gap), Infinity);
  assert.ok(soonest > 55, `never two within the hour, however many chances (${soonest} min)`);
});

test('the fourth stays rare whatever part of her waking day you are there for', () => {
  for (const hours of [12, 13, 14, WAKING_HOURS]) {
    const close = atLeast(play(DAYS.close, soft, { hours }), 4), ordinary = atLeast(play(DAYS.ordinary, soft, { hours }), 4);
    assert.ok(close > 0.02 && close < 0.12, `${hours} h, very close: ${close}`);
    assert.ok(ordinary < 0.01, `${hours} h, ordinary: ${ordinary}`);
  }
});

test('willingness: whole on a fresh day, lower with each offer, back with time; mood and closeness move it; a clock that jumped back', () => {
  const note = (ledger: GiveLedger, now: number) => noteGiveOffer(ledger, now, () => 0.5);
  assert.equal(giveWillingness(EMPTY_GIVE_LEDGER, NOON, 1), 1);
  const once = note(EMPTY_GIVE_LEDGER, NOON);
  assert.equal(giveWillingness(once, NOON, 1), 0, 'the very moment after: no');
  assert.ok(giveWillingness(once, NOON + 20 * MINUTE, 1) < 0.05, 'soon after: hardly');
  assert.ok(giveWillingness(once, NOON + 3 * HOUR, 1) > 0.9, 'after a while: nearly herself again');
  const two = note(once, NOON + 2 * HOUR), three = note(two, NOON + 4 * HOUR);
  const after = (ledger: GiveLedger, lean = 1) => giveWillingness(ledger, ledger.lastAt! + 3 * HOUR, lean);
  assert.ok(after(once) > after(two) && after(two) > after(three) && after(three) > 0, 'lower with each, never a wall');
  assert.ok(after(three, 2.2) > after(three) * 3, 'close and missing you: more willing');
  assert.ok(after(three, 0.35) < after(three), 'tense: less');
  assert.ok(giveWillingness(three, NOON + 11.9 * HOUR, 1) > after(three) * 1.3, 'comes back with time');
  assert.equal(giveWillingness(three, NOON + 22 * HOUR, 1), 1, 'a new day');
  assert.equal(giveWillingness(once, NOON - 10 * MINUTE, 1), 0, 'the clock went back a little: as if just now');
  assert.equal(giveWillingness(once, NOON - 3 * 86_400_000, 1), 1, 'the clock went back days: not stuck for days');
});

test('the bar: drawn with each offer within its range, and the answer does not change however often she is asked', () => {
  const low = noteGiveOffer(EMPTY_GIVE_LEDGER, NOON, () => 0), high = noteGiveOffer(EMPTY_GIVE_LEDGER, NOON, () => 1);
  assert.ok(low.bar > 0 && low.bar < high.bar && high.bar < 1);
  const at = NOON + 90 * MINUTE;
  assert.equal(giveFeelsLike(low, at, 1), true, 'an eager draw: again within an hour and a half');
  assert.equal(giveFeelsLike(high, at, 1), false, 'a slow draw: not yet');
  assert.equal(giveFeelsLike(high, NOON + 3 * HOUR, 1), true);
});

test('a file from before the soft limit reads with a middling bar', () => {
  const old = readGiveLedger({ day: '2026-12-22', offers: 3, lastAt: NOON, pictureDay: null });
  assert.equal(old.bar, 0.5);
  assert.equal(giveFeelsLike(old, NOON + 2 * HOUR, 1), false);
  assert.equal(readGiveLedger({ day: '2026-12-22', offers: 1, lastAt: NOON, bar: 0.3 }).bar, 0.3);
  assert.equal(readGiveLedger({ bar: -5 }).bar, 0);
  assert.ok(readGiveLedger({ bar: 7 }).bar < 1, 'a damaged file never silences her for good');
});

test('host: the soft limit holds only her own idea; a fourth offer can happen; what you feed her is never held back', async () => {
  let ledger: GiveLedger = { day: giveDay(NOON), offers: 3, lastAt: NOON - 3 * HOUR, bar: 0.9, pictureDay: giveDay(NOON), pictures: 1, pictureAt: NOON };
  const added: string[] = [];
  const host = new GiveHost({
    store: {
      load: async () => {}, loaded: () => true, list: () => [], ledger: () => ledger,
      setLedger: async (_id, next) => { ledger = next; return true; }, add: async (_id, thing) => { added.push(thing.kind); return thing; },
      remove: async () => false, mark: async () => false, picture: async () => null,
    },
    enabled: () => true, mood: () => ({ values: { ...base, O: 85 }, baseline: { ...base }, evidence: 1, longing: 45, A: 0.1 }),
    user: () => ({ localMinute: 15 * 60, tired: false, stillMinutes: 10 }), pictureHere: () => true, specialDay: () => false, send: () => true, moment: () => {},
    recording: () => true, thumb: () => null, clock: () => NOON, random: () => 0.5, timers: { set: () => 0, clear: () => {} },
  });
  assert.equal(host.peek('gene'), null, 'this time she does not feel like it');
  assert.equal(host.promptLine('gene'), '');
  host.delivered('gene', 'cue-0', '给你。');
  assert.equal(host.current(), null, 'no yes at peek, nothing on the stage');
  assert.equal(await host.keepFed({ characterId: 'gene', name: '饼干', line: null, at: NOON, loved: false, image: '' }), true, 'your snack is kept all the same');
  ledger = { ...ledger, bar: 0.15 };
  assert.ok(host.peek('gene'), 'and with an eager bar a fourth one (no count stops it)');
  host.delivered('gene', 'cue-1', '再给你一个。');
  assert.ok(host.current());
  assert.equal(ledger.offers, 4);
  assert.deepEqual(added, ['snack']);
});
