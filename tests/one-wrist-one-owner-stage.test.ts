/**
 * One wrist, one owner on the small window's real frame loop (docs/claude/2026-12-20-one-wrist-one-owner.md), on the bundled public Gene at
 * 60 and 30 fps (tests/helpers/turn-hands-run.ts). Ported from Codex's probes, neutral names:
 *  - T-1734: in one reply her text carries a hand beat (a hand at her cheek, a V) and her tail asks for the wave at once (the wave's clip
 *    writes first), or the judgment asks for it 400 ms later (the beat's hand is already up). Before: both layers wrote her right wrist in
 *    the same frames for 33–38 frames at 30 fps and both answered "done"; the wrist ended up where neither puts it.
 *  - T-1736: simply making the clip give way ate the wave (the 400 ms one never wrote) and raised the wrist's speed on the way down.
 *  - T-1762 (round 2): the first round's wave still started while the cheek came down: 73 frames of both layers on one wrist.
 *  - T-1763: a new reply's wave met the old reply's hand: nothing waited.
 *  - T-1767: what the lowering left in the wave's first swing (wrist and palm, aligned on each one's first written frame).
 * Now: never a frame where both layers change the wrist; the beat is never cut short in its own reply and comes down its own way; the wave
 * starts once nothing is drawn, exactly as the wave alone started at that moment; no speed or step beyond what each motion shows alone.
 * One gesture alone is exactly as before (Gene, Mumi, One); an ask naming no reply meets the same owner (DeepSeek c627 §4).
 * TURN_HANDS_REPORT=1 prints the numbers in the record.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { HER_ACTION_DETAILS, HER_ACTION_KNOBS } from '../shared/actions';
import { LOWER_DOWN_MS } from '../src/unbound/window-mode/window-turn-hands';
import { FAKE_RIG_PREFIX, armSurprise, bothLayers, firstSwing, sharedWrites, turnHandsRun, wristApart, wristJerk, wristSpeeds, type TurnHandsCase, type TurnHandsRun } from './helpers/turn-hands-run';

const REPORT = process.env.TURN_HANDS_REPORT === '1';
const say = (line: string) => { if (REPORT) console.log(line); };
const T = 'reply-a';
type Case = Omit<TurnHandsCase, 'beatTurn' | 'waveTurn'> & { waveTurn?: string };
const same = (c: Case): TurnHandsCase => ({ waveTurn: T, ...c, beatTurn: T });
const before = (c: Case): TurnHandsCase => ({ ...c, gate: false });
const peak = (r: TurnHandsRun, fps: number) => Math.max(...wristSpeeds(r, fps));
const digest = (r: TurnHandsRun) => createHash('sha256').update(Buffer.from(new Float64Array(r.frames.flatMap(x => [...x.pose, x.wrist.x, x.wrist.y, x.wrist.z])).buffer)).digest('hex');
const answers = (r: TurnHandsRun) => r.reports.map(x => [x.status, x.detail, x.how ?? null] as const);
/** The wave alone, sent so its first written frame is `waveFrom` (the same moment, the same idle under it). */
async function waveAloneFrom(fps: 60 | 30, waveFrom: number, seconds: number): Promise<TurnHandsRun> {
  const ref = await turnHandsRun(same({ fps, beat: null, waveAt: 0.4, seconds: 1.5 }));
  const run = await turnHandsRun(same({ fps, beat: null, waveAt: (waveFrom - (ref.waveFrom - Math.round(0.4 * fps))) / fps, seconds }));
  assert.equal(run.waveFrom, waveFrom, 'aligned on the first written frame');
  return run;
}

