// I-312: her jealous and curious looks beside the ones they must not be taken for (headless Edge, bundled models only; no app, no profile):
//   node scripts/dev/wants-you/still.mjs <out folder> [--models gene,mumi,one] [--states jealous,curious,...] [--way direct|stubborn|quiet] [--film 0-12]
// A sheet a state: 8 bodies over 8 faces. With --film a short recording (body and face) instead. ./booth.ts looks at the real window.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: 'string', default: 'gene,mumi,one' }, states: { type: 'string', default: 'calm,jealous,curious,eased,hurt,sad,angry,shy' }, way: { type: 'string' }, film: { type: 'string' }, at: { type: 'string', default: '1.3,2.6,4.6,5.9,8.2,10.2,12.4,14.2' } } });
const out = path.resolve(positionals[0]), here = path.dirname(fileURLToPath(import.meta.url)), sheet = fs.readFileSync(path.join(here, '../mood-see/sheet-in-page.js'), 'utf8'), body = sheet.slice(sheet.indexOf('async'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../wants-you/in-page.ts');
try {
  for (const model of args.models.split(',')) for (const state of args.states.split(',')) {
    const name = [model, args.way, state].filter(Boolean).join('-'), ask = { model, url: modelUrl(model), state, way: args.way, at: args.at.split(',').map(Number) };
    if (args.film) {
      const [from, to] = args.film.split('-').map(Number), made = await page.evaluate(a => window.wantsStill(a), { ...ask, film: { from, to, fps: 20 } }), film = await page.evaluate(a => window.wantsFilm(a), { shots: made.shots, fps: 20 });
      fs.writeFileSync(path.join(out, `${name}.webm`), Buffer.from(film.video, 'base64'));
      console.log(name, made.shots.length, 'frames, biggest step', film.most.toFixed(1), 'flashes', JSON.stringify(film.flashes)); continue;
    }
    const made = await page.evaluate(a => window.wantsStill(a), ask);
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(await page.evaluate(`(${body})(${JSON.stringify(made.shots)})`), 'base64'));
    fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(made.notes, null, 1)); console.log(name);
  }
} finally { await close(); }
process.exit(0);
