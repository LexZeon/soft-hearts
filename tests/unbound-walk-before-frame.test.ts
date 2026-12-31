// The full-screen page's order (src/unbound/main.ts loadFigure: next.frame(0) before any director, life or pull writes a pose target): a walk
// of hers at a pace of its own keeps that pace over the scene's (Codex C-461 item 6, the control it passed). The other order (targets
// before her first frame) still ends at the scene's 0.700 m/s, because the gait made on the first frame takes only the scene's knobs; no
// page reaches it today (docs/claude/2026-12-05-fullscreen-physics-stance-fixes.md「没改的」), so it is recorded there and not pinned here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { geneFigure } from './helpers/unbound-gene';

test('requested speed survives gait creation when her first frame comes before any pose target', async t => {
  const { figure, fixture } = await geneFigure({ xM: 0, depthM: 8 });
  t.after(() => { figure.dispose(); fixture.close(); });
  figure.setGait({ speedMps: 0.7 });
  const targets = { ...REST_TARGETS, walkSpeedMps: 0.45, place: { x: 0, z: -2 } };
  figure.frame(0);
  for (let frame = 0; frame < 180; frame++) {
    figure.setPoseTargets(targets);
    figure.frame(1 / 60);
  }
  const speed = Math.hypot(figure.velocityM.x, figure.velocityM.z);
  assert.ok(Math.abs(speed - 0.45) < 0.01, `requested 0.45 m/s, observed ${speed.toFixed(3)}`);
});