for (const fps of [60, 30] as const) {
  const at33 = Math.round(33 / 30 * fps);
  for (const beat of ['hand-cheek', 'v'] as const) {
    test(`${fps} fps, ${beat} and the tail's wave at once: the wave wrote first and keeps the hand; the beat's hand is left out, no shared frame`, async () => {
      const now = await turnHandsRun(same({ fps, beat, waveAt: 0 })), was = await turnHandsRun(before({ fps, beat, waveAt: 0 }));
      const waveAlone = await turnHandsRun(same({ fps, beat: null, waveAt: 0 }));
      say(`  ${fps} fps tail ${beat}: shared ${sharedWrites(was)} -> ${sharedWrites(now)}, both layers ${bothLayers(was)} -> ${bothLayers(now)}, F33 from the wave alone ${wristApart(was, waveAlone, at33).toFixed(2)} -> ${wristApart(now, waveAlone, at33).toFixed(2)} mm, peak ${peak(was, fps).toFixed(1)} -> ${peak(now, fps).toFixed(1)} mm/s`);
      assert.ok(sharedWrites(was) >= Math.round(30 / 30 * fps), `before: the two layers shared the wrist (${sharedWrites(was)} frames)`);
      assert.equal(sharedWrites(now), 0, 'never both in one frame');
      assert.equal(bothLayers(now), 0, 'the reach never touches the waving wrist');
      assert.deepEqual(answers(now), [['played', '', null]], 'the wave: started once, at its first written frame');
      assert.equal(now.reports[0].f, 1);
      assert.deepEqual(now.dropped, [{ side: 'right', pose: beat === 'v' ? 'vsign' : 'cheek' }], 'the beat\'s hand: left out, on record');
      assert.equal(now.beatAccepted, true, 'the beat itself (face, head) was taken');
      for (const f of [at33, now.frames.length]) assert.ok(wristApart(now, waveAlone, f) < 1e-6, `F${f}: where the wave alone puts it`);
      assert.ok(peak(now, fps) <= peak(waveAlone, fps) + 1e-6, 'no speed beyond the wave alone');
    });
  }

  // The judgment 400 ms after the beat (its hand up), and during the beat's way down (it stops driving at about 1.47 s).
  for (const [name, beat, waveAt] of [['judgment 400 ms', 'hand-cheek', 0.4], ['V, judgment 400 ms', 'v', 0.4], ['during the way down, 1.6 s', 'hand-cheek', 1.6], ['late in the way down, 2.5 s', 'hand-cheek', 2.5]] as const) {
    test(`${fps} fps, the beat first and the wave ${name}: the beat is whole, its hand comes down its own way, the wave starts once nothing is drawn, as alone`, async () => {
      const c = { fps, beat, waveAt, seconds: 8 } as const;
      const now = await turnHandsRun(same(c)), was = await turnHandsRun(before(c));
      const beatAlone = await turnHandsRun(same({ fps, beat, waveAt: null, seconds: 8 })), waveAlone = await turnHandsRun(same({ fps, beat: null, waveAt, seconds: 8 }));
      const aligned = await waveAloneFrom(fps, now.waveFrom, 8), report = now.reports[0];
      const swingWas = firstSwing(was, waveAlone, fps), swingNow = firstSwing(now, aligned, fps);
      const drawnUntil = beatAlone.frames.filter(x => x.drawn).at(-1)!.f, drivenUntil = beatAlone.frames.filter(x => x.wrote).at(-1)!.f;
      say(`  ${fps} fps ${name}: shared ${sharedWrites(was)} -> ${sharedWrites(now)}, both layers ${bothLayers(was)} -> ${bothLayers(now)}, `
        + `peak ${peak(was, fps).toFixed(1)} -> ${peak(now, fps).toFixed(1)} (beat ${peak(beatAlone, fps).toFixed(1)}, wave ${peak(waveAlone, fps).toFixed(1)}), `
        + `point jerk ${wristJerk(was, fps).toFixed(1)} -> ${wristJerk(now, fps).toFixed(1)} (alone ${wristJerk(beatAlone, fps).toFixed(1)} / ${wristJerk(aligned, fps).toFixed(1)}), `
        + `R29c ${armSurprise(was).toFixed(3)} -> ${armSurprise(now).toFixed(3)}° (alone ${armSurprise(beatAlone).toFixed(3)} / ${armSurprise(aligned).toFixed(3)}), `
        + `first 0.6 s of the swing from the wave alone ${swingWas.mm.toFixed(1)} mm ${swingWas.deg.toFixed(1)}° -> ${swingNow.mm.toFixed(3)} mm ${swingNow.deg.toFixed(3)}°, `
        + `wave from F${was.waveFrom} -> F${now.waveFrom}, waited ${Math.round(report?.waitedMs ?? NaN)} ms; the beat alone drives to F${drivenUntil}, drawn to F${drawnUntil}`);
      assert.ok(bothLayers(was) >= Math.round(40 / 30 * fps), `before: both layers changed the wrist in ${bothLayers(was)} frames`);
      assert.equal(sharedWrites(now), 0);
      assert.equal(bothLayers(now), 0, 'never both layers on her wrist in one frame, the way down counted (T-1762)');
      assert.deepEqual(answers(now), [['played', '', 'after-hand']], 'not eaten (T-1736): started once, after the hand came down');
      assert.ok(report.waitedMs! > 0 && report.waitedMs! <= HER_ACTION_KNOBS.turnHandWaitMs, `waited ${report.waitedMs} ms, within the bound`);
      assert.equal(report.f, now.waveFrom, 'answered on its first written frame');
      assert.ok(Math.abs(report.waitedMs! - (report.f - (Math.round(waveAt * fps) - 1)) / fps * 1000) < 1, 'its time is from its arrival to that frame (started, not done)');
      for (let f = 1; f < now.waveFrom; f++) assert.ok(wristApart(now, beatAlone, f) < 1e-6, `F${f}: the beat exactly as alone (never cut short)`);
      assert.ok(now.waveFrom > drawnUntil, 'the wave\'s first frame after the arm layer drew nothing');
      assert.ok((drawnUntil - drivenUntil) / fps * 1000 < LOWER_DOWN_MS, `the way down (${Math.round((drawnUntil - drivenUntil) / fps * 1000)} ms) is within LOWER_DOWN_MS`);
      for (let f = now.waveFrom; f <= now.frames.length; f++) assert.ok(wristApart(now, aligned, f) < 1e-6, `F${f}: the wave exactly as alone from that moment`);
      assert.ok(swingNow.mm < 1e-6 && swingNow.deg < 1e-6, 'T-1767: nothing of the way down in the first swing, wrist or palm');
      assert.ok(peak(now, fps) <= Math.max(peak(beatAlone, fps), peak(waveAlone, fps)) + 1e-6, 'no wrist speed beyond each alone');
      assert.ok(wristJerk(now, fps) <= Math.max(wristJerk(beatAlone, fps), wristJerk(aligned, fps)) + 1e-6, 'no change of speed beyond each alone');
      assert.ok(armSurprise(now) <= Math.max(armSurprise(beatAlone), armSurprise(aligned)) + 1e-6, 'R29c: no unexpected step beyond each alone');
      assert.deepEqual(now.dropped, []);
    });
  }

  test(`${fps} fps, another reply (T-1763): a new reply begins at 0.3 s and its wave comes at 0.4 s: the old hand comes down from where it is, then the wave`, async () => {
    const c = { fps, beat: 'hand-cheek', waveAt: 0.4, newReplyAt: 0.3, waveTurn: 'reply-b', seconds: 8 } as const;
    const now = await turnHandsRun(same(c)), was = await turnHandsRun(before(c));
    const beatAlone = await turnHandsRun(same({ fps, beat: 'hand-cheek', waveAt: null, seconds: 8 })), waveAlone = await turnHandsRun(same({ fps, beat: null, waveAt: 0.4, seconds: 8 }));
    const aligned = await waveAloneFrom(fps, now.waveFrom, 8), swingNow = firstSwing(now, aligned, fps), swingWas = firstSwing(was, waveAlone, fps);
    const asked = Math.round(0.4 * fps);
    say(`  ${fps} fps new reply: shared ${sharedWrites(was)} -> ${sharedWrites(now)}, both layers ${bothLayers(was)} -> ${bothLayers(now)}, peak ${peak(was, fps).toFixed(1)} -> ${peak(now, fps).toFixed(1)} `
      + `(beat ${peak(beatAlone, fps).toFixed(1)}, wave ${peak(waveAlone, fps).toFixed(1)}), point jerk ${wristJerk(was, fps).toFixed(1)} -> ${wristJerk(now, fps).toFixed(1)}, R29c ${armSurprise(was).toFixed(3)} -> ${armSurprise(now).toFixed(3)}°, `
      + `first swing ${swingWas.mm.toFixed(1)} mm ${swingWas.deg.toFixed(1)}° -> ${swingNow.mm.toFixed(3)} mm ${swingNow.deg.toFixed(3)}°, wave from F${was.waveFrom} -> F${now.waveFrom}, waited ${Math.round(now.reports[0]?.waitedMs ?? NaN)} ms`);
    assert.ok(bothLayers(was) > 0);
    assert.equal(bothLayers(now), 0, 'never both layers on her wrist');
    assert.deepEqual(answers(now), [['played', '', 'after-hand']]);
    for (let f = 1; f < asked; f++) assert.ok(wristApart(now, beatAlone, f) < 1e-6, `F${f}: the old beat as alone until the new reply's wave asks`);
    assert.ok(wristApart(now, beatAlone, asked + 2) > 0, 'from then the old hand comes down');
    assert.ok(now.waveFrom < Math.round(3.5 * fps), `it did not wait for the old beat to finish (F${now.waveFrom})`);
    assert.ok(swingNow.mm < 1e-6 && swingNow.deg < 1e-6, 'the wave as alone from its first frame');
    assert.ok(peak(now, fps) <= Math.max(peak(beatAlone, fps), peak(waveAlone, fps)) + 1e-6, 'no wrist speed beyond each alone: the hand comes down by the ease every beat ends with');
    assert.ok(wristJerk(now, fps) <= Math.max(wristJerk(beatAlone, fps), wristJerk(aligned, fps)) + 1e-6);
    assert.ok(armSurprise(now) <= Math.max(armSurprise(beatAlone), armSurprise(aligned)) + 1e-6);
  });
}

