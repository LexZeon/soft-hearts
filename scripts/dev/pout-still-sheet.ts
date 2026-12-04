// A contact sheet of mouth-shape mixes on one model (docs/claude/2026-12-01-pout-talk.md, still pout): each cell sets the named morphs directly
// (no frame loop, no soft layer) and draws her face with the small software renderer.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/pout-still-sheet.ts <label> <Gene|Mumi|One> '<json: [{"name":..., "w": {"morph": weight}}...]>'
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodePng, type Picture } from '../../tests/helpers/soft-render';
import { faceShape, poutRig, type PoutModel } from '../../tests/helpers/pout-talk-run';
import { out, pending, picture, row } from './pout-picture';

/** The mouth, cut out and tripled (nearest pixel): x 160..360, y 250..350 of the 520-px picture. */
function crop(p: Picture): Picture {
  const x0 = 190, y0 = 305, w = 140, h = 80, k = 3, rgba = new Uint8Array(w * k * h * k * 4);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) { const from = ((y0 + Math.floor(y / k)) * p.width + x0 + Math.floor(x / k)) * 4; rgba.set(p.rgba.subarray(from, from + 4), (y * w * k + x) * 4); }
  return { width: w * k, height: h * k, rgba };
}
const [, , label, model, spec] = process.argv;
const cells = JSON.parse(readFileSync(spec, 'utf8')) as { name: string; w: Record<string, number> }[];
const rig = await poutRig(model as PoutModel, false);
await Promise.all(pending);
const shots = cells.map(cell => {
  for (const mesh of rig.drawn) mesh.morphTargetInfluences?.fill(0);
  for (const mesh of rig.drawn) for (const [name, w] of Object.entries(cell.w)) { const i = mesh.morphTargetDictionary?.[name]; if (i !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = w; }
  const shape = faceShape(rig);
  console.log(label, model, cell.name, JSON.stringify(cell.w), 'corner width', shape.mouthWidth.toFixed(1), 'meter gap px', shape.lipGap.toFixed(1));
  return crop(picture(rig));
});
rig.close();
const file = path.join(out, `${label}-${model}.png`);
writeFileSync(file, encodePng(row(shots)));
console.log(file);
