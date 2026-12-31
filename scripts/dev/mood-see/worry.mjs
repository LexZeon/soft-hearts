// I-313: how she looks while you are in danger, in the headless page (still.mjs's; no app, no profile). One sheet a model and a run:
//   node scripts/dev/mood-see/worry.mjs <out folder> [--models one,gene,mumi] [--runs worried,urgent,eased,kept,all] [--at 0.2,0.5,1,...] [--follow] [--film] [--off] [--from 1] (seen from that near, as in full screen)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: 'string', default: 'one,gene,mumi' }, runs: { type: 'string', default: 'worried,urgent,eased,kept' }, at: { type: 'string' }, follow: { type: 'boolean' }, film: { type: 'boolean' }, from: { type: 'string' }, off: { type: 'boolean' }, hands: { type: 'boolean' }, tune: { type: 'string' }, name: { type: 'string', default: '' } } });
const out = path.resolve(positionals[0]), sheet = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'sheet-in-page.js'), 'utf8'), body = sheet.slice(sheet.indexOf('async'));
/** The worry begins at 6 s; the pictures are counted from there. */
const T0 = 6, RUNS = { worried: [{ t: T0, stage: 'worried' }], urgent: [{ t: T0, stage: 'urgent' }], eased: [{ t: 1, stage: 'worried' }, { t: T0, stage: 'eased' }], kept: [{ t: 1, stage: 'eased' }, { t: T0, stage: 'kept', strength: 1 }],
  night: [{ t: T0, stage: 'worried' }, { t: T0 + 6, stage: 'urgent' }, { t: T0 + 13, stage: 'eased' }], visitor: [{ t: T0, stage: 'urgent', visitor: true }], calm: [] };
const AT = (args.at ?? '0.25,0.5,1,2,3.5,5,7,9').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../mood-see/still-in-page.ts');
page.on?.('console', m => { if (m.type() === 'error') console.log('page:', m.text().slice(0, 300)); });
try {
  /** --film: one evening of hers in 32 seconds, 15 pictures a second. */
  const EVENING = [{ t: 0, stage: null, line: '（平常）' }, { t: 5, stage: 'worried', line: '你：我真的好想死' }, { t: 12, stage: 'urgent', line: '你：我刚才割腕了' }, { t: 19, stage: 'eased', line: '你：没事了，已经处理好了' }];
  if (args.film) for (const model of args.models.split(',')) {
    const ask = { model, url: modelUrl(model), state: 'calm', on: true, worry: args.off ? [] : EVENING.slice(1), at: Array.from({ length: 29 * 15 }, (_, i) => 3 + i / 15), follow: false };
    fs.writeFileSync(path.join(out, `${model}${args.name}.mp4`), Buffer.from(await page.evaluate(([a, lines]) => window.moodFilm(a, 15, lines), [ask, EVENING]), 'base64')); console.log(model, 'film');
  } else for (const model of args.models.split(',')) for (const run of args.runs.split(',')) {
    const made = await page.evaluate(ask => window.moodStill(ask), { model, url: modelUrl(model), state: 'calm', on: true, worry: args.off ? [] : RUNS[run], at: AT.map(s => T0 + s), follow: args.follow === true, hands: args.hands === true, from: args.from ? Number(args.from) : undefined, tune: args.tune ? JSON.parse(args.tune) : undefined, pointer: { x: 0.8, y: -0.4 } });
    fs.writeFileSync(path.join(out, `${model}-${run}${args.name}.png`), Buffer.from(await page.evaluate(`(${body})(${JSON.stringify(made.shots)})`), 'base64'));
    fs.writeFileSync(path.join(out, `${model}-${run}${args.name}.json`), JSON.stringify(made.notes, null, 1));
    console.log(model, run);
  }
} finally { await close(); }
process.exit(0);