test('30 fps, an older reply\'s wave arriving late meets the reply on screen: it waits for that beat (never both layers)', async () => {
  const c = { fps: 30, beat: 'hand-cheek', waveAt: 0.4, waveTurn: 'reply-old', seconds: 8 } as const;
  const now = await turnHandsRun(same(c)), beatAlone = await turnHandsRun(same({ fps: 30, beat: 'hand-cheek', waveAt: null, seconds: 8 }));
  assert.equal(bothLayers(now), 0);
  assert.deepEqual(answers(now), [['played', '', 'after-hand']]);
  for (let f = 1; f < now.waveFrom; f++) assert.ok(wristApart(now, beatAlone, f) < 1e-6, `F${f}`);
});

test('30 fps: the wave would wait too long (its cue nearly spent): not played, busy with the reason and the time; the beat goes on whole', async () => {
  const c = { fps: 30, beat: 'hand-cheek', waveAt: 0.4, cueLifeMs: 2_700 } as const;
  const now = await turnHandsRun(same(c)), beatAlone = await turnHandsRun(same({ fps: 30, beat: 'hand-cheek', waveAt: null }));
  assert.deepEqual(answers(now), [['busy', HER_ACTION_DETAILS.turnHand, 'timeout']]);
  assert.ok(now.reports[0].waitedMs! >= 200 && now.reports[0].waitedMs! < 400, `waited its 200 ms (${now.reports[0].waitedMs})`);
  assert.equal(now.waveFrom, 0, 'never written');
  assert.equal(digest(now), digest(beatAlone), 'the beat exactly as alone');
});

