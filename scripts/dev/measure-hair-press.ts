// Measures the press-time hair check on the three bundled models, headless. Inert textures have no pixels, so the maps are taken off the
// hair: this times the geometry path (the part that scales with the model); the texture read is guarded by tests, and timed in a browser.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/measure-hair-press.ts   (heavy: with the tray on "present" run it through scripts/dev/heavy.mjs)
import { hairAtPress } from '../../src/stage/cheek-occlusion';
import { H, W, loadRig, pressGrid } from '../../tests/helpers/hair-press-rig';

for (const name of ['Gene', 'Mumi', 'One'] as const) {
  const rig = await loadRig(name);
  for (const m of rig.meshes) for (const mat of ([] as { name: string; map: unknown }[]).concat(m.material as never)) if (/髪|hair/i.test(mat.name)) mat.map = null;
  for (const yaw of [38, -38]) {
    const camera = rig.camera(yaw), times: number[] = [], hits: boolean[] = [];
    for (const p of pressGrid()) { const t = performance.now(); hits.push(hairAtPress(camera, rig.meshes, W, H, p.x, p.y)); times.push(performance.now() - t); }
    const sorted = times.slice().sort((a, b) => a - b);
    console.log(name, yaw, 'first', times[0].toFixed(1), 'median', sorted[7].toFixed(1), 'max', sorted[14].toFixed(1), 'blocked', hits.filter(Boolean).length, '/15');
  }
}
