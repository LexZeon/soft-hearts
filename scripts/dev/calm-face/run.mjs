// The calm-face pictures and their numbers into a folder; ./page.mjs lays them out (docs/claude/2026-12-23-calm-face.md).
//   node scripts/dev/heavy.mjs --label calm-face -- node scripts/dev/calm-face/run.mjs <out folder> [models] [sets]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

/** A set of pictures: her state, the card's expression intensity, how much stronger the shapes are drawn, one baseline instead of the page's four. */
const SETS = {
  calm: { state: 'calm', strength: 50 }, strong: { state: 'calm', strength: 50, boost: 3 }, happy: { state: 'happy', strength: 50 }, sad: { state: 'sad', strength: 50 },
  shipped: { state: 'calm' }, shippedSad: { state: 'sad' }, // each bundled model with its own bundled card (cardOf)
};
/** The bundled card's own baseline and expression intensity: the three are very different (Gene glad, One and Mumi low). */
const CARDS = { gene: 'gene-balanced-card', one: 'one-card', mumi: 'mumi-card' };
function cardOf(model) {
  const find = o => { if (!o || typeof o !== 'object') return null; if (o.baseline && o.intensity) return o; for (const v of Object.values(o)) { const found = find(v); if (found) return found; } return null; };
  const mood = find(JSON.parse(fs.readFileSync(new URL(`../../../shared/cards/presets/${CARDS[model]}.json`, import.meta.url), 'utf8')));
  return { baseline: mood.baseline, strength: mood.intensity.expression };
}
const FRAME = { gene: { fov: 6, rise: 0.02 }, one: { fov: 5.6, rise: 0.008 }, mumi: { fov: 5.6, rise: 0.012 } }; // eyebrows to chin
const out = path.resolve(process.argv[2]), models = (process.argv[3] || 'gene,one,mumi').split(','), sets = (process.argv[4] || Object.keys(SETS).join()).split(',');
fs.mkdirSync(path.join(out, 'img'), { recursive: true });
const numbersFile = path.join(out, 'numbers.json'), numbers = fs.existsSync(numbersFile) ? JSON.parse(fs.readFileSync(numbersFile, 'utf8')) : {};
const page = await openPage('../calm-face/shots.ts');
try {
  for (const model of models) for (const set of sets) {
    const shots = await page.page.evaluate(a => window.shots(a), { model, url: modelUrl(model), size: 560, at: 11, ...FRAME[model], ...SETS[set], ...(set.startsWith('shipped') ? cardOf(model) : {}) });
    for (const { image, ...rest } of shots) {
      const name = `${model}-${set}-${rest.temperament}-${rest.centre}`;
      fs.writeFileSync(path.join(out, 'img', `${name}.jpg`), Buffer.from(image.split(',')[1], 'base64')); numbers[name] = rest;
    }
    fs.writeFileSync(numbersFile, JSON.stringify(numbers, null, 1)); console.log(model, set, shots.length);
  }
} finally { await page.close(); }
process.exit(0);
