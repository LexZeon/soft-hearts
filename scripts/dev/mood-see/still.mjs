// The quick look for tuning (headless Edge, only assets/bundled reachable; no app, no profile). One sheet a state, as the booth's:
//   node scripts/dev/mood-see/still.mjs <out folder> [--models one,gene,mumi] [--states ...] [--off]
// Not the real window (no settings, no her-life, no blush paint): ./booth.ts is what counts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: 'string', default: 'one,gene,mumi' }, states: { type: 'string', default: 'calm,happy,sad,upset-plain,longing,sleepy,bored,shy' }, off: { type: 'boolean', default: false } } });
const out = path.resolve(positionals[0]), sheet = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'sheet-in-page.js'), 'utf8'), body = sheet.slice(sheet.indexOf('async'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../mood-see/still-in-page.ts');
try {
  for (const model of args.models.split(',')) for (const state of args.states.split(',')) {
    const made = await page.evaluate(ask => window.moodStill(ask), { model, url: modelUrl(model), state, on: !args.off, at: Array.from({ length: 8 }, (_, i) => 10 + (i + 0.5) * 1.5) });
    fs.writeFileSync(path.join(out, `${model}-${state}.png`), Buffer.from(await page.evaluate(`(${body})(${JSON.stringify(made.shots)})`), 'base64'));
    fs.writeFileSync(path.join(out, `${model}-${state}.json`), JSON.stringify(made.notes, null, 1));
    console.log(model, state);
  }
} finally { await close(); }
process.exit(0);