test('30 fps: an action naming no reply (the try button, the internal channel) waits for the hand as any other; a beat naming none still holds its hand', async () => {
  const c = { fps: 30, beat: 'hand-cheek', waveAt: 0.4, seconds: 6 } as const;
  const own = await turnHandsRun({ ...c, beatTurn: 'reply-a' });
  assert.equal(bothLayers(own), 0, 'the wave names no reply: the hand is the beat\'s all the same');
  assert.deepEqual(answers(own), [['played', '', 'after-hand']]);
  const untagged = await turnHandsRun({ ...c, waveTurn: 'reply-a' });
  assert.equal(bothLayers(untagged), 0, 'a beat of an older host (no reply) is still the hand\'s owner while drawn');
  assert.deepEqual(answers(untagged), [['played', '', 'after-hand']]);
});

test('one gesture alone is bit-identical with and without the gate: Gene, Mumi, One (a hand beat; the wave where the model plays it)', async () => {
  const rows: string[] = [];
  for (const [model, fps] of [['Gene', 60], ['Gene', 30], ['Mumi', 30], ['One', 30]] as const) {
    for (const [beat, waveAt] of [['hand-cheek', null], ['v', null], [null, 0]] as const) {
      const c = { model, fps, beat, waveAt, seconds: 2.5 };
      const was = await turnHandsRun(before(c)), now = await turnHandsRun(same(c));
      assert.equal(digest(now), digest(was), `${model} ${fps} fps ${beat ?? 'wave'}`);
      assert.deepEqual(answers(now), answers(was));
      rows.push(`${model} ${fps} ${beat ?? 'wave'}: ${was.reports.map(x => x.status).join(',') || 'no action'}`);
    }
  }
  say(`  bit-identical: ${rows.join('; ')}`);
});

