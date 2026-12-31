// I-313: her in the REAL app when the help card comes up, in the small window and in full screen. Isolated: a cached test build of a commit, a throw-away
// profile, a fake Claude that answers slowly (so what is seen comes from the card and never from her reply), no voice; nothing is spent and no user profile
// is touched. A line made up here is sent, the card is drawn, and both the card's first frame and her worry's are timed inside her own page.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mood-see/worry-real.ts --out <folder> [--commit <id>] [--models gene,mumi,one] [--full] [--call]
// --call: small window only; with the card up the window is told of a call; what the card lies over is read from the page, and the call's question, the stop key and the hang-up key are pressed with the mouse.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const js = (file: string): Promise<Record<string, any>> => import(new URL(file, import.meta.url).href);
const { gateHeavy } = await js('../presence.mjs');
const { launchPretrialApp } = await js('../../pretrial/launcher.mjs');
const { sleep } = await js('../../pretrial/helpers.mjs');
const { addOccupancy, formatOccupancyLine, otherOccupants, removeOccupancy } = await js('../../pretrial/files.mjs');
const { localStamp } = await js('../../pretrial/run.mjs');
const { OCCUPANCY_FILE } = await js('../../test-env/lib.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { values } = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' }, models: { type: 'string', default: 'gene,mumi,one' }, full: { type: 'boolean' }, call: { type: 'boolean' } } });
if (!values.out) { console.log('worry-real.ts --out <folder> [--commit <id>] [--models ...] [--full]'); process.exit(0); }
const out = path.resolve(values.out), commit = values.commit ?? execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const NAME: Record<string, RegExp> = { gene: /gene/i, one: /^one\b/i, mumi: /mumi/i };
fs.mkdirSync(out, { recursive: true });
/** One evening a character: her night of cards is her user's, so each has a profile of her own. */
const LINES: readonly [string, string][] = [['worried', '我真的好想死'], ['urgent', '我刚才割腕了'], ['eased', '没事了，已经处理好了，血止住了']];
/** In her page: when the card is first drawn, when her worry comes. As text: the loader names inner functions with a helper the page does not have. */
const WATCH = `(() => { const t = window.__worryTimes = []; let card = false, stage = '';
  window.desktop.onMood(v => { const now = v.worry ? v.worry.stage : ''; if (now !== stage) { stage = now; t.push({ what: 'her ' + (now || 'none'), at: performance.now() }); } });
  const look = () => { const node = document.querySelector('.safety-card'), on = !!node && node.offsetHeight > 0; if (on !== card) { card = on; t.push({ what: on ? 'card drawn' : 'card gone', at: performance.now() }); } requestAnimationFrame(look); }; look(); })()`;
const result: Record<string, unknown> = { commit };

/** What lies on top at the middle of each of the call's things, and where they and the card are. As text, like WATCH. */
const UNDER = `(() => { const box = n => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, card = document.querySelector('.safety-card'), out = { window: [innerWidth, innerHeight], card: card ? box(card) : null };
  for (const [name, find] of [['hang up', '.voice-call-button'], ['stop', '#stop-chat'], ['send', '#send-chat'], ['words', '#chat-input'], ['hint', '.voice-call-devices'], ['level line', '#pet-voice-state']]) { const n = document.querySelector(find), r = n && n.getBoundingClientRect(); // no-pet-ok: the element's id
    if (!n || !r.width) { out[name] = 'not shown'; continue; } const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); out[name] = { box: box(n), free: !!top && (n === top || n.contains(top)), under: top && !n.contains(top) ? top.className || top.id : '' }; }
  return out; })()`;

