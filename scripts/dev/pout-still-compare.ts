// The pictures of docs/claude/2026-12-01-pout-talk.md (last section): per model one row of the face in the real window frame loop, the small software renderer
// (no app, no window), her face 200 px wide, doubled. Columns: pout, not talking | pouting and talking | the cheek-puff action | pout, not talking, seen half from the side.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/pout-still-compare.ts <label> [--models Gene,Mumi,One]     → .local/pout-still/<label>-<model>.png and <label>.png
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodePng, type Picture } from '../../tests/helpers/soft-render';
import { poutRig, poutRun, type PoutModel } from '../../tests/helpers/pout-talk-run';
import { pending, picture, root, row, stack } from './pout-picture';

const label = process.argv[2] ?? 'now', at = process.argv.indexOf('--models'), models = (at > 0 ? process.argv[at + 1] : 'Gene,Mumi,One').split(',') as PoutModel[];
const out = path.join(root, '.local', 'pout-still');
mkdirSync(out, { recursive: true });
const rows: Picture[] = [];
for (const model of models) {
  const shots: Picture[] = [];
  const shoot = async (scene: { talk: boolean; expression: string | null; puff?: boolean }, yaw: number, at: number) => {
    let shot: Picture | null = null;
    await poutRun(async () => { const rig = await poutRig(model); await Promise.all(pending); return rig; }, 60, {
      talk: scene.talk, expression: scene.expression, seconds: at + 0.02, talkFrom: 1, talkFor: 3, shapes: false,
      each: (t, k, rig) => {
        if (scene.puff) { rig.body.figure.setPuffAction(1, 0); for (const mesh of rig.drawn) { const i = mesh.morphTargetDictionary?.cheekPuff; if (i !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = 1; } }
        if (!shot && t >= at) shot = picture(rig, false, yaw);
      },
    });
    shots.push(shot!);
  };
  console.log(model, 'in order: pout | pout and talking | cheek-puff action | pout from the side');
  await shoot({ talk: false, expression: 'pout' }, 0, 3.4);
  await shoot({ talk: true, expression: 'pout' }, 0, 3.4);
  await shoot({ talk: false, expression: null, puff: true }, 0, 3.4);
  await shoot({ talk: false, expression: 'pout' }, 0.6, 3.4);
  const r = row(shots); rows.push(r);
  writeFileSync(path.join(out, `${label}-${model}.png`), encodePng(r));
}
writeFileSync(path.join(out, `${label}.png`), encodePng(stack(rows)));
console.log(path.join(out, `${label}.png`));