test('fake rigs (model-general): a right hand without fingers is never drawn by the arm layer, so it holds nothing and the wave is not delayed; with no right forearm the wave plays on the left (round 4)', async () => {
  const hide = (part: RegExp) => (data: { bones: { name: string }[] }) => { for (const b of data.bones) if (part.test(b.name)) b.name = FAKE_RIG_PREFIX + b.name; };
  const noFingers = hide(/^右(親指|人指|中指|薬指|小指)/), oneArm = hide(/^右(腕捩|ひじ|手捩|手首|親指|人指|中指|薬指|小指)/);
  for (const beat of ['hand-cheek', 'v'] as const) {
    const c = { fps: 30, beat, waveAt: 0.4, seconds: 4 } as const;
    const now = await turnHandsRun(same({ ...c, edit: noFingers })), was = await turnHandsRun(before({ ...c, edit: noFingers }));
    assert.equal(now.frames.filter(x => x.wrote).length, 0, `${beat}: the arm layer draws nothing on a hand without fingers`);
    assert.deepEqual(answers(now), [['played', '', null]], 'nothing held it');
    assert.equal(now.waveFrom, was.waveFrom, 'not delayed');
    assert.equal(digest(now), digest(was));
    // Finger ownership round 4 (Codex T-1946): with no right forearm her greeting waves the whole left arm (it was missing); the beat went
    // to the left hand already (round 3), so the two share that hand by the same registry: never both on the right, the wave plays.
    const armless = await turnHandsRun(same({ ...c, edit: oneArm }));
    assert.deepEqual(armless.reports.map(x => x.status), ['played'], `${beat}: one arm: the wave on the left`);
    assert.equal(armless.frames.filter(x => x.wrote).length, 0, `${beat}: nothing on the right hand`);
  }
});

test('30 fps, two hand beats in one reply (Codex T-1769, T-1774): the hand is held while a request waits for it, while the old pose comes down and while it drives; one empty frame is not a free hand', async () => {
  const run = (word: 'v' | 'hand-cheek', frame: number, waveAt: number | null, gate = true) =>
    turnHandsRun({ ...(gate ? same({ fps: 30, beat: 'hand-cheek', waveAt, seconds: 9 }) : before({ fps: 30, beat: 'hand-cheek', waveAt, seconds: 9 })), beat2: { word, frame } });
  // The cheek, then a V at F27: since wrist round 3 the V takes the hand over from where the cheek has it (arm-handoff.ts gestureTakesOver;
  // before, the cheek came down first and the V's turn passed before it was drawn, T-1769). The hand is now up until the V is done. 3B: the
  // wait's bound (turnHandWaitMs) counts only the time the hand comes down, not the time her reply's gestures are really up, so the wave asked
  // at 0.4 s (skipped at its bound in 3A) and the one asked at F72 both wait for all of it and start once nothing is drawn. Never both layers,
  // and the two beats exactly as alone until the wave starts.
  const alone = await run('v', 27, null), drawnUntil = alone.frames.filter(x => x.drawn).at(-1)!.f;
  for (const waveAt of [0.4, 72 / 30]) {
    const now = await run('v', 27, waveAt), was = await run('v', 27, waveAt, false);
    say(`  cheek then V, wave at ${waveAt.toFixed(2)} s: both layers ${bothLayers(was)} -> ${bothLayers(now)}, wave from F${was.waveFrom} -> F${now.waveFrom} (drawn to F${drawnUntil}), ${JSON.stringify(answers(now))} ${Math.round(now.reports[0].waitedMs!)} ms`);
    assert.ok(bothLayers(was) > 0);
    assert.equal(bothLayers(now), 0);
    assert.deepEqual(answers(now), [['played', '', 'after-hand']], 'the wave plays after the V (3B: the V being up does not count against its bound)');
    assert.ok(now.waveFrom > drawnUntil);
    for (let f = 1; f < (now.waveFrom || now.frames.length); f++) assert.ok(wristApart(now, alone, f) < 1e-6, `F${f}: the two beats as alone`);
  }
  // The cheek again at F41: its request is out for one frame (F46) while the hand is still up (weight about 0.96): not free. The two
  // beats together hold the hand; the wave waits for both (3B: their time up is not counted against its bound) and plays after, the beats as alone until then.
  const twice = await run('hand-cheek', 41, 0.4), twiceWas = await run('hand-cheek', 41, 0.4, false), twiceAlone = await run('hand-cheek', 41, null);
  const wrote = twice.frames.filter(x => x.wrote).map(x => x.f), gaps = wrote.filter((x, i) => i && x !== wrote[i - 1] + 1);
  say(`  cheek twice: both layers ${bothLayers(twiceWas)} -> ${bothLayers(twice)}, request gap at F${gaps.join(',')}, ${JSON.stringify(answers(twice))} ${Math.round(twice.reports[0].waitedMs!)} ms at F${twice.reports[0].f}`);
  assert.ok(gaps.length > 0, 'the request does leave for a frame');
  assert.equal(bothLayers(twice), 0);
  assert.deepEqual(answers(twice), [['played', '', 'after-hand']]);
  assert.ok(twice.waveFrom > twiceAlone.frames.filter(x => x.drawn).at(-1)!.f, 'after the arm layer drew nothing');
  for (let f = 1; f < twice.waveFrom; f++) assert.ok(wristApart(twice, twiceAlone, f) < 1e-6, `F${f}: the two beats as alone`);
});

