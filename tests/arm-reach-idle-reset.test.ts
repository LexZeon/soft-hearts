// A hand that has come all the way down starts its next gesture afresh, even while the arm layer is idle and nothing is drawn (Codex T-1887,
// T-1891): the push of the last cheek touch used to stay on the side (it was only cleared while drawing, and an idle figure skips drawing),
// so the next raise went toward a goal pushed out by the old amount. Now the hand's carried state is cleared in advance(), which always runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Ball } from './helpers/head-balls';
import { ballRig, faceMorphs, runReach } from './helpers/wrist3a-run';

const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
const leftHole = (x: number, y: number, z: number) => !(x > 20 && y > -55 && y < -30 && z > 42);

test('a second cheek touch after the hand has been down is the same as a first one, 60 and 30 fps (before: up to 65 mm apart)', { timeout: 120_000 }, () => {
  for (const fps of [60, 30]) {
    const run = (twice: boolean) => {
      const mesh = ballRig(faceMorphs([cap(90), { radius: 94, keep: leftHole }], 1), [28, 4, 87]);
      const r = runReach(mesh, 'left', fps, 8, { target: t => ((twice && t <= 2) || t > 5.5 ? { pose: 'cheek', weight: 1, wave: 0 } : null) });
      mesh.geometry.dispose();
      return r;
    };
    const once = run(false), twice = run(true);
    assert.ok(Math.max(...twice.frames.filter(f => f.t <= 2.5).map(f => f.push)) > 5, `${fps} fps: the first touch was pushed`);
    let apart = 0;
    for (let i = 0; i < once.frames.length; i++) if (once.frames[i].t > 5.5) apart = Math.max(apart, Math.hypot(...once.frames[i].wrist.map((v, k) => v - twice.frames[i].wrist[k])));
    assert.ok(apart < 0.01, `${fps} fps: the second raise is ${apart.toFixed(3)} mm from a first one`);
  }
});
