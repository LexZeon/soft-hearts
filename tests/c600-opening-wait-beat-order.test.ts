// c600 item 5 (Codex T-1326): while the opening wait holds reply A's text and end, reply B's first beat used to bypass the gate and reach the
// performer first; B's first character then flushed A's held events, the performer switched to A and recorded B as gone, so B's tilt never played.
// One reply's beats and text keep their order relative to an earlier reply's held events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { REST_TARGETS, type MotionRequest } from '../src/unbound/motion/generator';
import { bubbleLink } from '../src/unbound/bubble-link';
import { Director } from '../src/unbound/director/director';
import { SpeechBeat, SpeechBubbleGate } from '../src/unbound/director/speech-beat';
import type { UnboundBubble } from '../shared/unbound/scene';

const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
const home = { x: 0, z: -0.85 };
const body = { sense: { head: null, root: { heading: 0 } } as never, setPoseTargets() {} };
const gates = { shown: true, asleep: false, armsHeld: false };
const world = { lens, home } as never;
const tiltBeat = { id: 'B', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } } as unknown as UnboundBubble;

function page(opening: boolean) {
  let frame = 0; let tilt = 0; let firstTilt: number | null = null;
  const sunk: string[] = [];
  const generator = { generate: (request: MotionRequest) => { tilt = Math.max(tilt, Math.abs((request.intent as { tilt?: number }).tilt ?? 0)); return { ...REST_TARGETS }; }, reset() {} };
  const beats = new UnboundSpeechBeats(generator as never);
  const speech = new SpeechBeat(); speech.enabled = opening;
  const director = new Director([], generator as never, () => {}, speech);
  const gate = new SpeechBubbleGate(speech, value => { sunk.push(`${value.id}:${value.type}`); beats.receive(value); });
  const link = bubbleLink({ director, gate, beats, her: { replyMoved() {} } as never });
  director.frame(0, world, body as never);
  const tick = (n: number) => { for (let i = 0; i < n; i++) {
    director.frame(1 / 60, world, body as never); gate.poll();
    tilt = 0; beats.frame(1 / 60, lens, home, body, !director.active && gate.holding === 0, gates);
    if (tilt > 0 && firstTilt === null) firstTilt = frame;
    frame++;
  } };
  return { link, tick, sunk, firstTilt: () => firstTilt, actor: () => (beats as unknown as { replyId: string | null }).replyId };
}

for (const end of ['done', 'error'] as const) {
  test(`B's first beat is not lost while A's text and ${end} wait in the opening wait`, () => {
    const p = page(true);
    p.link({ id: 'A', type: 'delta', text: '甲', rev: 1 } as UnboundBubble); p.tick(8);
    p.link({ id: 'A', type: end, text: '' } as UnboundBubble); p.tick(4);
    p.link(tiltBeat);
    p.link({ id: 'B', type: 'delta', text: '乙', rev: 1 } as UnboundBubble);
    p.tick(60);
    assert.notEqual(p.firstTilt(), null, "B's tilt never played");
    assert.equal(p.actor(), 'B');
    const order = p.sunk.join(' ');
    assert.ok(order.indexOf('A:delta') < order.indexOf('B:delta'), order);
  });
}

test('with the opening wait off nothing changes: the beat goes straight to B', () => {
  const p = page(false);
  p.link({ id: 'A', type: 'delta', text: '甲', rev: 1 } as UnboundBubble); p.tick(8);
  p.link({ id: 'A', type: 'done', text: '' } as UnboundBubble); p.tick(4);
  p.link(tiltBeat); p.link({ id: 'B', type: 'delta', text: '乙', rev: 1 } as UnboundBubble); p.tick(30);
  assert.notEqual(p.firstTilt(), null);
});

test("B's own beats do not flush B's own held text early", () => {
  const p = page(true);
  p.link({ id: 'B', type: 'delta', text: '乙', rev: 1 } as UnboundBubble); // the opening wait begins for B and holds its text
  const held = p.sunk.length;
  p.link(tiltBeat);
  assert.equal(p.sunk.length, held, "B's held text stays held");
});
