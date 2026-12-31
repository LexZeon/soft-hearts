// Sheets of ./booth.ts under random names (set-01.png …), models and states mixed; which is which goes to a separate file, never beside the pictures.
//   node scripts/dev/mood-see/blind.mjs <booth folder> <pictures folder> <answers.json>
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [from, to, answers] = process.argv.slice(2).map(file => path.resolve(file));
if (!answers) { console.log('blind.mjs <booth folder> <pictures folder> <answers.json>'); process.exit(0); }
if (!path.relative(to, answers).startsWith('..')) throw new Error('the answers must not lie beside the pictures');
const run = JSON.parse(fs.readFileSync(path.join(from, 'run.json'), 'utf8')), shown = new Map(run.states.map(s => [s.id, s]));
const sheets = fs.readdirSync(from).map(file => /^([a-z]+)-([a-z-]+?)\.png$/.exec(file)).filter(hit => hit && shown.has(hit[2]) && hit[2] !== 'upset-plain').map(hit => ({ file: hit[0], model: hit[1], state: hit[2], name: shown.get(hit[2]).name }));
for (let i = sheets.length - 1; i > 0; i--) { const j = randomInt(i + 1); [sheets[i], sheets[j]] = [sheets[j], sheets[i]]; }
fs.mkdirSync(to, { recursive: true }); fs.mkdirSync(path.dirname(answers), { recursive: true });
const key = {};
for (const [i, sheet] of sheets.entries()) { const set = `set-${String(i + 1).padStart(2, '0')}`, target = path.join(to, `${set}.png`); fs.copyFileSync(path.join(from, sheet.file), target); const now = new Date(); fs.utimesSync(target, now, now); key[set] = { model: sheet.model, state: sheet.state, name: sheet.name }; }
fs.writeFileSync(answers, JSON.stringify({ commit: run.commit, states: run.states, key }, null, 1));
console.log(`${sheets.length} sheets → ${to}`);
