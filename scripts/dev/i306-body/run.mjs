// I-306 package 2: the compare rows (before / after, seven states) into a folder.
//   node scripts/dev/heavy.mjs --label i306-body -- node scripts/dev/i306-body/run.mjs <out folder> <base commit> [job names]
// "Before" is the same page with the changed stage modules read from <base commit>.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage, root } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), base = process.argv[3], only = process.argv[4]?.split(',');
fs.mkdirSync(out, { recursive: true });
const CHANGED = ['src/mood/mood-feedback.ts', 'src/unbound/window-mode/window-liveliness.ts', 'src/unbound/window-mode/window-performance.ts',
  'src/unbound/window-mode/window-arbiter.ts', 'src/unbound/window-mode/window-tap-move.ts', 'shared/behaviors/touch-response/tap-move.ts',
  'shared/behaviors/touch-response/tap-move-knobs.ts', 'shared/behaviors/taste-face/choose.ts'];
const old = { name: 'before', setup(b) { b.onLoad({ filter: /\.ts$/ }, args => {
  const file = path.relative(root, args.path).replaceAll('\\', '/');
  return CHANGED.includes(file) ? { contents: execFileSync('git', ['-C', root, 'show', `${base}:${file}`], { encoding: 'utf8' }), loader: 'ts', resolveDir: path.dirname(args.path) } : undefined;
}); } };
const SEVEN = [['基线', {}], ['亲近', { values: { O: 85, E: 70 } }], ['开心', { values: { D: 82, E: 72, N: 68 } }], ['低落', { values: { D: 20, E: 25 } }],
  ['紧张', { values: { C: 85, N: 72 } }], ['困', { A: 0.85 }], ['想你', { M: 85 }]];
const seven = SEVEN.map(([, her]) => ({ her })), names = SEVEN.map(([name]) => name);
const body = { crop: 'body', w: 250, h: 460 }, side = { crop: 'side', w: 250, h: 340 }, head = { crop: 'head', w: 230, h: 230 };
const JOBS = [
  { id: '站着', trigger: 'quiet', times: [14], ...body }, { id: '在说话', trigger: 'speaking', times: [9], ...body },
  { id: '站着-从侧面（淡影是基线）', trigger: 'quiet', times: [14], ghost: true, ...side },
  { id: '手放在她身上', trigger: 'pat', times: [10], ...body }, { id: '摸头时的脸', trigger: 'pat', times: [5.9], ...head },
  { id: '点一下脸', trigger: 'tap', times: [6.6], ...head }, { id: '点一下脸（淡影是基线）', trigger: 'tap', times: [6.6], ghost: true, ...head }, { id: '尝到爱吃的', trigger: 'loved', times: [7.1], ...head }, { id: '尝到不爱吃的', trigger: 'disliked', times: [7.1], ...head },
  { id: '站着-短片', trigger: 'quiet', times: [], film: { seconds: 40, fps: 20 }, ...body },
];
// The face-centre prototype: a card whose joy sits high at rest and one whose stress does; today's reading and the candidate, at rest and after a good turn.
const CARD = [['开朗卡·平常', { baseline: { D: 82, E: 72 } }], ['开朗卡·一轮开心后', { baseline: { D: 82, E: 72 }, values: { D: 92, E: 80 } }], ['开朗卡·一轮扫兴后', { baseline: { D: 82, E: 72 }, values: { D: 60, E: 55 } }],
  ['紧绷卡·平常', { baseline: { C: 80, D: 30 } }], ['紧绷卡·放松一轮后', { baseline: { C: 80, D: 30 }, values: { C: 60, D: 45 } }]];
const after = await openPage('../i306-body/shots.ts'), before = await openPage('../i306-body/shots.ts', [old]);
const shoot = (page, ask) => page.page.evaluate(a => window.shots(a), ask);
const sheet = async (file, data) => fs.writeFileSync(path.join(out, file), Buffer.from(await after.page.evaluate(a => window.sheet(a), data), 'base64'));
try {
  for (const model of ['gene', 'one']) {
    for (const job of JOBS.filter(j => !only || only.includes(j.id))) {
      const ask = { model, url: modelUrl(model), columns: seven, ...job }, b = await shoot(before, ask), a = await shoot(after, ask);
      if (job.film) { for (const [tag, r] of [['改前', b], ['改后', a]]) fs.writeFileSync(path.join(out, `${model}-${job.id}-${tag}.webm`), Buffer.from(r.video, 'base64')); }
      else await sheet(`${model}-${job.id}.png`, { title: `${model === 'gene' ? '预装模型' : '上传类模型（VRM）'} · ${job.id}`, columns: names, rows: [{ name: '改前', images: b.images[0], labels: b.labels[0] }, { name: '改后', images: a.images[0], labels: a.labels[0] }], w: job.w, h: job.h, ghost: job.ghost === true });
      console.log(model, job.id, job.film ? '' : JSON.stringify({ before: b.labels[0], after: a.labels[0] }));
    }
    if (!only || only.includes('centre')) {
      const rows = [];
      for (const [name, candidate] of [['现在', false], ['对照版', true]]) { const r = await shoot(after, { model, url: modelUrl(model), trigger: 'quiet', times: [12], crop: 'face', w: head.w, h: head.h, columns: CARD.map(([, her]) => ({ her, candidate })) }); rows.push({ name, images: r.images[0], labels: r.labels[0] }); }
      await sheet(`${model}-脸的中心-对照版（默认关）.png`, { title: `${model === 'gene' ? '预装模型' : '上传类模型（VRM）'} · 静息脸：按 50 读（现在） / 按自己的基线读、保留一半（对照版，默认关）`, columns: CARD.map(([n]) => n), rows, w: head.w, h: head.h });
      console.log(model, 'centre');
    }
  }
} finally { await after.close(); await before.close(); }
process.exit(0);
