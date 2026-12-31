// Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1957).
// T-1957: your gesture switch turned off for her model only took the V and the cheek rest out of her words; a reply that still named one raised
// her hand in the small window (24 of 30 frames). "Off" is now a hard stop before any hand request, on either hand, in both windows. And the first
// one's check-up card was used whatever model it was read for: on the first turn after a model change the old model's card left out what the new
// one can do (or offered what you switched off on it). Her card is now used only for the model she shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { beatOnAHand, handBeatsOff } from '../src/unbound/window-mode/beat-hand-side';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { BeatSituation } from '../electron/unbound/beat-situation';
import { unavailableBeatWords } from '../shared/behaviors/speech-beats/availability';
import { deriveModelCapabilities } from '../shared/stage';

const gates = { shown: true, asleep: false, armsHeld: false };
const ARMS = ['armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight'];
const profile = { morphs: {}, bones: { map: Object.fromEntries(ARMS.map((b, i) => [b, i + 1])) } };
const card = (choices: Record<string, string>) => deriveModelCapabilities(profile as never, choices as never, {});
function raised(beats: WindowBeats, frames = 60): { left: number; right: number } {
  const seen = { left: 0, right: 0 };
  for (let k = 0; k < frames; k++) {
    const hands = beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).hands;
    if (hands?.left) seen.left++;
    if (hands?.right) seen.right++;
  }
  return seen;
}

test('T-1957: your switch off is a hard stop before any hand request; an ability not known is not "off"', () => {
  assert.equal(handBeatsOff(card({ gesture: 'off' })), true);
  assert.equal(handBeatsOff(card({ gesture: 'on' })), false);
  assert.equal(handBeatsOff(card({})), false, 'no choice made');
  assert.equal(handBeatsOff(null), false, 'no card yet: the arm layer decides');
  for (const beat of [{ kind: 'hand-sign', sign: 'v' }, { kind: 'hand-face', where: 'cheek' }]) {
    assert.equal(beatOnAHand(beat, () => true, [], true), null, JSON.stringify(beat));
    assert.equal(beatOnAHand(beat, null, [], true), null, 'off even when the arm layer is not known');
  }
  const tilt = { kind: 'tilt' };
  assert.equal(beatOnAHand(tilt, () => true, [], true), tilt, 'a beat without a hand goes on');
});

test('T-1957, small window: with the switch off a V or a cheek rest raises no hand (it used to in 24 of 30 frames); on, as before', () => {
  for (const word of ['v', 'hand-cheek'] as const) {
    const off = new WindowBeats(); off.canDraw = () => true;
    assert.equal(off.play(word, gates, false, { arms: false, handsOff: true }), false, `${word}: not played`);
    assert.deepEqual(raised(off), { left: 0, right: 0 });
    const on = new WindowBeats(); on.canDraw = () => true;
    assert.equal(on.play(word, gates, false, { arms: true, handsOff: false }), true);
    assert.ok(raised(on).right > 20, `${word}: on, the right hand as before`);
  }
  const tilt = new WindowBeats();
  assert.equal(tilt.play('tilt', gates, false, { arms: false, handsOff: true }), true, 'her head tilt is not a hand');
});

test('T-1957, small window: her face reads your switch from the card in use (off: no hand; on or no choice: as before)', async () => {
  const { WindowFace } = await import('../src/unbound/window-mode/window-face');
  for (const [choices, played] of [[{ gesture: 'off' }, false], [{ gesture: 'on' }, true], [{}, true]] as const) {
    const face = new WindowFace();
    (face as unknown as { rig: object }).rig = {}; // a model drawn (the stage attaches its rig); only "shown" reads it here
    face.setCard(card(choices));
    face.beats.canDraw = () => true;
    assert.equal(face.speechBeat('v'), played, JSON.stringify(choices));
  }
});

