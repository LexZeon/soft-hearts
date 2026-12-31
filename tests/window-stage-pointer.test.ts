// Codex T-1019's scenarios (the window's cursor hand-off into her liveliness frame), on the importable WindowPointer instead of a parsed copy of the stage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { WindowPointer } from '../src/unbound/window-mode/window-stage-pointer';

for (const hz of [30, 60]) test(`the stage's pointer hand-off tells the eye origin from an observed cursor at ${hz} Hz`, () => {
  const dt = 1 / hz;
  for (const origin of [0, -.65]) for (const x of [0, .88]) {
    const keys = new WindowPointer(), eyes = { x: origin, y: .3 };
    assert.ok(keys.begin()());
    const first = keys.frame(dt, .88, 0, eyes);
    assert.equal(first.pointer.x, .88);
    assert.equal(first.observedX, .88);
    const stale = keys.begin();
    keys.forget(); // hidden, then shown again
    assert.equal(stale(), false, 'the poll asked before the hide is refused');
    for (let i = 0; i < hz / 5; i++) {
      const out = keys.frame(dt, .88, 0, eyes);
      assert.equal(out.pointer.x, origin);
      assert.strictEqual(out.observedX, null, 'null (not undefined) until the first new sample');
    }
    assert.ok(keys.begin()());
    const fresh = keys.frame(dt, x, 0, eyes);
    assert.strictEqual(fresh.observedX, x, 'a new sample of 0 is a real 0');
    if (x !== origin) assert.ok(fresh.pointer.x > Math.min(origin, x) && fresh.pointer.x < Math.max(origin, x), 'the blend is not evidence');
    let last = fresh;
    for (let i = 1; i < 12; i++) last = keys.frame(dt, x, 0, eyes);
    assert.strictEqual(last.observedX, x, 'the observed value does not wait for the eye target to arrive');
  }
});
