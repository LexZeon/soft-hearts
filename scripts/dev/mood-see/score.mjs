// How many of the blind guesses were right: all, by state, by character, and what was taken for what.
//   node scripts/dev/mood-see/score.mjs <answers.json of ./blind.mjs> <guesses.json>
// guesses.json: [{ "set": "set-01", "guess": "难过", "second": "困", "sure": 0.8 }, ...]; a guess may carry an explanation in brackets.
import fs from 'node:fs';

const [answers, guessed] = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f, 'utf8'))), plain = s => String(s ?? '').replace(/（.*$/, '').trim();
const rows = guessed.map(g => ({ ...g, ...answers.key[g.set], hit: plain(g.guess) === answers.key[g.set].name, near: plain(g.second) === answers.key[g.set].name }));
const line = list => `${list.filter(r => r.hit).length}/${list.length}（${Math.round(100 * list.filter(r => r.hit).length / list.length)}%），算上第二猜 ${list.filter(r => r.hit || r.near).length}/${list.length}`;
const by = key => { const out = new Map(); for (const r of rows) out.set(r[key], [...(out.get(r[key]) ?? []), r]); return out; };
console.log(`全部 ${line(rows)}`);
for (const key of ['name', 'model']) for (const [value, list] of by(key)) console.log(`  ${value} ${line(list)}`);
for (const r of rows.filter(r => !r.hit)) console.log(`  ${r.set} ${r.model} ${r.name} → ${plain(r.guess)}（${r.sure}）`);
