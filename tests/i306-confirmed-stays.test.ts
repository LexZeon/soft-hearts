/**
 * I-306 (docs/claude/2026-12-23-mood-merge-2.md, "复查"): what the user already said yes to does not move because her behaviours read her mood
 * now. Whoever wants one of these numbers different asks the user first and changes the number here with his words beside it.
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { createTouchBrain } from '../electron/mood/touch/brain';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { stanceManner } from '../shared/behaviors/stance/stance';
import { STANCE_KNOBS } from '../shared/behaviors/stance/knobs';
import { moodMotion } from '../shared/behaviors/performance/mood';
import { herMannerNow } from '../shared/mood/manner';
import { cardOf, HURT_MODELS } from '../scripts/dev/i263-hurt/scenes';
import { ownDoingsHear, stroked, tapped, tastes } from './helpers/mood-body-runs';
import { herView } from './helpers/mood-body-view';

const SEC = 1_000, MIN = 60_000, START = new Date(2027, 0, 10, 10, 0, 0).getTime();
async function host(t: TestContext) {
  const clock = { now: START }, directory = await mkdtemp(path.join(os.tmpdir(), 'soft-confirmed-'));
  const mood = new MoodHost(directory, () => {}, () => clock.now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  t.after(async () => { await mood.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  await mood.load(); mood.activate('gene', structuredClone(cardOf('gene')));
  mood.event({ type: 'chat', id: 'earlier' }, 'gene'); clock.now += 10 * SEC;
  /** Minutes until she has a line of her own to say. */
  const speaks = (): number => { const from = clock.now; while (clock.now - from < 200 * MIN) { clock.now += SEC; mood.tick(true); if (mood.get().snapshot.cue?.kind === 'speech') return (clock.now - from) / MIN; } return Infinity; };
  return { mood, clock, speaks };
}

test('she speaks first after as long while you watch together as when nothing is open', async t => {
  const alone = await host(t), together = await host(t);
  together.mood.company.from(() => ({ watching: true }));
  const usual = alone.speaks();
  assert.ok(usual > 35 && usual < 50, `${usual} min`);
  assert.equal(together.speaks(), usual);
});

test('after one line nobody answered the next waits three times as long, whatever the line was for (I-039)', async t => {
  const a = await host(t);
  assert.equal(a.mood.welcomeAttention(), true); // a line of hers, a reminder as much as any
  a.clock.now += MIN; a.mood.tick(true);
  assert.equal(a.mood.unansweredSpeech(), 1);
  const next = a.speaks();
  assert.ok(next > 85 && next < 90.1, `${next} min`);
});

test('touching her eases her boredom but never makes her answer a touch less often (R48: the user wants touches to make her speak)', async () => {
  const rolls = (bored: number, clicks: number): number[] => {
    let now = START, boredom = bored; const view = herView({ B: bored });
    const chances: number[] = [], timers: (() => void)[] = [];
    const brain = createTouchBrain({ clock: () => now, dispositions: () => ({}) as never, random: () => 0.999, journal: (row: { chance?: number }) => { if (row.chance !== undefined) chances.push(row.chance); },
      timers: { set: (run: () => void) => { timers.push(run); return timers.length; }, clear: () => {} },
      mood: () => ({ get: () => ({ ...view, snapshot: { ...view.snapshot, boredom } }), touchFaceChanged: () => {}, lift: (lift: { boredomEase?: number }) => { boredom -= lift.boredomEase ?? 0; return true; } }) } as never);
    for (let i = 0; i < clicks; i++) { brain.touch({ kind: 'click', part: 'head', side: null, where: 'unbound', at: now } as never); now += 2 * SEC; for (const run of timers.splice(0)) run(); now += 60 * SEC; }
    assert.ok(clicks < 2 || boredom <= bored - 15, `eased: ${boredom}`);
    brain.dispose?.();
    return chances;
  };
  const chances = rolls(61, 8); // just over a tenth in the journal's own row (0.4): the least less would show
  assert.equal(chances.length, 8, 'each touch was rolled');
  assert.deepEqual(chances, Array(8).fill(4), 'as if the touches had taken nothing off');
});

test('how often she changes legs stays 26 to 52 seconds however bored or sleepy she is (the standing the user said yes to, I-292)', () => {
  const calm = { D: 50, O: 50, E: 50, N: 50, C: 50 };
  assert.deepEqual([...STANCE_KNOBS.rest.tiredS], [26, 52]);
  for (const over of [{ A: 0.2, B: 0, M: 0 }, { B: 100 }, { A: 1 }, { A: 1, B: 100, M: 100 }]) assert.equal(stanceManner({ ...calm, ...over }).restless, 1, JSON.stringify(over));
});

test('at her own baseline every bundled character is as she was: standing, springs, own small things, a tap, a taste, a stroke', async () => {
  for (const model of HURT_MODELS) {
    const baseline = { ...cardOf(model).baseline }, her = { baseline }, raw = { ...baseline };
    assert.ok(Object.values(baseline).some(value => value !== 50), `${model} is not simply 50`);
    const manner = herMannerNow(herView(her));
    assert.deepEqual(stanceManner(manner), stanceManner(raw), model);
    assert.deepEqual(moodMotion(manner), moodMotion(raw), model);
    assert.deepEqual(ownDoingsHear(herView(her)), { ...raw, A: 0.2, B: 0, M: 0 }, model);
    assert.equal(await tapped(her), await tapped({}), model);
    assert.deepEqual(tastes(her, 'loved', 0.3), tastes({}, 'loved', 0.3), model);
    assert.equal(stroked(her), 0, model);
  }
});
