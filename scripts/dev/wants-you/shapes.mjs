// I-312: what a model's own face shapes look like, one or several at a time, before a look is built on them (headless, bundled models only):
//   node scripts/dev/wants-you/shapes.mjs <out folder> <file.json>    the file: { "gene": ["∧", { "う": 0.7, "お": 0.4 }, ...], "one": [...] }, eight a sheet
// Half way to an "o" most mouths are a wide flat gap, which reads as a smile: the look could not have been told without seeing the shapes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), sets = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), here = path.dirname(fileURLToPath(import.meta.url));
const sheet = fs.readFileSync(path.join(here, '../mood-see/sheet-in-page.js'), 'utf8'), body = sheet.slice(sheet.indexOf('async'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../wants-you/in-page.ts');
try {
  for (const [model, all] of Object.entries(sets)) for (let k = 0; k * 8 < all.length; k++) {
    const shapes = all.slice(k * 8, k * 8 + 8).map(s => typeof s === 'string' ? { [s]: 1 } : s);
    const made = await page.evaluate(a => window.wantsStill(a), { model, url: modelUrl(model), state: 'calm', at: shapes.map((_, i) => 1 + i * 0.1), shapes });
    if (!k) console.log(model, made.morphs.join(' ')); // what there is to choose from
    fs.writeFileSync(path.join(out, `${model}-${k + 1}.png`), Buffer.from(await page.evaluate(`(${body})(${JSON.stringify(made.shots)})`), 'base64'));
  }
} finally { await close(); }
process.exit(0);
