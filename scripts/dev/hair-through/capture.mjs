// node scripts/dev/heavy.mjs --label hair-shots -- node scripts/dev/hair-through/capture.mjs <out folder> [--tag before] [--model file.vrm] [--as name] [--only scene,scene]
// Headless Edge with its own throwaway profile (../i128-body/page.mjs): no app, no network, no sound.
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, SOURCES, openPage } from '../i128-body/page.mjs';

const args = process.argv.slice(2), out = path.resolve(args[0]), opt = (name, fallback) => { const i = args.indexOf(name); return i > 0 ? args[i + 1] : fallback; };
const given = opt('--model', ''), tag = opt('--tag', 'now'), label = opt('--as', given ? 'extra' : 'one'), only = opt('--only', 'stand,pat,sleep,turn,bowed').split(',');
fs.mkdirSync(out, { recursive: true });
const url = given ? `${ORIGIN}/extra/${encodeURIComponent(path.basename(given))}` : `${ORIGIN}/${SOURCES.one}`;
const { page, close } = await openPage('../hair-through/shot.ts', given ? path.dirname(path.resolve(given)) : null);
try {
  for (const scene of only) {
    const stills = await page.evaluate(ask => window.hairShots(ask), { url, scene, fps: 30 });
    for (const s of stills) fs.writeFileSync(path.join(out, `${label}-${scene}-${s.t.toFixed(1)}-${tag}.jpg`), Buffer.from(s.image, 'base64'));
    console.log(scene, stills.length);
  }
} finally { await close(); }
process.exit(0);
