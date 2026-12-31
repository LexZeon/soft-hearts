// Contact sheets from talk-eyes-look.ts --pictures: each folder one row (in the order given), its frames left to right.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/talk-eyes-sheet.ts <out.png> [--from 0] [--to 8] [--step 0.25] [--scale 0.5] <folder> <folder> …
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from '../../tests/helpers/soft-render';
import { row, stack } from './pout-picture';
import { shrink } from './talk-eyes-picture';
const args = process.argv.slice(2), opt = { '--from': 0, '--to': 8, '--step': 0.25, '--scale': 0.5 } as Record<string, number>, rest: string[] = [];
for (let i = 0; i < args.length; i++) if (args[i] in opt) opt[args[i]] = Number(args[++i]); else rest.push(args[i]);
const [out, ...folders] = rest;
writeFileSync(out, encodePng(stack(folders.map(folder => row(Array.from({ length: Math.round((opt['--to'] - opt['--from']) / opt['--step']) + 1 }, (_, i) =>
  shrink(decodePng(readFileSync(path.join(folder, `${String(Math.round((opt['--from'] + i * opt['--step']) * 1000)).padStart(5, '0')}.png`)))!, opt['--scale'])))))));
console.log(out);
