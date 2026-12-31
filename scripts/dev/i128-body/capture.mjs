// I-128 films (./film.ts) in headless Edge (./page.mjs), and a sheet of frames for each:
//   node scripts/dev/heavy.mjs --label i128-film -- node scripts/dev/i128-body/capture.mjs <out folder> [--only name part] [--fps 60] [--model file.pmx|file.vrm]
// Films: <model>-spin (before | baseline | glad | sleepy), <model>-point (the whole screen: before | upper left, lower right, straight up),
// <model>-point-wide (a 40 inch screen, she at its side), <model>-point-near (the same from close by), <model>-point-moods. --model: one model file outside the repo instead (its folder is served).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { ORIGIN, SOURCES, openPage } from './page.mjs';

const args = process.argv.slice(2), out = path.resolve(args[0]), opt = (name, fallback) => { const i = args.indexOf(name); return i > 0 ? args[i + 1] : fallback; };
const only = opt('--only', ''), fps = Number(opt('--fps', '60')), given = opt('--model', ''), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
fs.mkdirSync(out, { recursive: true });
/** Levels against her own baseline (+100: the top), her sleep pressure. */
const GLAD = { levels: { D: 45, N: 35, O: 40, E: 20 }, A: 0.2 }, SLEEPY = { levels: { D: -10, N: -25 }, A: 0.85 };
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Math.round((from + i * step) * 1000) / 1000);
const spin = { t: 0.6, spin: true }, points = [{ t: 0.6, point: [12, 15] }, { t: 6, point: [92, 85] }, { t: 11.4, point: [63, 1] }];
const jobs = [
  { name: 'spin', view: 'body', w: 330, h: 520, widthM: 1.3, seconds: 7.2, stills: range(0.4, 6.8, 0.2), columns: [{ title: '修前（开关关着）：只是站着', acts: [] }, { title: '转一圈：平常', acts: [spin] }, { title: '转一圈：高兴', mood: GLAD, acts: [spin] }, { title: '转一圈：困', mood: SLEEPY, acts: [spin] }] },
  { name: 'feet', view: 'body', w: 420, h: 300, widthM: 0.8, aimM: 0.22, seconds: 6.6, stills: range(0.6, 4.2, 0.15), columns: [{ title: '脚：平常', acts: [spin] }, { title: '脚：高兴', mood: GLAD, acts: [spin] }] },
  { name: 'point', view: 'screen', w: 640, h: 400, seconds: 16.6, stills: [0.5, 1, 1.4, 2, 2.6, 3.6, 4.6, 5.8, 6.8, 7.4, 8, 9, 10, 11.2, 12.2, 12.8, 13.4, 14.4, 15.6], columns: [{ title: '修前（开关关着）：只是站着', acts: [] }, { title: '指左上、右下、正上（红圈是她写的位置）', acts: points }] },
  { name: 'point-wide', view: 'screen', w: 896, h: 504, screen: [0.886, 0.498], xM: 3.86, seconds: 11.2, stills: [0.5, 1.4, 2, 2.6, 3.6, 6.8, 7.4, 8, 9], columns: [{ title: '40 寸：指右上、右下（红圈是她写的位置）', acts: [{ t: 0.6, point: [92, 12] }, { t: 6, point: [97, 50] }] }] },
  { name: 'point-near', view: 'body', w: 420, h: 560, widthM: 1.6, seconds: 16.6, stills: [0.5, 0.8, 1, 1.2, 1.4, 1.8, 2.4, 3, 3.8, 4.2, 4.6, 5.4, 6.4, 6.6, 6.8, 7.2, 8, 9, 9.6, 10.2, 11.8, 12.2, 12.6, 13.4, 14.4, 15, 15.6], columns: [{ title: '指左上、右下、正上', acts: points }] },
  { name: 'point-moods', view: 'body', w: 400, h: 540, widthM: 1.5, seconds: 6.4, stills: range(0.6, 6.2, 0.4), columns: [{ title: '指左上：平常', acts: [points[0]] }, { title: '指左上：高兴', mood: GLAD, acts: [points[0]] }, { title: '指左上：困', mood: SLEEPY, acts: [points[0]] }] },
];
const models = given ? [['extra', `${ORIGIN}/extra/${encodeURIComponent(path.basename(given))}`]] : Object.entries(SOURCES).map(([name, at]) => [name, `${ORIGIN}/${at}`]);
const { page, close } = await openPage('film.ts', given ? path.dirname(path.resolve(given)) : null);
const drawer = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined }), sheet = await drawer.newPage({ viewport: { width: 1800, height: 900 } });
const report = {};
try {
  for (const [model, url] of models) for (const job of jobs) {
    const name = `${model}-${job.name}`;
    if (only && !name.includes(only)) continue;
    const started = Date.now(), { video, stills, numbers } = await page.evaluate(ask => window.bodyFilm(ask), { fps, bitrate: 6_000_000, ...job, url, reviewed: model === 'gene' });
    fs.writeFileSync(path.join(out, `${name}.webm`), Buffer.from(video, 'base64'));
    const across = Math.max(1, Math.floor(1760 / (job.w * job.columns.length))), cells = stills.map(s => `<figure><img src="data:image/jpeg;base64,${s.image}"><figcaption>${s.t.toFixed(2)} 秒</figcaption></figure>`);
    for (let i = 0, n = 0; i < cells.length; i += across * 3, n++) { // three rows a sheet: big enough to look at
      await sheet.setContent(`<style>body{margin:0;background:#fff}main{display:inline-grid;grid-template-columns:repeat(${across},auto);gap:4px}figure{margin:0;font:13px sans-serif;text-align:center}img{display:block}</style><main>${cells.slice(i, i + across * 3).join('')}</main>`);
      const clip = await sheet.evaluate(async () => { await Promise.all([...document.images].map(i => i.decode())); const b = document.querySelector('main').getBoundingClientRect(); return { x: 0, y: 0, width: Math.ceil(b.width), height: Math.ceil(b.height) }; });
      await sheet.screenshot({ path: path.join(out, `${name}-${n + 1}.jpg`), type: 'jpeg', quality: 85, fullPage: true, clip }); // not the element's own screenshot: that waits for it to be still, and gave up once on a busy machine
    }
    report[name] = numbers; console.log(name, `${Date.now() - started} ms`, JSON.stringify(numbers, (_, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v));
  }
} finally { fs.writeFileSync(path.join(out, `numbers-${only || 'all'}-${fps}.json`), JSON.stringify(report, null, 1)); await close(); await Promise.race([drawer.close(), new Promise(r => setTimeout(r, 3000))]); }
process.exit(0);
