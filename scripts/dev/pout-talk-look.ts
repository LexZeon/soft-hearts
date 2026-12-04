// Side-by-side pictures of her mouth and cheeks pouting while she talks (docs/claude/2026-12-01-pout-talk.md), drawn by the small software
// renderer (no app, no window): the real window frame loop on Gene, Mumi and One, the user's small window (716 x 912, her face about 200 px wide),
// cut around her face and doubled. Columns: still | pout, not talking | talking | pouting and talking (a moment half open, a moment widest).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/pout-talk-look.ts <label> [--models Gene,Mumi,One]     → .local/pout-talk/<label>-<model>.png
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodePng, type Picture } from '../../tests/helpers/soft-render';
import { poutRig, poutRun, type PoutModel } from '../../tests/helpers/pout-talk-run';

const label = process.argv[2]?.startsWith('--') || !process.argv[2] ? 'now' : process.argv[2], at = process.argv.indexOf('--models');
const models = (at > 0 ? process.argv[at + 1] : 'Gene,Mumi,One').split(',') as PoutModel[];
import { out, pending, picture, row, stack } from './pout-picture';
const rows: Picture[] = [];
for (const model of models) {
  const shots: Picture[] = [];
  const take = async (talk: boolean, expression: string | null, moments: ('mid' | 'wide' | 'small')[]) => {
    // First pass: where in 3..4 s the lips are widest and least open; second pass: the same frames, drawn.
    const frames = await poutRun(() => poutRig(model), 60, { talk, expression, seconds: 5, shapes: false });
    const span = frames.map((r, k) => ({ k, gap: r.gap, t: r.t })).filter(r => r.t >= 3 && r.t < 4), by = [...span].sort((a, b) => a.gap - b.gap);
    const pick = { small: by[0].k, mid: by[by.length >> 1].k, wide: by[by.length - 1].k };
    await Promise.all(pending);
    const got = new Map<number, Picture>();
    await poutRun(async () => { const rig = await poutRig(model); await Promise.all(pending); return rig; }, 60, { talk, expression, seconds: 4.02, talkFor: 3, shapes: false, each: (_t, k, rig) => { if (moments.some(m => pick[m] === k)) got.set(k, picture(rig)); } });
    for (const m of moments) shots.push(got.get(pick[m])!);
  };
  console.log(model, 'in order: still | pout | talking | pouting and talking (two moments each, in time order)');
  await take(false, null, ['mid']); await take(false, 'pout', ['mid']); await take(true, null, ['small', 'wide']); await take(true, 'pout', ['small', 'wide']);
  const r = row(shots); rows.push(r);
  writeFileSync(path.join(out, `${label}-${model}.png`), encodePng(r));
  console.log(model, path.join(out, `${label}-${model}.png`));
}
writeFileSync(path.join(out, `${label}.png`), encodePng(stack(rows)));
console.log(path.join(out, `${label}.png`));
