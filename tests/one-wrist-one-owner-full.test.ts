/**
 * One wrist, one owner out in full-screen Unbound (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1764, T-1765), on the page's own
 * frame order with the bundled public Gene at 60 and 30 fps (tests/helpers/turn-hands-full.ts). Before: the page's beats never asked anyone;
 * with her reply's hand beat (a hand at her cheek, a V) and the tail's or the judgment's wave of the same reply, both layers wrote her right
 * wrist for 38 frames at 30 fps, and the wave moved her hand while her words were still held back by the opening (she turns to you first).
 * Now the same registry as the small window: her action of a reply waits for its words, then whoever holds the hand first keeps it; a hand
 * already up is the beat's until it is down. TURN_HANDS_REPORT=1 prints the numbers in the record.
 * Third round (Codex T-1809): a hand beat the player took is the hand's owner from then (before its hand rises 0.2 s later), so the wave of the
 * same reply waits for the beat's hand to come down instead of leaving the beat out; the beat is whole.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { HER_ACTION_KNOBS } from '../shared/actions';
import { fullTurnRun, type FullTurnCase, type FullTurnRun } from './helpers/turn-hands-full';
import { armSurprise, bothLayers, sharedWrites, wristJerk, wristSpeeds } from './helpers/turn-hands-run';

const REPORT = process.env.TURN_HANDS_REPORT === '1';
const say = (line: string) => { if (REPORT) console.log(line); };
const peak = (r: FullTurnRun, fps: number) => Math.max(...wristSpeeds(r, fps));
const answers = (r: FullTurnRun) => r.reports.map(x => [x.status, x.how ?? null] as const);
const digest = (r: FullTurnRun) => createHash('sha256').update(Buffer.from(new Float64Array(r.frames.flatMap(x => x.pose)).buffer)).digest('hex');
const pair = async (c: FullTurnCase) => ({ now: await fullTurnRun(c), was: await fullTurnRun({ ...c, gate: false }) });

for (const fps of [60, 30] as const) {
  const seconds = 6;
  for (const [name, beat, waveAt] of [['the tail\'s wave with her words', 'hand-cheek', 0], ['a V and the tail\'s wave', 'v', 0], ['the judgment\'s wave 400 ms later', 'hand-cheek', 0.4]] as const) {
    test(`full screen ${fps} fps, ${name}: the wave waits for her words and then for the beat's hand (third round); the beat is whole; never both layers`, async () => {
      const { now, was } = await pair({ fps, beat, waveAt, seconds });
      const waveAlone = await fullTurnRun({ fps, beat: null, waveAt, seconds }), beatAlone = await fullTurnRun({ fps, beat, waveAt: null, seconds });
      say(`  full ${fps} fps ${name}: shared ${sharedWrites(was)} -> ${sharedWrites(now)}, both layers ${bothLayers(was)} -> ${bothLayers(now)}, wave from F${was.waveFrom} -> F${now.waveFrom} `
        + `(her words F${now.wordsAt}), peak ${peak(was, fps).toFixed(1)} -> ${peak(now, fps).toFixed(1)} (wave ${peak(waveAlone, fps).toFixed(1)}, beat ${peak(beatAlone, fps).toFixed(1)}) mm/s, `
        + `R29c ${armSurprise(was).toFixed(3)} -> ${armSurprise(now).toFixed(3)}°, answered ${JSON.stringify(now.reports.map(x => [x.status, x.how, Math.round(x.waitedMs ?? 0)]))}`);
      assert.ok(sharedWrites(was) >= Math.round(30 / 30 * fps), `before: both wrote her wrist in ${sharedWrites(was)} frames`);
      assert.ok(was.waveFrom < was.wordsAt, 'before: her hand moved before her words came out (T-1764)');
      assert.equal(sharedWrites(now), 0);
      assert.equal(bothLayers(now), 0, 'never both layers on her wrist in one frame');
      assert.ok(now.waveFrom > now.wordsAt, `her hand moves only after her words came out (wave F${now.waveFrom}, words F${now.wordsAt})`);
      assert.deepEqual(answers(now), [['played', 'after-hand']], 'started once, after the beat\'s hand came down, and answered as such');
      assert.equal(now.reports[0].f, now.waveFrom, 'answered on its first written frame');
      assert.deepEqual(now.dropped, [], 'the beat whole (third round, Codex T-1809)');
      assert.ok(now.waveFrom > beatAlone.frames.filter(x => x.drawn).at(-1)!.f, 'after the arm layer drew nothing');
      assert.ok(peak(now, fps) <= Math.max(peak(waveAlone, fps), peak(beatAlone, fps)) + 2, 'no wrist speed beyond each alone (her head\'s tilt of the beat still plays)');
      assert.ok(wristJerk(now, fps) <= Math.max(wristJerk(waveAlone, fps), wristJerk(beatAlone, fps)) * 1.05 + 1e-6);
    });
  }

  test(`full screen ${fps} fps, the judgment's wave while the beat's hand is up (1.6 s): it waits until the hand is down, as in the window`, async () => {
    const c = { fps, beat: 'hand-cheek', waveAt: 1.6, seconds: 7 } as const;
    const { now, was } = await pair(c);
    const beatAlone = await fullTurnRun({ ...c, waveAt: null }), waveAlone = await fullTurnRun({ ...c, beat: null });
    say(`  full ${fps} fps hand up: shared ${sharedWrites(was)} -> ${sharedWrites(now)}, both layers ${bothLayers(was)} -> ${bothLayers(now)}, wave from F${was.waveFrom} -> F${now.waveFrom}, `
      + `peak ${peak(was, fps).toFixed(1)} -> ${peak(now, fps).toFixed(1)} (beat ${peak(beatAlone, fps).toFixed(1)}, wave ${peak(waveAlone, fps).toFixed(1)}), waited ${Math.round(now.reports[0]?.waitedMs ?? NaN)} ms`);
    assert.ok(bothLayers(was) > 0);
    assert.equal(bothLayers(now), 0);
    assert.deepEqual(answers(now), [['played', 'after-hand']]);
    assert.ok(now.reports[0].waitedMs! <= HER_ACTION_KNOBS.turnHandWaitMs);
    const drawnUntil = beatAlone.frames.filter(x => x.drawn).at(-1)!.f;
    assert.ok(now.waveFrom > drawnUntil, 'after the arm layer drew nothing');
    for (let f = 1; f < now.waveFrom; f++) assert.ok(now.frames[f - 1].wrist.distanceTo(beatAlone.frames[f - 1].wrist) < 1e-6, `F${f}: the beat as alone`);
    assert.ok(peak(now, fps) <= Math.max(peak(beatAlone, fps), peak(waveAlone, fps)) + 1e-6);
  });
}

// Finger ownership round 4 (DeepSeek c611 §5): the cheek no longer goes head-only to the hand the wave holds: it goes to her free left hand. The
// right wrist stays the wave's: no right-hand request from the arm layer while the wave plays (the arm layer, drawing the left, touches the
// right by a hair at most).
test('full screen 30 fps, the opening off: the tail\'s wave with her words starts at once and keeps the hand (nothing to wait for); the cheek on the left', async () => {
  const { now, was } = await pair({ fps: 30, beat: 'hand-cheek', waveAt: 0, opening: false, seconds: 5 });
  assert.ok(sharedWrites(was) > 0);
  assert.equal(sharedWrites(now), 0);
  const touch = Math.max(0, ...now.frames.filter(x => x.wav > 0).map(x => x.arm)), left = (now as unknown as { armL: number[] }).armL.filter(v => v > 1e-3).length;
  say(`  opening off: the cheek on the left hand ${left} frames; the arm layer touched the right wrist by ${touch.toFixed(3)}° at most while the wave played`);
  assert.ok(touch < 0.5, `the right wrist is the wave's (${touch.toFixed(3)}°)`);
  assert.ok(left > 20, `the cheek on the left hand (${left} frames)`);
  assert.equal(now.waveFrom, was.waveFrom, 'as early as before');
  assert.deepEqual(answers(now), [['played', null]]);
});

test('full screen 30 fps: her wave alone waits for her words and is not dropped when her reply begins; one gesture alone is as before; a wave naming no reply waits for the hand only', async () => {
  const alone = await fullTurnRun({ fps: 30, beat: null, waveAt: 0, seconds: 4 });
  assert.deepEqual(answers(alone), [['played', 'after-words']], 'her reply beginning does not drop its own waiting wave');
  assert.ok(alone.waveFrom > alone.wordsAt);
  for (const c of [{ fps: 30, beat: 'hand-cheek', waveAt: null }, { fps: 30, beat: 'v', waveAt: null }, { fps: 30, beat: null, waveAt: 0, waveTurn: false }] as const) {
    const { now, was } = await pair({ ...c, seconds: 4 });
    assert.equal(digest(now), digest(was), JSON.stringify(c));
  }
  const own = await fullTurnRun({ fps: 30, beat: 'hand-cheek', waveAt: 1.2, waveTurn: false, seconds: 7 });
  assert.equal(bothLayers(own), 0); assert.deepEqual(answers(own), [['played', 'after-hand']]);
});
