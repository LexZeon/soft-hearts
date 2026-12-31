// I-291: presses on her hair, model by model, on the real window stage in a headless page (./stage-page.ts), and one line of numbers each.
//   node scripts/dev/heavy.mjs --label hair -- node scripts/dev/hair-pinch-look/run.mjs <out folder> [gene,mumi,one] [w] [h] [step] [drag] [key=value …]
import fs from 'node:fs';
import path from 'node:path';
import { openPage, ORIGIN, SOURCES } from '../i307-body/page.mjs';

const [outArg, models = 'gene,mumi,one', w = '300', h = '460', step = '6', drag = '55', ...rest] = process.argv.slice(2);
const more = Object.fromEntries(rest.map(r => { const [k, v] = r.split('='); return [k, v === 'true' ? true : v === 'false' ? false : Number.isFinite(Number(v)) ? Number(v) : v.startsWith('[') ? JSON.parse(v) : v]; }));
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });
const mid = list => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
for (const model of models.split(',')) {
  const { page, close } = await openPage('../hair-pinch-look/stage-page.ts');
  try {
    const result = await page.evaluate(ask => window.hairLook(ask), { model, url: `${ORIGIN}/${SOURCES[model]}`, w: +w, h: +h, step: +step, drag: +drag, physics: true, ...more });
    result.shots.forEach((s, i) => fs.writeFileSync(path.join(out, `${model}-${w}-${String(i).padStart(3, '0')}.png`), Buffer.from(s, 'base64')));
    fs.writeFileSync(path.join(out, `${model}-${w}.png`), Buffer.from(result.info.still, 'base64')); delete result.info.still;
    fs.writeFileSync(path.join(out, `${model}-${w}.json`), JSON.stringify(result, null, 1));
    const hair = result.rows.filter(r => r.hair), held = hair.filter(r => r.taken);
    console.log(model, `head ${Math.round(result.info.region?.referenceWidth ?? 0)}px wide | presses on hair ${hair.length}, covered ${hair.filter(r => r.covered).length}, taken ${held.length} | moved most px: median ${mid(held.map(r => r.max))}, at the grip ${mid(held.map(r => r.grip))} | drawn pixels changed: median ${mid(held.map(r => r.changed))} | taken off the hair ${result.rows.filter(r => !r.hair && r.taken).length}`, result.info.errors.join('|').slice(0, 200));
  } catch (error) { console.log(model, 'FAILED', String(error).slice(0, 900)); } finally { await close(); }
}
process.exit(0);
