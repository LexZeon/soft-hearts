// One wrist, one owner, round 3C, full screen (Codex T-1930): a hand beat the player took holds her hand for BEAT_CLAIM_MS of the frame clock,
// but its request comes after the animation's own lead (0.2 s), and the animation advances at most 100 ms of a long frame. One long frame
// between taking the beat and the first lift used to let the claim run out before the request: the same line's wave then moved first and the
// gesture (the V, the cheek) was blocked for its whole request. The claim also counts the animation's own time, so the beat's request comes
// and the wave waits for the hand as it does without the hitch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun, REPLY_AT_S } from './helpers/turn-hands-full';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';
import { unboundSpeechBeats } from '../src/unbound/speech-beat-player';

const armFrames = (r: { frames: { wrote: boolean }[] }) => r.frames.filter(x => x.wrote).length;
const both = (r: { frames: { arm: number; wav: number }[] }) => r.frames.filter(x => x.arm > 0 && x.wav > 0).length;

test('30 fps, full screen: one long frame after the beat was taken does not let the same line\'s wave take the hand first (Codex T-1930)', async () => {
  const replyFrame = Math.round(REPLY_AT_S * 30);
  for (const beat of ['v', 'hand-cheek'] as const) {
    for (const long of [replyFrame + 14, replyFrame + 16, replyFrame + 18, replyFrame + 21]) { // the beat is taken about F30 (the opening holds her words for a moment)
      const hitch = { frame: long, ms: 500 };
      const alone = await fullTurnRun({ fps: 30, beat, waveAt: null, seconds: 9, longFrame: hitch });
      for (const after of [1, 2, 4]) {
        const r = await fullTurnRun({ fps: 30, beat, waveAt: null, waveFrame: long + after, seconds: 9, longFrame: hitch });
        const tag = `${beat}, long frame F${long}, cue F${long + after}`;
        assert.equal(r.dropped.length, 0, `${tag}: the beat is not left out`);
        assert.equal(armFrames(r), armFrames(alone), `${tag}: the gesture is whole (${armFrames(r)} frames, alone ${armFrames(alone)})`);
        assert.equal(both(r), 0, `${tag}: never both on the wrist`);
        assert.deepEqual(r.reports.map(x => x.status), ['played'], `${tag}: the wave still plays, after the hand`);
      }
    }
  }
});

test('the beats player tells the hands how much animation each frame ran, capped as its own step (Codex T-1930)', () => {
  const ran: number[] = [];
  const hands = { beat() {}, gate: (own: unknown) => own, beginning() {}, holding: [], animated: (ms: number) => { ran.push(ms); } } as never;
  const player = unboundSpeechBeats(new ProceduralGenerator(), { dropWaitingMouth() {}, turnHands: hands }, null);
  const body = { sense: null, setPoseTargets() {} } as never, home = { x: 0, z: 0 };
  player.frame(1 / 30, { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } } as never, home, body, true);
  player.frame(0.5, { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } } as never, home, body, true); // one long frame
  assert.deepEqual(ran.map(Math.round), [33, 100], 'a long frame adds the animation cap, not the clock');
});