test('30 fps, slow clip loads (Codex T-1778): two empty frames are no free hand either; a load that comes back late is answered at her first written frame; a hand raised again while the clip loads is waited for again', async () => {
  const run = (load: number, beat2?: number) => turnHandsRun(same({ fps: 30, beat: 'hand-cheek', waveAt: 0.4, seconds: 9, loadFrames: load, ...(beat2 ? { beat2: { word: 'hand-cheek' as const, frame: beat2 } } : {}) }));
  const arrival = Math.round(0.4 * 30) - 1; // the clock frame the wave came on (its first frame is the next)
  const twiceDrawn = (await turnHandsRun(same({ fps: 30, beat: 'hand-cheek', waveAt: null, seconds: 9, beat2: { word: 'hand-cheek', frame: 42 } }))).frames.filter(x => x.drawn).at(-1)!.f;
  for (const load of [0, 1, 3]) {
    const r = await run(load, 42);
    say(`  cheek twice (F42), load ${load} frames: both layers ${bothLayers(r)}, ${JSON.stringify(answers(r))} at F${r.reports[0].f}`);
    assert.equal(bothLayers(r), 0);
    // 3B: the second cheek's time up is not counted against the wave's bound: it waits for both and plays once nothing is drawn.
    assert.deepEqual(answers(r), [['played', '', 'after-hand']], `load ${load}: the second cheek keeps the hand, the wave plays after it`);
    assert.ok(r.waveFrom > twiceDrawn, `after the second cheek is drawn to its end (F${twiceDrawn})`);
  }
  for (const load of [5, 40]) {
    const r = await run(load), told = r.reports[0];
    say(`  load ${load} frames after the hand is down: wave from F${r.waveFrom}, told ${Math.round(told.waitedMs!)} ms at F${told.f}`);
    assert.equal(bothLayers(r), 0);
    assert.deepEqual(answers(r), [['played', '', 'after-hand']]);
    assert.equal(told.f, r.waveFrom, 'answered on the frame she first moves');
    assert.ok(Math.abs(told.waitedMs! - (r.waveFrom - arrival) * 1000 / 30) < 1, 'the time is to that frame, not to when it was let through');
  }
  // The hand is down at F119 and the wave is let through (its clip takes 5 frames). A new cheek of the same reply sent at F118 is drawn
  // from F124, before the clip is back: the wave re-checks before it starts and waits again (here past its bound: skipped once). One sent
  // at F121 is first asked for after the wave started: the wave holds the hand and the cheek's request on it is left out.
  const again = await run(5, 118), later = await run(5, 121);
  say(`  cheek again while loading: F118 -> ${JSON.stringify(answers(again))} at F${again.reports[0].f}, F121 -> wave from F${later.waveFrom}, left out ${JSON.stringify(later.dropped)}`);
  assert.equal(bothLayers(again), 0);
  assert.deepEqual(answers(again), [['busy', HER_ACTION_DETAILS.turnHand, 'timeout']]);
  assert.equal(again.waveFrom, 0);
  assert.equal(bothLayers(later), 0);
  assert.deepEqual(answers(later), [['played', '', 'after-hand']]);
  assert.deepEqual(later.dropped, [{ side: 'right', pose: 'cheek' }]);
});