test('T-1957, full screen: with the switch off her player hands nothing to the performer for a V (recorded as no hand); on, as before', () => {
  const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } }, home = { x: 0, z: -0.85 };
  const body = { sense: {} as never, setPoseTargets() {} };
  const run = (off: boolean) => {
    const generator = { generate: () => ({ ...REST_TARGETS }), reset() {} };
    const hands = { beat() {}, gate: (h: unknown) => h, beginning() {}, holding: [], animated() {}, canDrawHand: () => true, gestureOff: () => off };
    const player = new UnboundSpeechBeats(generator as never, () => {}, null, null, null, null, hands as never);
    player.receive({ id: 'r', type: 'beats', text: '', speechBeats: { beats: [{ word: 'v', at: 0 }] } } as never);
    player.receive({ id: 'r', type: 'delta', text: '好呀', rev: 1 } as never);
    for (let i = 0; i < 60; i++) player.frame(1 / 60, lens, home, body as never, true, gates);
    return player.played;
  };
  const off = run(true), on = run(false);
  assert.ok(off.includes('v:no-hand') && !off.includes('v'), off.join(', '));
  assert.ok(on.includes('v') && !on.includes('v:no-hand'), on.join(', '));
});

test('T-1957: the first one\'s card is used only for the model she shows (steps 17-19: the old model\'s "off" no longer takes words from the new one)', async () => {
  const views: Record<string, unknown> = {
    a: { modelUrl: 'a', profile, record: { choices: { gesture: 'off' }, haiku: {} } },
    b: { modelUrl: 'b', profile, record: { choices: { gesture: 'on' }, haiku: {} } },
  };
  let shown = 'a', answer: ((value: unknown) => void) | null = null;
  const situation = new BeatSituation({ state: () => 'normal', companionShown: () => true, view: () => null, asleep: () => false, armsHeld: () => false, inCall: () => false,
    card: () => shown === 'a' ? Promise.resolve(views.a) : new Promise(resolve => { answer = resolve; }), mainModel: () => shown });
  const words = () => unavailableBeatWords(situation.now()).filter(w => w === 'v' || w === 'hand-cheek').sort();
  situation.refresh(); await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(words(), ['hand-cheek', 'v'], 'a, switched off');
  shown = 'b'; // the model changed; b's card is still on its way
  assert.deepEqual(words(), [], 'b\'s first turn: a\'s card is not hers (it took both words away before)');
  answer!(views.b); await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(words(), [], 'b, read');
  shown = 'a'; // back to a (steps 10-11): until a's card is read again it is not known here; your "off" still stops her hands on the stage
  assert.deepEqual(words(), [], 'not b\'s card for a');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(words(), ['hand-cheek', 'v'], 'a read again: off');
});

// Codex T-1958: the small window's real frame loop (bundled Gene), the switch off and the reply's body still naming a V or a cheek rest. Before,
// the right wrist moved exactly as with the switch on (F6-118 written; 126.2° from a blank reply at its peak for the V, 62.6° for the cheek).
// Now the marker is refused before any hand request: frame for frame the same as a blank reply, and the arm layer is asked for no hand at all.
for (const fps of [30, 60] as const) {
  test(`T-1958, ${fps} fps, small window: the switch off, a V or cheek marker plays bit for bit as a blank reply and asks for no hand`, async () => {
    const { createHash } = await import('node:crypto');
    const { turnHandsRun } = await import('./helpers/turn-hands-run');
    const digest = (r: Awaited<ReturnType<typeof turnHandsRun>>) => createHash('sha256').update(Buffer.from(new Float64Array(r.frames.flatMap(x => x.pose)).buffer)).digest('hex');
    const blank = await turnHandsRun({ fps, beat: null, waveAt: null, seconds: 4, gestureOff: true });
    assert.equal(blank.handAsks, 0);
    for (const beat of ['v', 'hand-cheek'] as const) {
      const off = await turnHandsRun({ fps, beat, waveAt: null, seconds: 4, gestureOff: true });
      assert.equal(off.beatAccepted, false, `${beat}: not played`);
      assert.equal(off.handAsks, 0, `${beat}: no hand request`);
      assert.equal(digest(off), digest(blank), `${beat}: every bone as a blank reply`);
      const on = await turnHandsRun({ fps, beat, waveAt: null, seconds: 4 });
      assert.ok(on.beatAccepted === true && (on.handAsks ?? 0) > fps, `${beat}: on, her hand as before (${on.handAsks} requests)`);
    }
  });
}
