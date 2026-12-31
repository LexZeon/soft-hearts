// I-291: her hair pulled aside and let go, one sheet per press and pull with every frame after it (./release-page.ts).
//   node scripts/dev/hair-pinch-look/release.mjs <out folder> [gene,mumi,one] [key=value …]   (values as JSON: at=[[1,0.2]] pulls=[[0.5,0.1]] fps=60)
import fs from 'node:fs';
import path from 'node:path';
import { openPage, ORIGIN, SOURCES } from '../i307-body/page.mjs';

const [outArg, models = 'gene,mumi,one', ...rest] = process.argv.slice(2);
const more = Object.fromEntries(rest.map(r => { const at = r.indexOf('='), v = r.slice(at + 1); try { return [r.slice(0, at), JSON.parse(v)]; } catch { return [r.slice(0, at), v]; } }));
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });
for (const model of models.split(',')) {
  const { page, close } = await openPage('../hair-pinch-look/release-page.ts');
  try {
    const got = await page.evaluate(ask => window.hairRelease(ask), { model, url: `${ORIGIN}/${SOURCES[model]}`, w: 600, h: 690, step: 6, drag: 0, physics: true, preset: 'portrait',
      at: [[-1, .15], [-1, .45], [1, .15], [1, .45]], pulls: [[.2, .03], [.6, .1]], frames: 12, fps: 60, ...more });
    for (const s of got.strips) fs.writeFileSync(path.join(out, `${model}-${s.name}.png`), Buffer.from(s.png, 'base64'));
    fs.writeFileSync(path.join(out, `${model}-still.png`), Buffer.from(got.still, 'base64'));
    fs.writeFileSync(path.join(out, `${model}.json`), JSON.stringify(got.rows, null, 1));
    console.log(model, `head ${Math.round(got.wide)} px`, got.rows.map(r => `${r.name}${r.taken ? ` ${Math.max(0, ...r.face.filter((_, i) => r.shown[i] < 0))}` : ' (not taken)'}`).join(', '), '| most points of bare cheek under hair after it passed its rest', got.errors.join('|').slice(0, 200));
  } catch (error) { console.log(model, 'FAILED', String(error).slice(0, 900)); } finally { await close(); }
}
process.exit(0);
