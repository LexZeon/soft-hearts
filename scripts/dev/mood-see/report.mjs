// The booth's numbers as a table: each state against calm (./channels.mjs), one block a character. Under 1× her own small moves cover it.
//   node scripts/dev/mood-see/report.mjs <booth folder> [--json <file>]
import fs from 'node:fs';
import path from 'node:path';
import { against, CHANNELS, channelsOf, PACES, tallOf } from './channels.mjs';

const from = path.resolve(process.argv[2] ?? '.'), jsonAt = process.argv.indexOf('--json'), raw = {}, all = {};
for (const file of fs.readdirSync(from)) { const hit = /^([a-z]+)-([a-z0-9-]+)\.json$/.exec(file); if (!hit) continue; const got = JSON.parse(fs.readFileSync(path.join(from, file), 'utf8')); if (got.rows) (raw[hit[1]] ??= {})[hit[2]] = got; }
for (const [model, takes] of Object.entries(raw)) { const calm = takes.calm ?? takes['calm-2']; if (!calm) continue; const tall = tallOf(calm.rows); all[model] = Object.fromEntries(Object.entries(takes).map(([k, got]) => [k, { ...channelsOf(got.rows, tall), activity: got.readouts?.herLife?.activity ?? null, mood: got.before }])); }
const num = (v, d = 1) => Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(d) : '–', result = {};
for (const [model, takes] of Object.entries(all)) {
  const calms = ['calm', 'calm-2', 'calm-3'].map(k => takes[k]).filter(Boolean); if (!calms.length) continue;
  const states = Object.keys(takes).filter(k => !k.startsWith('calm')), rows = {}; if (!states.length) continue;
  for (const state of states) rows[state] = against(takes[state], calms);
  result[model] = { rows, takes: Object.fromEntries(Object.entries(takes).map(([k, t]) => [k, t])) };
  console.log(`\n## ${model}\n\n| 通道 | 平时起伏 | ${states.join(' | ')} |\n|---|---|${states.map(() => '---').join('|')}|`);
  for (const [key, [name, unit]] of Object.entries(CHANNELS)) if (states.some(s => rows[s][key])) console.log(`| ${name} | ${rows[states[0]][key]?.swing.toFixed(1)}${unit} | ${states.map(s => { const c = rows[s][key]; return c ? `${num(c.diff)}（${c.times.toFixed(1)}×）` : '–'; }).join(' | ')} |`);
  for (const [key, [name]] of Object.entries(PACES)) console.log(`| ${name} | ${rows[states[0]][key].base.toFixed(1)} | ${states.map(s => { const c = rows[s][key]; return `${c.value.toFixed(1)}${c.ratio === null ? '' : `（${c.ratio.toFixed(2)} 倍）`}`; }).join(' | ')} |`);
  console.log(`| 脸红 | ${calms[0].blush.toFixed(2)} | ${states.map(s => takes[s].blush.toFixed(2)).join(' | ')} |`);
  console.log(`| 名字 | ${calms[0].label} | ${states.map(s => `${takes[s].label}${takes[s].companion ? `+${takes[s].companion}` : ''}`).join(' | ')} |`);
  console.log(`| 她在做 | ${calms.map(c => c.activity).join('/')} | ${states.map(s => takes[s].activity).join(' | ')} |`);
  const names = [...new Set(Object.values(takes).flatMap(t => Object.entries(t.shapes).filter(([, v]) => v > 0.005).map(([n]) => n)))];
  for (const n of names) console.log(`| 形状 ${n} | ${calms.map(c => (c.shapes[n] ?? 0).toFixed(2)).join('/')} | ${states.map(s => (takes[s].shapes[n] ?? 0).toFixed(2)).join(' | ')} |`);
}
if (jsonAt > 0) fs.writeFileSync(path.resolve(process.argv[jsonAt + 1]), JSON.stringify(result, null, 1));
