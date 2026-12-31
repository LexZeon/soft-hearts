// Codex T-761 (C-536) on the real public Gene: while she turns on a planted foot, the support sole used to sink about 10 mm into
// the floor. The measure here is the LOWEST SKINNED VERTEX of each shoe (not the ankle bone, not the probe the owner itself reads),
// so the test fails if the correction stops working or if the helpers' relaxed "drift" lets a real sink through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { UNITS_PER_M, type UnboundFigure } from '../src/unbound/figure';
import { geneFigure } from './helpers/unbound-gene';

const M = 1 / UNITS_PER_M;

async function walkWithTurn(probe: boolean) {
  const { fixture, figure } = await geneFigure();
  try {
    const mesh = fixture.mesh, tmp = new Vector3();
    if (!probe) (figure as unknown as { soleProbe: unknown }).soleProbe = undefined;
    const lowest = (indices: number[]) => {
      mesh.updateMatrixWorld(true); mesh.skeleton.update();
      let y = Infinity;
      for (const i of indices) { mesh.getVertexPosition(i, tmp).applyMatrix4(mesh.matrixWorld); y = Math.min(y, tmp.y); }
      return y;
    };
    figure.frame(0);
    mesh.updateMatrixWorld(true); mesh.skeleton.update();
    const all: { i: number; x: number; y: number }[] = [];
    const count = mesh.geometry.attributes.position.count;
    for (let i = 0; i < count; i++) { mesh.getVertexPosition(i, tmp).applyMatrix4(mesh.matrixWorld); all.push({ i, x: tmp.x, y: tmp.y }); }
    const floor = Math.min(...all.map(v => v.y));
    const region = all.filter(v => v.y - floor < 0.06 / M);
    const cx = region.reduce((a, v) => a + v.x, 0) / region.length;
    const shoes = [region.filter(v => v.x > cx).map(v => v.i), region.filter(v => v.x <= cx).map(v => v.i)];
    assert.ok(shoes[0].length > 50 && shoes[1].length > 50, 'both shoes found at rest');
    const start = figure.rootM, rows: { planted: boolean[]; low: number[]; k: number }[] = [];
    for (let k = 1; k <= 360; k++) {
      if (k === 1) figure.followTo({ x: start.x, z: start.z + 4 });
      if (k === 150) { const r = figure.rootM; figure.followTo({ x: r.x + 3, z: r.z + 0.35 }); } // a quarter turn on the move
      if (k === 240) figure.followTo(figure.rootM); // stop where she is
      figure.frame(1 / 60);
      rows.push({ k, planted: figure.report!.feet.map(f => f.planted), low: shoes.map(s => (lowest(s) - floor) * M * 1000) });
    }
    const supports = (from: number, to: number) => rows.filter(r => r.k >= from && r.k < to).flatMap(r => r.low.filter((_, s) => r.planted[s]));
    const flat = rows.flatMap(r => r.low.filter((_, s) => r.planted[s]));
    return { turnSink: -Math.min(...supports(150, 240)), brakeSink: -Math.min(...supports(240, 361)), float: Math.max(...flat) };
  } finally { (figure as UnboundFigure).dispose(); fixture.close(); }
}

test('turning on a planted foot: the real shoe sole no longer sinks into the floor (and the old way did, so the test measures something)', async t => {
  const before = await walkWithTurn(false), after = await walkWithTurn(true);
  t.diagnostic(`turn sink ${before.turnSink.toFixed(2)} -> ${after.turnSink.toFixed(2)} mm, brake sink ${before.brakeSink.toFixed(2)} -> ${after.brakeSink.toFixed(2)} mm, float ${before.float.toFixed(2)} -> ${after.float.toFixed(2)} mm`);
  assert.ok(before.turnSink > 6, `without the correction her sole sinks (${before.turnSink.toFixed(2)} mm); otherwise this test measures nothing`);
  assert.ok(after.turnSink < 1.5, `turn sink ${after.turnSink.toFixed(2)} mm`);
  assert.ok(after.brakeSink < 2, `brake sink ${after.brakeSink.toFixed(2)} mm`);
  assert.ok(after.float < 1.5, `one frame late must not leave her floating: ${after.float.toFixed(2)} mm`);
});
