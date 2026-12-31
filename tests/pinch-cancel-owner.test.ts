// T-709 (Codex C-520): a pointercancel that belongs to another pointer must not release a held pinch; the owner own cancel, lost capture, blur and resize still do.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { PetInteraction, type PetInteractionEvent } from '../src/mood/PetInteraction'; // no-pet-ok: the class keeps its old name
import { stamped } from './helpers/stamped';

function fixture(t: TestContext) {
  let clock = 0;
  const view = Object.assign(new EventTarget(), { performance: { now: () => clock } });
  const captured = new Set<number>(), events: PetInteractionEvent[] = [], cancellations: string[] = []; // no-pet-ok: the class keeps its old name
  const surface = Object.assign(new EventTarget(), {
    ownerDocument: Object.assign(new EventTarget(), { defaultView: view, hidden: false }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 400 }),
    setPointerCapture: (id: number) => captured.add(id), hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => captured.delete(id),
  });
  const input = new PetInteraction(surface as unknown as HTMLElement, { // no-pet-ok: the class keeps its old name
    getHeadRegion: () => ({ x: 100, y: 70, radius: 25, cheeks: [
      { side: 'left', x: 80, y: 125, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 100 },
    ] }),
    onFeedback() {}, onState() {}, onEvent(e) { events.push(e); }, onCancel(reason) { cancellations.push(reason); },
  });
  t.after(() => input.dispose());
  function send(type: string, pointerId = 7, x = 80) {
    clock += 100;
    surface.dispatchEvent(Object.assign(stamped(new Event(type), clock), { clientX: x, clientY: 125, pointerId,
      button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerType: pointerId === 99 ? 'touch' : 'mouse', isPrimary: true }));
  }
  send('pointerdown');
  for (const x of [90, 100, 110]) send('pointermove', 7, x);
  assert.equal(input.state.phase, 'cheek');
  return { view, captured, events, cancellations, input, send };
}

test('another pointer cancelling cannot release a captured cheek', t => {
  const f = fixture(t), session = f.input.state.sessionId;
  f.send('pointercancel', 99);
  assert.equal(f.input.state.sessionId, session);
  assert.deepEqual(f.cancellations, []);
  assert.ok(f.captured.has(7));
  f.send('pointerleave', 7, 400);
  f.send('pointerup', 7, 400);
  assert.equal(f.input.state.phase, 'idle');
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].sessionId, session);
  assert.equal(f.captured.size, 0);
});

test('after reset, late cancellation of a previous pointer leaves the new pinch alone', t => {
  const f = fixture(t), old = f.input.state.sessionId;
  f.input.reset('model');
  f.send('pointerdown', 8);
  const next = f.input.state.sessionId;
  assert.ok(next && next !== old);
  f.send('pointercancel', 7);
  assert.equal(f.input.state.sessionId, next);
  f.send('pointercancel', 8);
  assert.equal(f.input.state.phase, 'idle');
  assert.equal(f.events.length, 0);
  assert.deepEqual(f.cancellations, ['cancelled']);
  assert.equal(f.captured.size, 0);
});

test('the owner own cancellation and global exits still discard a held pinch', t => {
  for (const exit of ['blur', 'resize', 'lostpointercapture', 'pointercancel']) {
    const f = fixture(t);
    if (exit === 'blur' || exit === 'resize') f.view.dispatchEvent(new Event(exit));
    else f.send(exit);
    assert.equal(f.input.state.phase, 'idle');
    assert.equal(f.events.length, 0);
    assert.equal(f.captured.size, 0);
  }
});
