// Boots electron/main.ts under the stand-ins and ends a window's page in every way a user met (tests/page-comes-back.test.ts): the real part
// table, wiring and window events; a page "loads" as tests/helpers/app-stand-in/electron.ts plays it. Prints `PAGE-DIES-REPORT <json>`.
import './boot';
import './local-asr';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const state = () => (globalThis as Record<string, any>).__softHeartsStandIn, STAGE_MS = 120;
/** What a page does by itself once it runs: her small window's and the control window's say when their stage is there; a full-screen one, that she is on it. */
const heldBack = new Set<unknown>(), loads = new Map<unknown, number>();
(globalThis as Record<string, any>).__standInOnLoad = (_role: string, contents: any) => {
  loads.set(contents, (loads.get(contents) ?? 0) + 1);
  const from = (method: string, value: unknown) => state().handlers.get(method)?.({ sender: contents, senderFrame: contents.mainFrame }, value), own = state().windows.slice(0, 2).some((w: any) => w.webContents === contents);
  setTimeout(() => { if (heldBack.has(contents) || contents.isCrashed()) return; void Promise.resolve().then(() => own ? from('desk:noteStageWork', false) : from('unbound:ready', { ok: true })).catch(() => {}); }, STAGE_MS);
};
await import('../../../electron/main');
await state().ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** A wait that gave up is told in the report: a step that waits for something that can never come costs a minute and fails nothing by itself. */
let gaveUp = 0;
const until = async (done: () => unknown) => { for (let i = 0; i < 2400 && !done(); i++) await wait(25); if (!done()) gaveUp++; return !!done(); };
await until(() => state().quit || state().dialogs.length || state().sent.some((m: any) => m.channel === 'desk:settings'));
await wait(300);
const controls = state().windows.find((w: any) => w.role === 'controls'), small = state().windows.find((w: any) => w.role !== 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state().handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const loaded = () => loads.get(small.webContents) ?? 0;
const seen = () => small.isVisible() && !small.isMinimized() && !small.webContents.isCrashed();
const sentTo = (from: number, channel: string) => state().sent.slice(from).filter((m: any) => m.channel === channel && m.window === small.role).length;
const report: Record<string, any> = {};

/** `lose` her, then `press`: seen again, and what the press answered (without 'moved': beside the control window she steps aside by herself, electron/stage/companion-step-aside.ts). */
async function brings(name: string, lose: () => unknown, press: () => Promise<unknown>): Promise<void> {
  const before = loaded();
  try { await lose(); const answer = await press() as { recovered?: string[] } | undefined;
    report[name] = { seen: await until(seen), loaded: loaded() - before, ...(answer?.recovered ? { did: answer.recovered.filter(step => step !== 'moved') } : {}) }; }
  catch (error) { report[name] = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
  await wait(120);
}
const die = () => small.webContents.forcefullyCrashRenderer();
const nothing = async () => undefined;

await brings('alone', die, nothing);
await brings('recoverDead', () => { die(); }, () => call('recoverPet')); // no-pet-ok: the existing API and channel names
await brings('showDead', () => { die(); }, () => call('setPetVisible', true)); // no-pet-ok: the existing API and channel names
await brings('showMinimized', () => { small.minimize(); }, () => call('setPetVisible', true)); // no-pet-ok: the existing API and channel names
await brings('recoverMinimized', () => { small.minimize(); }, () => call('recoverPet')); // no-pet-ok: the existing API and channel names
// A call in her window whose page dies: it ends for that, and the next page is told once.
try {
  const hers = async (method: string, ...args: unknown[]) => state().handlers.get(`desk:${method}`)!({ sender: small.webContents, senderFrame: small.webContents.mainFrame }, ...args);
  await hers('setVoiceCall', true); await hers('openVoiceCapture');
  die();
  await until(() => seen());
  const first = await hers('getVoiceCall') as { on: boolean; ended: string }, second = await hers('getVoiceCall') as { away?: string };
  report.call = { on: first.on, ended: first.ended, told: !!(first as { away?: string }).away, again: !!second.away };
} catch (error) { report.call = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
await wait(150);
// Her model takes long to load, and the user presses every way there is, again and again: one load, and she arrives.
{ heldBack.add(small.webContents); const before = loaded(); die(); small.webContents.mainFrame.executeJavaScript = () => new Promise(() => {}); await until(() => !small.webContents.isCrashed());
  for (let i = 0; i < 3; i++) { await call('setPetVisible', true); await call('recoverPet'); await wait(700); } // no-pet-ok: the existing API and channel names
  report.pressing = { loaded: loaded() - before, seen: seen() }; delete small.webContents.mainFrame.executeJavaScript; small.webContents.mainFrame.executeJavaScript = async () => 0;
  heldBack.delete(small.webContents); await state().handlers.get('desk:noteStageWork')!({ sender: small.webContents, senderFrame: small.webContents.mainFrame }, false); }
// She is out on the full screen, and the user presses 显示桌宠 in the control window: home and seen, without an error, whatever state either page is in.
const full = () => state().windows.find((w: any) => w !== small && w !== controls && !w.isDestroyed() && w.isVisible() && loads.has(w.webContents)), where = async () => (await call('getUnbound') as { state: string }).state;
async function out(name: string, lose: (page: any) => unknown): Promise<void> {
  try { await call('setUnbound', { active: true }); await until(() => full() && !small.isVisible()); const was = await where(), page = full(); lose(page); // no-pet-ok: her window
    await call('setPetVisible', true); report[name] = { was, now: await where(), closed: page.isDestroyed(), seen: await until(seen) }; } // no-pet-ok: the existing API and channel names
  catch (error) { report[name] = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
  await wait(200);
}
await out('outWell', () => {}); await out('outSmallDead', die); await out('outFullStuck', page => { page.webContents.mainFrame.executeJavaScript = () => new Promise(() => {}); });
// Her small window's page dies while she is out: the page that comes back asks what any page asks at its start, and is told that she is on screen
// (src/wiring/output-hold-wiring.ts keeps the speaker open for that). What the control window may ask stays refused to it.
try {
  const hers = async (method: string) => state().handlers.get(`desk:${method}`)!({ sender: small.webContents, senderFrame: small.webContents.mainFrame });
  await call('setUnbound', { active: true }); await until(() => full() && !small.isVisible());
  const before = loaded(); die(); const back = await until(() => loaded() > before && !small.webContents.isCrashed());
  report.outPageBack = { back, now: await where(), window: small.isVisible(), told: (await hers('getWindowVisibility') as { visible: boolean }).visible, view: await hers('getUnbound').then(() => 'given', () => 'refused') };
  await call('setUnbound', { active: false }); await until(seen);
} catch (error) { report.outPageBack = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
await wait(200);
// The full screen's own page dies: she is home, and the row says which page it was.
try { await call('setExperienceJournal', true); await call('setUnbound', { active: true }); await until(() => full() && !small.isVisible()); full().webContents.forcefullyCrashRenderer();
  const rows = async () => ((await call('getJournal') as { entries: any[] }).entries).filter(row => row.type === 'page-life');
  let own: any; await waitUntil(async () => own = (await rows()).find(row => row.window === 'full'), 'the page-life row of the full screen');
  report.fullDies = { now: await where(), seen: await until(seen), row: own && [own.event, own.ended, own.exitCode, own.recent] };
} catch (error) { report.fullDies = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
await wait(150);
// Again and again: it stops, asks once, and the press brings her.
await call('recoverPet'); await wait(150); // no-pet-ok: the existing API and channel names
const from = state().sent.length; let deaths = 0;
state().messageBoxes = []; state().messageAnswer = 1; // 先不用
// She comes back, or the watch has stopped and asked (the endings above count too, so it may stop at the first of these).
for (; deaths < 4; deaths++) { die(); if (deaths < 3) await until(() => seen() || state().messageBoxes.length); await wait(60); }
const stopped = loaded(); await wait(3_000);
report.storm = { stays: loaded() === stopped && !seen(), asked: state().messageBoxes.length };
await brings('recoverStopped', nothing, () => call('recoverPet')); // no-pet-ok: the existing API and channel names
report.told = sentTo(from, 'desk:pet-recovered') >= 1; // no-pet-ok: the existing API and channel names
// 退出 with a page that does not answer: once nothing holds the quit, what is still open is closed.
{ const { app } = await import('./electron'); let held = 0; const quit = () => { const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; held++; } }; app.emit('before-quit', event); return event.defaultPrevented; };
  await waitUntil(() => !quit(), 'quit to be let through'); const open = small.isDestroyed(); await until(() => small.isDestroyed()); report.quit = { held: held > 0, open: !open, closed: small.isDestroyed() }; }
report.gaveUp = gaveUp;
process.stdout.write(`PAGE-DIES-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
