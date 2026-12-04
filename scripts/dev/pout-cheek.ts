// How far her cheeks' outline (seen from the front, pixels on the user's window, her face 200 px wide) moves while she pouts: the still pout and the pout while she reads.
// The numbers of docs/claude/2026-12-01-pout-talk.md (last section); the shape's own constants are at the top of src/stage/deform/puff/puff-field.ts.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/pout-cheek.ts [--models Gene,Mumi,One]
import { max, mean, poutRig, poutRun, type PoutModel } from '../../tests/helpers/pout-talk-run';

const at = process.argv.indexOf('--models'), models = (at > 0 ? process.argv[at + 1] : 'Gene,Mumi,One').split(',') as PoutModel[];
for (const model of models) for (const talk of [false, true]) {
  const frames = await poutRun(() => poutRig(model, true), 60, { talk, expression: 'pout', seconds: 4.6, shapes: 6 });
  const steady = frames.filter(r => r.t >= 2.5 && r.shape), outline = steady.map(r => r.shape!.cheekOutline);
  console.log(model, talk ? 'talking' : 'still  ', 'cheek outline px mean', mean(outline).toFixed(2), 'max', max(outline).toFixed(2), 'puff', mean(steady.map(r => r.puff?.left ?? 0)).toFixed(2));
}
