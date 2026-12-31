// I-292: the compare page: films and stills of how she stands with the setting off and on, in one self-contained HTML file.
//   node scripts/dev/heavy.mjs --label i292-compare -- node scripts/dev/i292-standing/compare.mjs <out folder> [film ids, comma separated]
// Films are kept as <out>/films/<id>.json, so a rerun with ids redoes only those and rebuilds the page from ./compare.html.
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage, root } from './page.mjs';

const out = path.resolve(process.argv[2]), only = process.argv[3]?.split(','), films = path.join(out, 'films'); fs.mkdirSync(films, { recursive: true });
const NOW = { title: '关着', proposal: false, character: 'neutral' }, LIVELY = { title: '开着 · 活泼、黏人', proposal: true, character: 'lively' }, RESERVED = { title: '开着 · 克制、害羞', proposal: true, character: 'reserved' };
const talk = (scene, extra = {}) => [NOW, LIVELY, RESERVED].map(c => ({ ...c, scene, ...extra }));
const STILLS = [{ t: 4, label: '安静站着' }, { t: 10, label: '听你说' }, { t: 13.9, label: '在想' }, { t: 17, label: '在说' }, { t: 31, label: '说完了' }];
const size = { w: 300, h: 460, fps: 30, bitrate: 1_300_000 };
const JOBS = [
  ...['gene', 'mumi', 'one'].map(model => ({ id: `chat-${model}`, model, columns: talk('chat'), seconds: 34, stills: STILLS, ...size })),
  ...['gene', 'mumi', 'one'].map(model => ({ id: `quiet-${model}`, model, columns: talk('quiet'), from: 10, seconds: 60, ...size })),
  { id: 'side-gene', model: 'gene', columns: talk('chat', { angle: 40 }), seconds: 34, ...size },
  { id: 'mood-gene', model: 'gene', columns: [['平常', 'quiet'], ['难过', 'sad'], ['亲近', 'close'], ['生疏', 'distant']].map(([title, scene]) => ({ title: `开着 · ${title}`, proposal: true, character: 'neutral', scene })), from: 3, seconds: 24, ...size },
  { id: 'mood-now-gene', model: 'gene', columns: [['平常', 'quiet'], ['难过', 'sad'], ['亲近', 'close'], ['生疏', 'distant']].map(([title, scene]) => ({ title: `关着 · ${title}`, proposal: false, character: 'neutral', scene })), from: 3, seconds: 24, ...size },
];
const wanted = JOBS.filter(j => only ? only.includes(j.id) : true);
if (wanted.length) {
  const { page, close } = await openPage('film.ts');
  try { for (const { id, ...job } of wanted) { const t = Date.now(), film = await page.evaluate(ask => window.standFilm(ask), { ...job, url: modelUrl(job.model) }); fs.writeFileSync(path.join(films, `${id}.json`), JSON.stringify(film)); fs.writeFileSync(path.join(films, `${id}.webm`), Buffer.from(film.video, 'base64')); console.log(id, (film.video.length * 0.75 / 1e6).toFixed(1), 'MB', Date.now() - t, 'ms'); } } finally { await close(); }
}
const data = Object.fromEntries(JOBS.filter(j => fs.existsSync(path.join(films, `${j.id}.json`))).map(j => [j.id, { ...JSON.parse(fs.readFileSync(path.join(films, `${j.id}.json`), 'utf8')), titles: j.columns.map(c => c.title) }]));
const html = fs.readFileSync(path.join(root, 'scripts/dev/i292-standing/compare.html'), 'utf8').replace('/*DATA*/null', () => JSON.stringify(data).replaceAll('</', '<\\/'));
fs.writeFileSync(path.join(out, 'index.html'), html); console.log('page', (html.length / 1e6).toFixed(1), 'MB');
process.exit(0);
