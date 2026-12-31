// One wrist, one owner, third round, full screen (docs/claude/2026-12-20-one-wrist-one-owner.md 第三轮; Codex T-1809, T-1812). A hand beat
// the player took raises its hand 0.2 s later (the performer's lead); a greeting cue of the same reply arriving in between used to take the
// hand first and leave the beat out (T-1809: the cue decided at F22 left the cheek with 0 frames, at F23 the cheek had 38). The hand is the
// beat's from the moment it is taken, so the greeting waits for it, and the reply's own gesture is never lost. The lighter hug and a
// greeting never both move her arms (T-1812): the hug's arms stay out while the greeting holds a hand and come back eased after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun, type FullTurnCase, type FullTurnRun } from './helpers/turn-hands-full';
import { FAKE_RIG_PREFIX } from './helpers/turn-hands-run';
import { BEAT_CLAIM_CAP_MS, BEAT_CLAIM_MS, TurnHands } from '../src/unbound/window-mode/window-turn-hands';
import { HER_ACTION_SPECS, type HerActionCue } from '../shared/actions';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };
const writes = (r: FullTurnRun) => r.frames.filter(x => x.act).length;
const armFrames = (r: FullTurnRun) => r.frames.filter(x => x.wrote).length;
const both = (r: FullTurnRun) => r.frames.filter(x => x.arm > 0 && x.wav > 0).length;
const leftBoth = (r: FullTurnRun) => r.frames.filter((x, i) => x.wav > 0 && r.armL[i] > 0).length;

for (const fps of [30, 60] as const) {
  test(`${fps} fps, full screen: a greeting cue arriving between the beat taken and its hand rising waits; the cheek and the V are whole (Codex T-1809)`, async () => {
    const k = fps / 30;
    for (const beat of ['hand-cheek', 'v'] as const) {
      const alone = await fullTurnRun({ fps, beat, waveAt: null, seconds: 9 });
      for (const at of [19, 22, 23, 31, 36]) {
        const c: FullTurnCase = { fps, beat, waveAt: null, waveFrame: at * k, seconds: 9 };
        const r = await fullTurnRun(c);
        say(`  ${fps} fps ${beat}, cue F${at * k} (words F${r.wordsAt}): beat ${armFrames(r)} frames (alone ${armFrames(alone)}), dropped ${JSON.stringify(r.dropped)}, wave F${r.waveFrom} ${writes(r)} frames, ${JSON.stringify(r.reports.map(x => [x.status, x.how, Math.round(x.waitedMs ?? 0)]))}`);
        assert.equal(r.dropped.length, 0, `${beat} cue F${at * k}: the beat is not left out`);
        assert.equal(armFrames(r), armFrames(alone), 'the beat whole');
        assert.equal(both(r), 0, 'never both on the wrist');
        assert.deepEqual(r.reports.map(x => [x.status, x.how]), [['played', 'after-hand']], 'the greeting after the hand came down');
        assert.ok(r.waveFrom > r.frames.filter(x => x.wrote).at(-1)!.f, 'it started once the beat\'s hand was done');
      }
    }
  });
}

test('full screen: a hand without fingers is never claimed (its beat never holds it): the greeting is not delayed', async () => {
  const noFingers = (data: { bones: { name: string }[] }) => { for (const b of data.bones) if (/^右(親指|人指|中指|薬指|小指)/.test(b.name)) b.name = FAKE_RIG_PREFIX + b.name; };
  const r = await fullTurnRun({ fps: 30, beat: 'hand-cheek', waveAt: null, waveFrame: 22, seconds: 7, edit: noFingers });
  const wave = await fullTurnRun({ fps: 30, beat: null, waveAt: null, waveFrame: 22, seconds: 7, edit: noFingers });
  assert.equal(armFrames(r), 0);
  assert.equal(r.waveFrom, wave.waveFrom, `as the greeting alone (F${r.waveFrom})`);
});

