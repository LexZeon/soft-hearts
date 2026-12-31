// I-302 (docs/claude/2026-12-25-more-i302.md): the bundled characters side by side, switch off and on, the same scene: two short videos
// (each on her own model, whole body; all three cards on one model, close up), a still sheet of how her head turns (for-user.png) and
// index.html. Headless browser page (./observe.ts) with only the bundled files reachable; never the app, never a profile. Heavy:
//   node scripts/dev/heavy.mjs --label motion-characters -- node scripts/dev/motion-style/characters.mjs <out>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const out = path.resolve(process.argv[2] ?? path.join(root, '.local/motion-characters'));
fs.mkdirSync(out, { recursive: true });
const assets = path.join(root, 'assets/bundled');
const MODELS = { Gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', Mumi: 'mumi/model.pmx', One: 'one/one.vrm' };
const NAMES = Object.keys(MODELS);
const EVERY = 4, FPS = 60 / EVERY;
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const noAmmo = { name: 'no-ammo', setup(b) {
  b.onResolve({ filter: /ammo.*\?url$/ }, () => ({ path: 'unused', namespace: 'noammo' }));
  b.onLoad({ filter: /.*/, namespace: 'noammo' }, () => ({ contents: 'export default ""' }));
} };
const js = (await build({ plugins: [noAmmo], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/motion-style/observe.ts')],
  write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text;

const profile = path.join(out, 'browser-profile-temp');
let context;
try {
  context = await chromium.launchPersistentContext(profile, { headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined,
    args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update', '--mute-audio'], viewport: { width: 1400, height: 900 }, permissions: [] });
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'trial.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body></body>' });
    const file = path.resolve(assets, decodeURIComponent(url.pathname.slice(1)));
    if (!file.startsWith(assets + path.sep) || !/\.(png|jpg|jpeg|bmp|tga|pmx|vrm|vmd|spa|sph|json|f32)$/i.test(file) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.message).slice(0, 300)));
  await page.goto('https://trial.invalid/');
  await page.addScriptTag({ content: js });
  const run = async (model, character, on) => {
    const result = await page.evaluate(args => window.styleRun(args), [model, `https://trial.invalid/${MODELS[model]}`, on ? 'neutral' : 'off', EVERY, character]);
    console.log(model, character, on ? 'on' : 'off', result.images.length, JSON.stringify(result.metadata.style?.shown));
    return result;
  };
  // 'neutral' is the switch on with all 50 stored; for the cards here nothing is stored: take the stored values out.
  await page.evaluate(() => { window.styleCasesNothingStored(); });
  const sheets = { own: {}, same: {} };
  for (const name of NAMES) for (const on of [false, true]) sheets.own[`${name}-${on}`] = await run(name, name, on);
  for (const name of NAMES) for (const on of [false, true]) sheets.same[`${name}-${on}`] = name === 'Gene' ? sheets.own[`Gene-${on}`] : await run('Gene', name, on);

  // Keep the runs in the page and draw from there.
  const video = async (set, view, w, h, file) => {
    const record = () => page.evaluate(async ({ set, view, w, h, names, fps }) => {
      const load = src => new Promise((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = no; img.src = src; });
      const cells = [];
      for (const [row, on] of [false, true].entries()) for (const [col, name] of names.entries()) cells.push({ col, row, frames: await Promise.all(set[`${name}-${on}`].images.map(i => load(i[view]))) });
      const LEFT = 90, TOP = 34, canvas = document.createElement('canvas');
      canvas.width = LEFT + w * names.length; canvas.height = TOP + h * 2;
      const c = canvas.getContext('2d');
      const draw = k => {
        c.fillStyle = '#20242a'; c.fillRect(0, 0, canvas.width, canvas.height);
        for (const cell of cells) c.drawImage(cell.frames[Math.min(k, cell.frames.length - 1)], LEFT + cell.col * w, TOP + cell.row * h, w, h);
        c.fillStyle = '#fff'; c.font = '600 20px "Microsoft YaHei", sans-serif'; c.textAlign = 'center';
        names.forEach((name, col) => c.fillText(name, LEFT + col * w + w / 2, 24));
        c.fillText('现在', LEFT / 2, TOP + h / 2); c.fillText('打开', LEFT / 2, TOP + h + h / 2);
        const t = k / fps; c.font = '14px "Microsoft YaHei", sans-serif'; c.fillText(t >= 10 && t <= 16.2 ? '说话' : '安静', LEFT / 2, canvas.height - 12);
      };
      // In the page, so the browser really paints it: a detached canvas sometimes recorded nothing but the header.
      document.body.append(canvas);
      draw(0);
      const stream = canvas.captureStream(fps);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 2_500_000 }), chunks = [];
      recorder.ondataavailable = e => chunks.push(e.data);
      const stopped = new Promise(ok => { recorder.onstop = ok; });
      recorder.start();
      const count = cells[0].frames.length, started = performance.now();
      for (let k = 0; k < count; k++) {
        draw(k);
        await new Promise(ok => setTimeout(ok, Math.max(0, started + (k + 1) * 1000 / fps - performance.now())));
      }
      recorder.stop(); await stopped;
      canvas.remove();
      const blob = new Blob(chunks, { type: 'video/webm' });
      const playable = await new Promise(ok => { const v = document.createElement('video'); v.muted = true; v.onloadeddata = () => ok(v.videoWidth === canvas.width); v.onerror = () => ok(false); v.src = URL.createObjectURL(blob); setTimeout(() => ok(false), 15_000); });
      if (!playable) return null;
      return await new Promise(ok => { const reader = new FileReader(); reader.onload = () => ok(reader.result); reader.readAsDataURL(blob); });
    }, { set, view, w, h, names: NAMES, fps: FPS });
    let data = null;
    for (let attempt = 0; attempt < 2 && !data; attempt++) data = await record();
    if (!data) throw new Error(`${file}: the recording does not play`);
    const bytes = Buffer.from(data.split(',')[1], 'base64');
    fs.writeFileSync(path.join(out, file), bytes);
    console.log(file, bytes.length, 'bytes, plays');
    return `data:video/webm;base64,${bytes.toString('base64')}`;
  };
  const own = await video(sheets.own, 'win', 300, 460, 'own-models.webm');
  const same = await video(sheets.same, 'near', 300, 300, 'same-model.webm');
  // Stills to look at (deformation) and the sheet: where her head went, on one model.
  for (const [key, result] of Object.entries(sheets.own)) for (const k of [60, 180]) fs.writeFileSync(path.join(out, `still-${key}-${k}.jpg`), Buffer.from(result.images[k].win.split(',')[1], 'base64'));

  const numbers = {};
  for (const name of NAMES) for (const on of [false, true]) {
    const result = sheets.same[`${name}-${on}`];
    // How far her head travels a second (degrees), from its own turns, and how far it turns side to side.
    const part = (a, b) => {
      const list = result.frames.filter(f => f.t >= a && f.t <= b);
      let way = 0; for (let i = 1; i < list.length; i++) way += Math.hypot(...[0, 1, 2].map(k => list[i].headTurn[k] - list[i - 1].headTurn[k])) * 180 / Math.PI;
      return Math.round(way / (b - a) * 10) / 10;
    };
    const yaws = result.frames.map(f => f.headTurn[1] * 180 / Math.PI);
    numbers[`${name}-${on}`] = { shown: on ? result.metadata.style.shown : { size: 1, speed: 1, often: 1, approach: 1 }, quiet: part(3, 9.3), talking: part(10, 16.2), yawFrom: Math.min(...yaws), yawTo: Math.max(...yaws) };
  }
  fs.writeFileSync(path.join(out, 'numbers.json'), JSON.stringify(numbers, null, 1));
  const sheet = await page.evaluate(async ({ set, names, numbers }) => {
    const load = src => new Promise((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = no; img.src = src; });
    const W = 420, canvas = document.createElement('canvas'); canvas.width = 80 + W * 3; canvas.height = 1000;
    const c = canvas.getContext('2d'), font = (px, bold) => `${bold ? 600 : 400} ${px}px "Microsoft YaHei", sans-serif`;
    c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height); c.fillStyle = '#111';
    c.font = font(24, true); c.fillText('同一个模型、同一段 20 秒，换三张角色卡：头左右转动的曲线', 20, 36);
    const limit = Math.max(...Object.values(numbers).flatMap(n => [Math.abs(n.yawFrom), Math.abs(n.yawTo)]));
    for (const [col, name] of names.entries()) {
      const x = 80 + col * W, result = set[`${name}-true`];
      c.textAlign = 'center'; c.font = font(22, true); c.fillStyle = '#111'; c.fillText(`${name} 的卡`, x + W / 2, 74);
      c.drawImage(await load(result.images[60].near), x + W / 2 - 130, 86, 260, 260);
    }
    for (const [row, on] of [false, true].entries()) {
      const y = 370 + row * 310;
      c.textAlign = 'left'; c.font = font(22, true); c.fillStyle = '#111'; c.fillText(on ? '打开' : '现在', 14, y + 110);
      for (const [col, name] of names.entries()) {
        const x = 80 + col * W, result = set[`${name}-${on}`], n = numbers[`${name}-${on}`];
        c.fillStyle = '#f3f4f2'; c.fillRect(x + 8, y, W - 16, 220);
        c.fillStyle = '#e4e8ee'; c.fillRect(x + 8 + (W - 16) * 0.5, y, (W - 16) * 0.31, 220);
        c.strokeStyle = on ? '#d62828' : '#1e5ac8'; c.lineWidth = 2.5; c.beginPath();
        result.frames.forEach((f, i) => { const px = x + 8 + (W - 16) * i / (result.frames.length - 1), py = y + 110 - f.headTurn[1] * 180 / Math.PI / limit * 100; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
        c.stroke();
        c.fillStyle = '#111'; c.font = font(17); c.textAlign = 'center';
        const pct = v => `${Math.round(v * 100)}%`;
        c.fillText(on ? `大小 ${pct(n.shown.size)} · 快慢 ${pct(n.shown.speed)} · 多少 ${pct(n.shown.often)}` : '三项都是 100%', x + W / 2, y + 246);
        c.fillText(`安静时头每秒动 ${n.quiet}° · 说话时 ${n.talking}°`, x + W / 2, y + 272);
        c.textAlign = 'left';
      }
    }
    return canvas.toDataURL('image/png');
  }, { set: sheets.same, names: NAMES, numbers });
  fs.writeFileSync(path.join(out, 'for-user.png'), Buffer.from(sheet.split(',')[1], 'base64'));

  const row = name => { const s = numbers[`${name}-true`].shown, p = v => `${Math.round(v * 100)}%`; return `<tr><th>${name}</th><td>${p(s.size)}</td><td>${p(s.speed)}</td><td>${p(s.often)}</td><td>${p(s.approach)}</td></tr>`; };
  fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>每个角色动起来不一样</title>
<style>body{font:16px/1.7 "Microsoft YaHei",sans-serif;max-width:1000px;margin:auto;padding:16px;color:#222}video,img{max-width:100%;border-radius:8px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 14px;text-align:right}</style></head><body>
<h1>每个角色动起来不一样</h1>
<p>打开以后，同一套动作按角色卡放大或收小、放快或放慢：待机时头和上身的晃动、说话时身体跟着的幅度和快慢、拍子的疏密、眨眼。开关默认关，关着时和现在一样。</p>
<h2>各自的数值（100% 是现在）</h2>
<table><tr><th></th><th>动作大小</th><th>快慢</th><th>多少</th><th>往前凑</th></tr>${NAMES.map(row).join('')}</table>
<p>依据是角色卡上本来就有的数：Gene 表现强度高（动作 80、俏皮 90），心情底色高；Mumi 底色低而紧（多巴胺 35、去甲肾上腺素 38、皮质醇 60），俏皮 25；One 动作幅度只有 30、俏皮 25。你在角色页拖过倾向的话，也一起算进去。</p>
<h2>三位各用自己的模型（全身）</h2>
<video src="${own}" controls loop muted playsinline></video>
<h2>同一个模型换三张卡（近看，只差在性格）</h2>
<video src="${same}" controls loop muted playsinline></video>
<h2>头左右转动的曲线（灰蓝底是说话）</h2>
<img src="${sheet}" alt="头左右转动的曲线">
<h2>默认开还是关</h2>
<p>出厂是关。推荐：在你平时用的这一版打开试几天。曲线上差得很清楚（安静时 Gene 的头每秒动的角度是 Mumi 的两倍半），录像里要并排看、看安静那一段才明显，全身小窗里只算看得出一点。卡上这些数是默认值的角色（包括你自己新建的），平常心情时一点不变。</p>
<h2>还没做到、没试过的</h2>
<ul><li>把名字盖住猜：Gene 认得出（头动得多、幅度大）；Mumi 和 One 基本分不出（大小都是 85%，只差一点快慢），全身小窗里和现在也很接近。</li><li>只接了桌面小窗；全屏还是老样子。</li><li>手势、挥手这类成套动作的大小没有跟着变；说话时三位的差别比安静时小。</li><li>你自己导入的模型只在测试里用一个几乎没有表情的模型代表过。</li><li>拍子疏密的区别在这两段录像里看不出（场景里的拍子是定时给的）。</li><li>没开真应用看过，录像是在无头浏览器里用真实的逐帧代码画的。</li></ul>
</body></html>`);
} finally {
  if (context) await context.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
