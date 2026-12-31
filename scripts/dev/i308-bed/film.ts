// I-308: the real app (a cached test build, a throw-away profile, a fake Claude, no sound), filmed as she goes to sleep and is woken, one step at a
// time: drop NN.json into <dir>/cmd and read NN.done.json. Only her own canvas is recorded. Nothing of hers is set by hand but which pose tonight's
// is (the file the app itself keeps, written before it starts).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i308-bed/film.ts --commit <id> --dir <out> [--bed side|desk]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { stall } from './stall';

const js = (file: string): Promise<Record<string, any>> => import(new URL(file, import.meta.url).href);
const { launchPretrialApp } = await js('../../pretrial/launcher.mjs');
const { importModelFile } = await js('../../lib/look-launch.mjs');
const { sleep, sendChat, setDeveloperMode, testCommand, defaultRespond } = await js('../../pretrial/helpers.mjs');
const { enterUnbound, leaveUnbound } = await js('../../pretrial/unbound-kit.mjs');
const { addOccupancy, formatOccupancyLine, removeOccupancy } = await js('../../pretrial/files.mjs');
const { localStamp } = await js('../../pretrial/run.mjs');
const { OCCUPANCY_FILE } = await js('../../test-env/lib.mjs');

const here = path.dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: { commit: { type: 'string' }, dir: { type: 'string' }, bed: { type: 'string', default: 'side' } } });
const DIR = path.resolve(values.dir!), CMD = path.join(DIR, 'cmd'); fs.rmSync(CMD, { recursive: true, force: true }); fs.mkdirSync(CMD, { recursive: true });
const inPage = (await build({ entryPoints: [path.join(here, 'film-page.ts')], write: false, platform: 'browser', format: 'iife', bundle: true, logLevel: 'warning' })).outputFiles[0]!.text;

const sign = () => fs.existsSync(OCCUPANCY_FILE) ? fs.readFileSync(OCCUPANCY_FILE, 'utf8') : '';
const stamp = localStamp(), end = localStamp(new Date(Date.now() + 40 * 60_000));
const line = formatOccupancyLine({ who: 'Claude 睡前动作录像（i308-bed/film）', start: `${stamp.day} ${stamp.time} ${stamp.zone}`, end: `约 ${end.time} ${end.zone}`, purpose: '隔离临时配置，假 Claude，只录她自己的画布；全屏里会看到她；不出声、不用麦克风' });
fs.writeFileSync(OCCUPANCY_FILE, addOccupancy(sign(), line), 'utf8');
process.once('exit', () => { try { fs.writeFileSync(OCCUPANCY_FILE, removeOccupancy(sign(), line), 'utf8'); } catch { /* best effort */ } });

const app = await launchPretrialApp({ commit: values.commit, mode: 'relay', firstStart: true, firstLanguage: 'zh-CN', earlyFeatures: true, quietVoice: true, extraArgs: ['--mute-audio'], respond: defaultRespond,
  settings: { pet: { followMouse: false, fps: 60 } }, log: (text: string) => console.log(text) }); // no-pet-ok: stored settings key
