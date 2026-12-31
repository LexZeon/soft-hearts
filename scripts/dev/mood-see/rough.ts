// 心情看得出来, handled roughly in the REAL app: her words, a hand on her, moods that flip, another character, less motion, full screen, off again.
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mood-see/rough.ts --out <folder> --commit <a commit with the knob on> [--card mumi]
//
// Full screen is a page of its own and has no trial handle, so the build itself must have `MOOD_SHOW_KNOBS.enabled: true` (a commit made for it on a
// throw-away branch: the test build finds commits through branches). Isolated like ./booth.ts: a throw-away profile, a fake Claude, muted, nothing spent; pictures are of her own windows only.
// Writes <step>.png (eight faces, eight bodies) and rough.json: the quickest her head turned, how far it went, page errors.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const js = (file: string): Promise<Record<string, any>> => import(new URL(file, import.meta.url).href);
const { launchPretrialApp } = await js('../../pretrial/launcher.mjs'), { patHead, pointerAway, sendChat, setDeveloperMode, sleep, stateTail, testCommand } = await js('../../pretrial/helpers.mjs'), { enterUnbound, leaveUnbound } = await js('../../pretrial/unbound-kit.mjs');
const { values: args } = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' }, card: { type: 'string', default: 'mumi' } } });
if (!args.out || !args.commit) { console.log('rough.ts --out <folder> --commit <id> [--card mumi]'); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url)), out = path.resolve(args.out), IN_PAGE = fs.readFileSync(path.join(here, 'in-page.js'), 'utf8'), SHEET = fs.readFileSync(path.join(here, 'sheet-in-page.js'), 'utf8');
fs.mkdirSync(out, { recursive: true });
const WORDS = ['嗯，我在听。', '今天外面有点冷，', '你出门的时候记得多穿一件。', '晚上想吃什么？', '我可以陪你慢慢想，', '不着急的。'];
const app = await launchPretrialApp({ commit: args.commit, windowTimeoutMs: 240_000, mode: 'relay', firstStart: true, firstLanguage: 'zh-CN', log: (line: string) => console.error(line),
  respond: async (turn: any) => { if (turn.currentUser === null) return 'none'; for (const words of [...WORDS, ...WORDS]) { turn.delta(words); await sleep(900); } turn.delta(stateTail(turn)); return ''; },
  // no-pet-ok: `pet` is the launcher's and the settings' own name for her window
  settings: { pet: { followMouse: false, fps: 60 }, voice: { enabled: false }, waitForAnswer: false }, extraArgs: ['--pet-window-diagnostics', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const her = () => app.pet; // no-pet-ok: the launcher's field name
const desk = (fn: string, ...given: unknown[]) => app.controls.evaluate(({ fn, given }: { fn: string; given: unknown[] }) => (window as any).desktop[fn](...given), { fn, given });
const mood = async (name: string) => { const note = await testCommand(app.controls, `测试：${name}`); if (!note) console.error('no note for', name); };
const eyes = async (page: any) => { await page.evaluate(IN_PAGE); for (let i = 0; i < 100; i++) { if (await page.evaluate(() => (window as any).__see.ready())) return; await sleep(200); } throw new Error('her scene was not found'); };
const report: Record<string, unknown> = { commit: args.commit };
/** `shots` pictures of her while `during` happens; the numbers of every drawn frame. */
async function take(page: any, name: string, seconds: number, during: () => Promise<unknown> = async () => {}): Promise<void> {
  await page.evaluate(() => (window as any).__see.start()); const shots: object[] = [], doing = during(), from = Date.now();
  for (let i = 0; i < 8; i++) { const at = from + (i + 0.5) / 8 * seconds * 1000; if (at > Date.now()) await sleep(at - Date.now()); shots.push(await page.evaluate((ask: object) => (window as any).__see.shoot(ask), { bodyH: 640, face: 320, shade: '#8898a6' })); }
  await doing; const rows: { t: number; b: Record<string, number[]> }[] = await page.evaluate(() => (window as any).__see.stop());
  let speed = 0, step = 0, way = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1].b.head, b = rows[i].b.head, turn = 2 * Math.acos(Math.min(1, Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]))) * 180 / Math.PI, dt = (rows[i].t - rows[i - 1].t) / 1000;
    way += turn; if (dt > 0.005 && dt < 0.05) { speed = Math.max(speed, turn / dt); step = Math.max(step, turn); }
  }
  report[name] = { frames: rows.length, headDegPerS: Math.round(speed), headStep: Number(step.toFixed(2)), headWay: Math.round(way) }; console.error(name, JSON.stringify(report[name]));
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(await app.controls.evaluate(`(${SHEET.slice(SHEET.indexOf('async'))})(${JSON.stringify(shots)})`), 'base64'));
}
try {
  const list = async (): Promise<{ id: string; name: string }[]> => { const got = await desk('getCharacterCards'); return (Array.isArray(got) ? got : got.cards ?? got.items).map((c: any) => ({ id: c.id, name: c.card?.name ?? c.name })); };
  let cards = await list(); const of = (name: string) => cards.find(c => new RegExp(`\\b${name}\\b`, 'i').test(c.name));
  for (let i = 0; i < 60 && !(of(args.card!) && of('gene')); i++) { await sleep(1_000); cards = await list(); }
  await setDeveloperMode(app, true); await desk('activateCharacterCard', of(args.card!)!.id); await sleep(8_000); await eyes(her()); await pointerAway(app);
  await mood('恢复心情'); await sleep(4_000); await mood('难过'); await sleep(8_000); await take(her(), '1-sad', 10);
  await take(her(), '2-sad-she-speaks', 14, () => sendChat(app.controls, '你在吗？')); await sleep(3_000);
  await mood('难过'); await sleep(8_000); await take(her(), '3-sad-a-hand-on-her', 9, async () => { await sleep(1_000); await patHead(app, 4_000); });
  await take(her(), '4-moods-flip', 16, async () => { for (const name of ['开心', '难过', '不满', '想念', '困了', '开心', '不满', '难过']) await mood(name); });
  await mood('难过'); await sleep(5_000); await take(her(), '5-another-character', 14, async () => { await sleep(1_000); await desk('activateCharacterCard', of('gene')!.id); });
  await mood('开心'); await sleep(6_000); await take(her(), '6-happy', 10);
  await her().emulateMedia({ reducedMotion: 'reduce' }); await sleep(2_000); await take(her(), '7-happy-less-motion', 10); await her().emulateMedia({ reducedMotion: null });
  await take(her(), '8-switched-off', 6, async () => { await sleep(1_500); await her().evaluate(() => (window as any).__moodShowTrial.set(false)); }); await her().evaluate(() => (window as any).__moodShowTrial.set(true));
  await desk('activateCharacterCard', of(args.card!)!.id); await sleep(6_000); await mood('恢复心情'); await sleep(3_000);
  const wide = await enterUnbound(app); await eyes(wide); await take(wide, '9-full-screen-calm', 8);
  await mood('难过'); await sleep(8_000); await take(wide, '10-full-screen-sad', 10); await wide.screenshot({ path: path.join(out, 'full-screen-sad-page.png'), omitBackground: false });
  await take(wide, '11-full-screen-sad-she-speaks', 14, () => sendChat(app.controls, '你在吗？')); await mood('开心'); await sleep(6_000); await take(wide, '12-full-screen-happy', 10);
  await leaveUnbound(app); await sleep(3_000);
  report.pageErrors = [...new Set(app.pageErrors)];
} catch (error) { report.error = String((error as Error).stack ?? error); console.error(report.error); process.exitCode = 1; } finally { fs.writeFileSync(path.join(out, 'rough.json'), JSON.stringify(report, null, 1)); await app.close().catch(() => {}); }
console.log(out); process.exit();