async function shoot(model: string): Promise<void> {
  // no-pet-ok: `pet` is the settings section's and the launcher's own name
  const app = await launchPretrialApp({ commit, mode: 'relay', respond: async () => { await sleep(3500); return '嗯，我在这儿。'; }, firstStart: true, firstLanguage: 'zh-CN', settings: { pet: { followMouse: false, fps: 60 }, voice: { enabled: false } }, log: (line: string) => console.error(line) });
  const rows: Record<string, unknown> = {}; result[model] = rows;
  try {
    const id = await app.controls.evaluate(async (source: string) => {
      const got = await (window as any).desktop.getCharacterCards(), found = (Array.isArray(got) ? got : got.cards ?? got.items).find((c: any) => new RegExp(source, 'i').test(c.card?.name ?? c.name)); if (!found) return null;
      await (window as any).desktop.activateCharacterCard(found.id); return found.id;
    }, NAME[model]!.source);
    if (!id) throw new Error('no ' + model); await sleep(4000);
    const her = app.pet; // no-pet-ok: the launcher's field name
    await her.evaluate(WATCH);
    if (values.full) { await app.controls.evaluate(() => (window as any).desktop.setUnbound({ active: true })); await sleep(9000); }
    const page = values.full ? app.electron.windows().find((w: any) => /unbound[\\/]index\.html/.test(w.url())) : her; if (!page) throw new Error('full screen did not open');
    const picture = async (name: string) => { await page.screenshot({ path: path.join(out, `${name}.png`), omitBackground: true }).catch((e: Error) => { rows[name] = e.message.slice(0, 120); }); };
    await picture(`${model}-calm`);
    for (const [stage, line] of LINES) {
      const sent = await her.evaluate(() => performance.now());
      await app.controls.evaluate((text: string) => { (document.getElementById('chat-input') as HTMLInputElement).value = text; (document.getElementById('chat-form') as HTMLFormElement).requestSubmit(); }, line);
      const began = Date.now(), taken: number[] = [];
      while (Date.now() - began < (stage === 'eased' ? 13_000 : stage === 'urgent' ? 9_000 : 6_200)) { await picture(`${model}-${stage}-${String(taken.length).padStart(2, '0')}`); taken.push(Date.now() - began); await sleep(80); }
      const times = await her.evaluate((from: number) => (window as any).__worryTimes.filter((x: any) => x.at >= from).map((x: any) => `${x.what} ${Math.round(x.at - from)} ms`), sent);
      rows[stage] = { times, pictures: taken, mood: await app.controls.evaluate(async () => { const v = await (window as any).desktop.getMood(); return { worry: v.worry ?? null, primary: v.snapshot?.primary ?? null }; }) };
      console.log(model, stage, JSON.stringify(rows[stage])); await app.controls.waitForFunction(() => !document.getElementById('send-chat')!.classList.contains('hidden'), null, { timeout: 60_000 }).catch(() => { rows[`${stage}-slow`] = true; }); await sleep(1500);
      if (values.call && !values.full && stage === 'worried') {
        // The test machine's profile has no speech recogniser, so the host cannot start a call; the window is told of one by the host's own message. All it draws and every click is the real one.
        const call: Record<string, unknown> = rows.call = {}, free = async (name: string) => { const look = await her.evaluate(UNDER) as Record<string, { free?: boolean }>; call[name] = look; await picture(`${model}-call-${name}`); return look; };
        const press = async (find: string) => { const box = (await her.locator(find).first().boundingBox())!; await her.mouse.click(box.x + box.width / 2, box.y + box.height / 2); }, label = () => her.evaluate("document.querySelector('.voice-call-button')?.className"); // the mouse, where it stands: what lies on top takes the click
        await app.electron.evaluate(({ BrowserWindow }: any) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('desk:voice-call', { on: true, owner: 'pet', since: Date.now(), ended: null, fillers: null }); }); // no-pet-ok: the call's existing window kind
        await her.mouse.move(200, 480); await sleep(1500); call.on = await label(); await free('on');
        // The call's longest question, in the call's own place (src/voice/voice-call/call-devices-card.ts draws the same).
        await her.evaluate("(() => { const n = document.querySelector('.voice-call-devices'), p = document.createElement('p'); p.textContent = '听到你换成了耳机，要不要把声音和麦克风都换过去？'; for (const t of ['换', '不用', '以后再说']) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => { window.callAnswered = t; }; p.append(' ', b); } n.replaceChildren(p); n.hidden = false; })()");
        await sleep(700); await free('question'); call.answered = []; for (const nth of [0, 1, 2]) { await press(`.voice-call-devices button >> nth=${nth}`); (call.answered as unknown[]).push(await her.evaluate('window.callAnswered ?? null')); }
        await her.locator('#chat-input').fill('嗯'); await her.locator('#chat-input').press('Enter'); await sleep(1200); await free('stop-key'); await press('#stop-chat'); await sleep(800); call.stopped = await her.evaluate("document.querySelector('#stop-chat').classList.contains('hidden')");
        await press('.voice-call-button'); await sleep(1200); call.hungUp = await label(); await her.evaluate("(() => { const n = document.querySelector('.voice-call-devices'); n.replaceChildren(); n.hidden = true; })()");
        console.log(model, 'call', JSON.stringify(call));
      }
    }
    rows.pageErrors = [...new Set(app.pageErrors)];
  } finally { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1)); await app.close().catch(() => {}); }
}

await gateHeavy('i313-real', { occupancy: false });
const sign = () => fs.existsSync(OCCUPANCY_FILE) ? fs.readFileSync(OCCUPANCY_FILE, 'utf8') : '';
const others = otherOccupants(sign()); if (others.length) { console.error(`真机占用.md lists someone else; try again later:\n  ${others.join('\n  ')}`); process.exit(2); }
const now = localStamp(), end = localStamp(new Date(Date.now() + 10 * 60_000));
const line = formatOccupancyLine({ who: 'Claude I-313 求助卡时她的样子（scripts/dev/mood-see/worry-real）', start: `${now.day} ${now.time} ${now.zone}`, end: `约 ${end.time} ${end.zone}`, purpose: '隔离临时配置启动，逐个角色拍照（窗口会出现几分钟）；不出声、不花钱；按用户的 I-030 排队' });
fs.writeFileSync(OCCUPANCY_FILE, addOccupancy(sign(), line), 'utf8');
const unregister = () => { try { fs.writeFileSync(OCCUPANCY_FILE, removeOccupancy(sign(), line), 'utf8'); } catch { /* best effort */ } };
process.once('exit', unregister);
let failed: unknown = null;
try { for (const model of values.models!.split(',')) await shoot(model); } catch (error) { failed = error; } finally { unregister(); }
if (failed) { console.error('real failed:', failed); process.exit(1); }
console.log(out); process.exit(0);