const herPage = () => app.pet; // no-pet-ok: the launcher's field name; another one after a restart
// She is filmed as someone sitting in front of her sees her: with nobody at the keyboard she would draw slower.
const awake = () => app.electron.evaluate(({ powerMonitor }: any) => { powerMonitor.getSystemIdleTime = () => 0; });
await awake(); await setDeveloperMode(app, true);
/** What her windows said that matters to what is drawn: a part drawn without our layers, a shader the card refused. */
const said: string[] = []; const hear = (p: any) => p.on('console', (m: any) => { if (/\[draw\]|Shader Error/.test(m.text())) said.push(m.text().slice(0, 400)); });
app.electron.context().on('page', hear); app.electron.windows().forEach(hear);
let out: any = null; const page = () => out ?? herPage();
const inject = async () => { if (!await page().evaluate(() => !!(window as any).film)) await page().evaluate(inPage); };
const cards = () => app.controls.evaluate(async () => { const got = await (window as any).desktop.getCharacterCards(); return (Array.isArray(got) ? got : got.cards ?? got.items).map((c: any) => ({ id: c.id, name: c.card?.name ?? c.name })); });
const night = () => { const d = new Date(Date.now() - 12 * 3600_000), two = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

async function run(ask: any): Promise<unknown> {
  if (ask.op === 'cards') return { cards: await cards() };
  // Tonight's pose for everyone, then the app is started again on it.
  if (ask.op === 'bed') { const order = [ask.pose, ...['side', 'desk'].filter(p => p !== ask.pose)], rows = (await cards()).map((c: any) => ({ characterId: c.id, night: ask.night ?? night(), order })); fs.writeFileSync(path.join(app.profile, 'sleep-night.json'), JSON.stringify({ version: 1, rows })); out = null; const ended = await app.restart(); await awake(); await setDeveloperMode(app, true); return { ended, rows: rows.length }; }
  if (ask.op === 'activate') { const found = (await cards()).find((c: any) => new RegExp(ask.name, 'i').test(c.name)); if (!found) return { none: await cards() }; await app.controls.evaluate((id: string) => (window as any).desktop.activateCharacterCard(id), found.id); await sleep(ask.wait ?? 7000); return found; }
  if (ask.op === 'unbound') { if (ask.off) { await leaveUnbound(app); out = null; await sleep(2500); return { ok: true }; } out = await enterUnbound(app); await inject(); return { info: await out.evaluate(() => (window as any).film.info()), stats: await out.evaluate(() => (window as any).__unboundProbe.stats()) }; }
  if (ask.op === 'import') { await importModelFile(app.electron, app.controls, ask.file); await sleep(ask.wait ?? 6000); return { ok: true }; }
  if (ask.op === 'said') return { lines: said.splice(0) };
  if (ask.op === 'test') return { note: await testCommand(herPage(), `测试：${ask.text}`) };
  // The longest frames after she is told to fall asleep (stall.ts).
  if (ask.op === 'stall') return await stall(page(), () => testCommand(herPage(), `测试：${ask.text ?? '慢慢睡着'}`), ask);
  if (ask.op === 'say') { await sendChat(herPage(), ask.text); return { ok: true }; }
  if (ask.op === 'eval') return { value: await (ask.where === 'controls' ? app.controls : ask.where === 'her' ? herPage() : page()).evaluate(ask.code) };
  if (ask.op === 'main') return { value: await app.electron.evaluate(new Function('e', ask.code) as any) };
  if (ask.op === 'still') { await inject(); fs.writeFileSync(path.join(DIR, `${ask.name}.png`), Buffer.from(await page().evaluate((g: boolean) => (window as any).film.still(g), ask.ground ?? true), 'base64')); return await page().evaluate(() => (window as any).film.info()); }
  if (ask.op === 'shot') { await page().screenshot({ path: path.join(DIR, `${ask.name}.png`), omitBackground: true }); return { ok: true }; }
  if (ask.op === 'state') return { fatigue: (await app.controls.evaluate(async () => (window as any).desktop.getMood()))?.fatigue ?? null, stats: out ? await out.evaluate(() => { const s = (window as any).__unboundProbe.stats(); return { placement: s.placement, walking: s.walking, fps: s.fps }; }) : null, errors: [...new Set(app.pageErrors)] };
  // Films: `steps`: [seconds from the start, 'test' | 'say', text][].
  if (ask.op === 'film') {
    await inject(); await page().evaluate(([p, w, h, m]: any) => (window as any).film.start(p, w, h, m), [ask.part, ask.w, ask.h, ask.mbps ?? 24]);
    const t0 = Date.now(), log: any[] = [], steps = [...ask.steps]; let until = ask.seconds;
    while (Date.now() - t0 < until * 1000) {
      const t = (Date.now() - t0) / 1000;
      if (steps.length && t >= steps[0][0]) { const [at, kind, text] = steps.shift(); await sendChat(herPage(), kind === 'test' ? `测试：${text}` : text); log.push({ t: (Date.now() - t0) / 1000, sent: text, planned: at }); }
      const s: any = await run({ op: 'state' }); log.push({ t: (Date.now() - t0) / 1000, phase: s.fatigue?.phase, bed: s.fatigue?.bed, ...s.stats }); await sleep(400);
    }
    const stats: any = await page().evaluate(() => (window as any).film.stop()), fd = fs.openSync(path.join(DIR, `${ask.name}.mp4`), 'w');
    for (let at = 0; at < stats.size; at += 4_000_000) fs.writeSync(fd, Buffer.from(await page().evaluate(([a, n]: number[]) => (window as any).film.slice(a, n), [at, 4_000_000]), 'base64')); fs.closeSync(fd);
    const result = { ...stats, offsetS: (stats.startedAt - t0) / 1000, errors: [...new Set(app.pageErrors)] }; fs.writeFileSync(path.join(DIR, `${ask.name}.json`), JSON.stringify({ ask, ...result, log })); return result;
  }
  throw new Error(`unknown op ${ask.op}`);
}

console.log('READY', app.manifest.commit, app.profile);
let idle = Date.now();
for (;;) {
  const next = fs.readdirSync(CMD).filter(name => /^\d+\.json$/.test(name)).sort((a, b) => parseInt(a) - parseInt(b)).find(name => !fs.existsSync(path.join(CMD, name.replace('.json', '.done.json'))));
  if (!next) { if (Date.now() - idle > 15 * 60_000) break; await sleep(300); continue; }
  await sleep(100); let done: unknown;
  try { const ask = JSON.parse(fs.readFileSync(path.join(CMD, next), 'utf8')); if (ask.op === 'quit') { fs.writeFileSync(path.join(CMD, next.replace('.json', '.done.json')), '{}'); break; } done = await run(ask); }
  catch (error) { done = { error: String((error as Error).stack ?? error).slice(0, 1200) }; }
  fs.writeFileSync(path.join(CMD, next.replace('.json', '.done.json')), JSON.stringify(done, null, 1)); idle = Date.now();
}
await app.close().catch(() => {});
process.exit(0);
