import test from 'node:test';
import assert from 'node:assert/strict';
import { PointerKeys } from '../src/stage/pointer-keys';
import { EyeHeadCoordinator } from '../src/stage/eye-head';
import { EyeMovement, MOTION_GROUPS, RotationSpring, substeps } from '../src/unbound/dynamics';
import { WindowLife } from '../src/unbound/window-mode/window-life';

type Case = 'late' | 'lost' | 'held' | 'edge';
function trace(fps: number, guard: boolean, scenario: Case) {
  let now = 0, raw = { x: .1, y: .15 };
  const eyes = { ...raw }, keys = new PointerKeys();
  const life = new WindowLife(() => .5), gaze = new EyeHeadCoordinator(), eye = new EyeMovement();
  const head = new RotationSpring({ ...MOTION_GROUPS.head, eased: true });
  const chest = new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
  const dt = 1 / fps, { count, h } = substeps(dt);
  const poll = () => {
    const accept = guard ? keys.request() : undefined;
    return (x: number) => { if (!accept || accept()) raw = { x, y: eyes.y }; };
  };
  const frame = () => {
    const pointer = keys.frame(dt, raw.x, raw.y, eyes);
    const aim = scenario === 'held' ? { x: -.45, y: 0 } : null;
    const target = life.frame({ pointer, eyes, aim, dt, follow: true, pat: false }).eyes;
    // Horizontal, stationary slice of UnboundFigure.stepGaze. Do not reset any movement on hide.
    for (let j = 0; j < count; j++) {
      const headNow = { yaw: head.value.y + chest.value.y, pitch: head.value.x };
      const out = gaze.step(h, { target, fallback: { yaw: 0, pitch: 0 }, headNow });
      head.target(out.head.pitch, out.head.yaw, 0);
      chest.target(0, out.chestYaw, 0);
      eye.look(out.eyes.yaw);
      head.advance(h); chest.advance(h); eye.advance(h);
    }
    return { target: target.yaw, shown: head.value.y + chest.value.y + eye.value, raw: raw.x };
  };
  for (let i = 0; i < fps*2; i++) {
    if (i % (fps/10) === 0) poll()(1);
    frame(); now += dt*1000;
  }
  const pending = poll(), rows = [];
  if (scenario !== 'edge') {
    if (guard) keys.forget();
    now += 2000;
  }
  for (let i = 0; i < fps*2; i++) {
    if (scenario === 'late' && i >= fps/10 && i < fps && i % (fps/10) === 0) poll()(-.8);
    if (scenario === 'late' && i === fps/5) pending(1);
    if (scenario === 'edge' && i % (fps/10) === 0) poll()(1);
    rows.push({ t: (i+1)*dt, ...frame() });
    now += dt*1000;
  }
  return rows;
}

for (const fps of [30, 60]) {
  test('resume does not revive the old cursor at ' + fps, () => {
    const rows = trace(fps, true, 'late');
    assert.ok(rows.slice(0,fps/10).every(f => f.target === 0), 'old cursor survives until next poll');
    assert.ok(rows.slice(fps/5).every(f => f.raw < 0), 'delayed reply rewrote a fresher key');
    assert.ok(rows[fps*4/10].target < -.4);
    assert.ok(rows[fps].shown < -.25);
  });
  test('no fresh answer returns to neutral without snapping at ' + fps, () => {
    for (const name of ['lost'] as const) {
      const rows = trace(fps, true, name);
      assert.ok(Math.abs(rows.at(-1)!.shown) < .02);
      assert.ok(Math.max(...rows.slice(1).map((v,i)=>Math.abs(v.shown-rows[i].shown))) < .15);
    }
  });
  test('a held aim and a freshly polled stationary edge are preserved at ' + fps, () => {
    for (const name of ['held','edge'] as const) assert.deepEqual(trace(fps,true,name).map(f=>f.shown),trace(fps,false,name).map(f=>f.shown));
  });
}

test('an obsolete reading cannot supply a key; only the newest reply counts', () => {
  const keys = new PointerKeys();
  const beforeHide = keys.request();
  keys.forget();
  assert.equal(beforeHide(), false);
  const first = keys.request(), next = keys.request();
  assert.equal(next(), true);
  assert.equal(first(), false);
});

test('after a hide the old cursor is forgotten until a fresh reply is accepted', () => {
  const keys = new PointerKeys();
  keys.frame(.016, .8, 0);
  assert.equal(keys.frame(.016, .8, 0).x, .8);
  keys.forget();
  assert.equal(keys.frame(.016, .8, 0, { x: .1, y: 0 }).x, .1); // stale reading: her eyes' own origin
  assert.equal(keys.request()(), true);
  keys.frame(.1, .8, 0, { x: .1, y: 0 });
  assert.ok(keys.frame(.1, .8, 0).x > .1);
});

test('reset() alone (the other users of PointerKeys) keeps taking the readings it is given', () => {
  const keys = new PointerKeys();
  keys.frame(.016, .8, 0);
  keys.reset();
  assert.equal(keys.frame(.016, .8, 0, { x: .1, y: 0 }).x, .8);
});
