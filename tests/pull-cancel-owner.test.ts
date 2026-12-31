import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PetInteraction } from '../src/mood/PetInteraction'; // no-pet-ok: existing input name
import { stamped } from './helpers/stamped';

function fixture(t: TestContext, torso = false) {
  let now = 0;
  const view = Object.assign(new EventTarget(), { performance: { now: () => now } });
  const held = new Set<number>(), ends: string[] = [], moves: number[] = [];
  const surface = Object.assign(new EventTarget(), {
    ownerDocument: Object.assign(new EventTarget(), { defaultView: view, hidden: false }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 400 }),
    setPointerCapture: (id: number) => held.add(id), hasPointerCapture: (id: number) => held.has(id),
    releasePointerCapture: (id: number) => held.delete(id),
  });
  const input = new PetInteraction(surface as unknown as HTMLElement, { // no-pet-ok: existing input name
    getHeadRegion: () => null, onFeedback() {}, onState() {}, onEvent() {},
    pull: { send: r => ends.push(r.ended), stage: {
      pullHit: () => torso ? { part: 'torso', group: 'torso', side: null, heightPx: 400 }
        : { part: 'hand', group: 'arm', side: 'right', heightPx: 400 },
      pullStart: () => true, pullTo: x => moves.push(x), pullEnd() {}, pullStillAllowed: () => true,
    } },
  });
  t.after(() => input.dispose());
  function send(type: string, pointerId: number, x = 30, buttons = 1) {
    now += 25;
    surface.dispatchEvent(Object.assign(stamped(new Event(type), now), { pointerId, button: 0, buttons, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: 150 }));
  }
  function begin(id: number) { send('pointerdown', id); send('pointermove', id, 75); assert.ok(held.has(id)); }
  begin(7);
  return { view, send, begin, held, moves, ends };
}

for (const torso of [false, true]) {
  const name = torso ? 'body' : 'hand';
  test(name + ': crossing the edge while pressed still tracks until release', t => {
    const f = fixture(t, torso);
    f.send('pointerleave', 7, -5); f.send('pointermove', 7, -80);
    assert.equal(f.moves.at(-1), -80); assert.ok(f.held.has(7));
    f.send('pointerup', 7, -85, 0); f.send('lostpointercapture', 7);
    assert.deepEqual(f.ends, ['released']); assert.equal(f.held.size, 0);
  });
  test(name + ': lost up, a buttonless return must not move the old pull', t => {
    for (const buttons of [0, 2]) {
      const f = fixture(t, torso);
      f.send('pointerleave', 7, -5); f.send('pointermove', 7, 180, buttons);
      assert.deepEqual(f.ends, ['cancelled']); assert.equal(f.moves.at(-1), 75);
      f.begin(8); f.send('pointerup', 8, 60, 0);
      assert.deepEqual(f.ends, ['cancelled', 'released']);
    }
  });
  test(name + ': unrelated cancel or a late cancel must not interrupt a fresh pull', t => {
    const f = fixture(t, torso);
    f.send('pointercancel', 99); assert.ok(f.held.has(7));
    f.send('pointercancel', 7); f.begin(8);
    for (const e of ['pointercancel', 'lostpointercapture', 'pointerup']) f.send(e, 7);
    assert.ok(f.held.has(8)); f.send('pointerup', 8, 80, 0);
    assert.deepEqual(f.ends, ['cancelled', 'released']);
  });
  test(name + ': cancel, capture loss and blur each end once', t => {
    for (const event of ['pointercancel', 'lostpointercapture', 'blur']) {
      const f = fixture(t, torso);
      if (event === 'blur') f.view.dispatchEvent(new Event(event)); else f.send(event, 7);
      f.send('pointerup', 7, 60, 0); assert.deepEqual(f.ends, ['cancelled']);
      assert.equal(f.held.size, 0); f.begin(8);
    }
  });
}