test('a claim whose animation never runs (the page hidden) still ends, at BEAT_CLAIM_CAP_MS (Codex T-1930)', () => {
  let now = 0;
  const turns = new TurnHands({ scope: () => 'her\u0000t1', actionLive: () => false, now: () => now, armsDrawn: () => false });
  turns.turn('A'); turns.beat('A', true, [{ side: 'right', pose: 'cheek' }]);
  const told: string[] = [];
  const cue: HerActionCue = { id: 'wave-a', action: 'hello-wave', at: 0, expiresAt: 20000, turn: 'A' };
  turns.held(cue, HER_ACTION_SPECS['hello-wave'], 0, 0, ms => told.push(`resumed ${ms}`), () => told.push('busy'));
  for (let t = 33; t < BEAT_CLAIM_CAP_MS - 100; t += 33) { now = t; turns.settle(); turns.tick(t, true, false); turns.gate(null); }
  assert.deepEqual(told, [], 'held while the clock is inside the cap');
  for (let t = BEAT_CLAIM_CAP_MS; t < BEAT_CLAIM_CAP_MS + 100; t += 33) { now = t; turns.settle(); turns.tick(t, true, false); turns.gate(null); }
  assert.equal(told.length, 1);
});

test('the claim lasts until its request comes, at most BEAT_CLAIM_MS (a revoked beat frees the hand)', () => {
  let now = 0;
  const turns = new TurnHands({ scope: () => 'her\u0000t1', actionLive: () => false, now: () => now, armsDrawn: () => false });
  const frame = (t: number) => { turns.animated(t - now); now = t; turns.settle(); turns.tick(t, true, false); turns.gate(null); };
  turns.turn('A'); turns.beat('A', true, [{ side: 'right', pose: 'cheek' }]);
  const told: string[] = [];
  const cue: HerActionCue = { id: 'wave-a', action: 'hello-wave', at: 0, expiresAt: 8000, turn: 'A' };
  assert.equal(turns.held(cue, HER_ACTION_SPECS['hello-wave'], 0, 0, ms => told.push(`resumed ${ms}`), () => told.push('busy')), true, 'it waits for the claimed hand');
  for (let t = 33; t < BEAT_CLAIM_MS; t += 33) frame(t);
  assert.deepEqual(told, [], 'still claimed');
  frame(BEAT_CLAIM_MS + 33); frame(BEAT_CLAIM_MS + 66);
  assert.equal(told.length, 1);
  assert.match(told[0], /^resumed /, 'the claim ran out with no request: the greeting goes on');
});

for (const fps of [30, 60] as const) {
  test(`${fps} fps, full screen: the lighter hug and a greeting of the same reply never both move her arms (Codex T-1812); the hug's arms come back eased after it`, async () => {
    for (const waveAt of [0, 0.4]) {
      const r = await fullTurnRun({ fps, beat: 'hug', waveAt, seconds: 10 });
      const last = r.frames.filter(x => x.act).at(-1)!.f;
      // The way back: from the first frame her left arm moves again after it, how many frames to 10% and to 90% of where it settles.
      const after = r.armL.slice(last), plateau = Math.max(...after), at = (x: number) => after.findIndex(v => v >= x * plateau);
      const rise = at(0.9) - at(0.1);
      say(`  ${fps} fps hug + greeting at ${waveAt} s: wave F${r.waveFrom}-${last}, right both ${both(r)}, left both ${leftBoth(r)}, dropped ${JSON.stringify(r.dropped)}, arms back from F${r.frames.find(x => x.f > last && x.wrote)?.f}, back over ${rise} frames from 10% to 90% (${after[at(0.1)].toFixed(2)}° then ${plateau.toFixed(2)}°)`);
      assert.deepEqual(r.reports.map(x => x.status), ['played']);
      assert.equal(both(r), 0, 'right wrist: one owner');
      assert.equal(leftBoth(r), 0, 'left arm: the hug\'s arms are out while the greeting plays (never half a hug)');
      assert.equal(r.dropped.length, 0);
      assert.ok(r.frames.some(x => x.f > last && x.wrote), 'the hug\'s arms come back after it');
      assert.ok(after[at(0.1)] <= 0.2 * plateau && rise >= Math.round(0.15 * fps), `eased back over the 0.4 s gate (IN_PLACE.armsGateS; 10% to 90% in about 0.22 s), not at once: ${rise} frames`);
    }
  });
}
