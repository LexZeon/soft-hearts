// One wrist, one owner, third round (docs/claude/2026-12-20-one-wrist-one-owner.md 第三轮; Codex T-1810): her greeting holds her right
// hand when a hand-by-her-face beat comes. The hand stays down (one owner), but the beat is not lost: her head leans a little toward that
// hand with the beat's own ease. A V already kept its tilt. Small window's real frame loop; Gene and Mumi; the pure marking for full screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion } from 'three';
import { turnHandsRun, type TurnHandsCase, type TurnHandsRun } from './helpers/turn-hands-run';
import { handHeldBeat, speechBeatShowcase } from '../src/unbound/speech-beat-player';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };
const DEG = 180 / Math.PI;
/** The largest turn of any bone between two runs at frame f (°). */
const apart = (a: TurnHandsRun, b: TurnHandsRun, f: number) => {
  const p = a.frames[f - 1].pose, q = b.frames[f - 1].pose;
  let most = 0;
  for (let i = 0; i < p.length; i += 4) most = Math.max(most, new Quaternion(p[i], p[i + 1], p[i + 2], p[i + 3]).angleTo(new Quaternion(q[i], q[i + 1], q[i + 2], q[i + 3])) * DEG);
  return most;
};

for (const model of ['Gene', 'Mumi'] as const) {
  test(`${model}: a cheek beat while her greeting holds the hand: the hand stays with the greeting, her head still leans`, async () => {
    const c: TurnHandsCase = { model, fps: 30, beat: null, waveAt: 0, beatTurn: 'r', waveTurn: 'r', seconds: 3.5 };
    const wave = await turnHandsRun(c), r = await turnHandsRun({ ...c, beat2: { word: 'hand-cheek', frame: 10 } });
    // Two runs of the same scene are not bone-identical before the beat (her idle life is not seeded per run): what the beat adds is
    // measured against that floor.
    let most = 0, early = 0, wristMm = 0;
    for (let f = 1; f <= r.frames.length; f++) { const d = apart(r, wave, f); if (f < 10) early = Math.max(early, d); else most = Math.max(most, d); wristMm = Math.max(wristMm, r.frames[f - 1].wrist.distanceTo(wave.frames[f - 1].wrist)); }
    say(`  ${model}: largest bone change vs the greeting alone ${most.toFixed(2)}° (before the beat ${early.toFixed(2)}°), wrist ${wristMm.toFixed(3)} mm, dropped ${JSON.stringify(r.dropped)}`);
    assert.deepEqual(r.reports.map(x => x.status), ['played']);
    assert.equal(r.frames.filter(x => x.wrote).length, 0, 'the hand stays with the greeting');
    assert.ok(most > early + 2, `her head leans (${most.toFixed(2)}° against ${early.toFixed(2)}° before the beat)`);
    assert.ok(wristMm < 0.5, `the greeting's hand as alone (${wristMm.toFixed(3)} mm)`);
  });
}

test('the marking: only a hand by her face whose hand is held; a V keeps its own tilt and is not marked', () => {
  assert.equal(handHeldBeat(speechBeatShowcase('hand-cheek'), ['right']).handHeld, true);
  assert.equal(handHeldBeat(speechBeatShowcase('hand-cheek'), ['left']).handHeld, undefined);
  assert.equal(handHeldBeat(speechBeatShowcase('hand-cheek'), []).handHeld, undefined);
  assert.equal(handHeldBeat(speechBeatShowcase('v'), ['right']).handHeld, undefined);
});
