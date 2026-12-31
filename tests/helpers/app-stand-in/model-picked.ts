// Boots electron/main.ts under the stand-ins and picks model files with 「载入」 (tests/model-picked-wired.test.ts): the real picker, settings,
// cards, queue and tray; her window's page is played by what it would report. Prints one line `MODEL-PICKED-REPORT <json>`.
import './boot';
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const electron = await import('electron') as unknown as { dialog: { showOpenDialog: unknown }; Menu: { buildFromTemplate: unknown } };
let tray: string[] = [];
electron.Menu.buildFromTemplate = (rows: { label?: string }[]) => { if (rows.some(row => /退出|Quit/u.test(row.label ?? ''))) tray = rows.map(row => row.label ?? ''); return {}; };
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
await waitUntil(() => state.sent.some((m: any) => m.channel === 'desk:settings'));
await wait(300);
const controls = state.windows.find((w: any) => w.role === 'controls'), small = state.windows.find((w: any) => w.role !== 'controls');
const from = (win: any) => async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, ...args) as any;
const call = from(controls), hers = from(small);
const now = async () => { const settings = await call('getSettings'), cards = await call('getCharacterCards'); return { model: settings.model as { url: string; name: string; path: string }, card: cards.activeId as string, cards: cards.cards.length as number }; };
const report: Record<string, any> = {};
try {
  const before = await now();
  await hers('noteStageWork', false, { asked: before.model.url, on: before.model.url });
  const file = path.join(process.env.SOFT_HEARTS_STAND_IN_ROOT!, 'her-new-one.pmx');
  copyFileSync(before.model.path, file);
  electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  // The file will not load: her window keeps the one from before.
  const broken = await call('selectAsset', 'model') as { url: string }, tried = await now();
  report.trying = { model: tried.model.url === broken.url, card: tried.card === before.card, cards: tried.cards - before.cards };
  await call('noteStageWork', false, { asked: broken.url, on: broken.url }); // the control window's preview is not her
  await wait(50); report.previewCounts = (await now()).cards - before.cards;
  await hers('noteStageWork', false, { asked: broken.url, on: before.model.url });
  const failed = await call('modelLoadOutcome', broken.url), back = await now();
  report.failed = { state: failed.state, kept: failed.kept === before.model.name, model: back.model.url === before.model.url, card: back.card === before.card, cards: back.cards - before.cards };
  // The same file, and this time she stands there with it.
  const good = await call('selectAsset', 'model') as { url: string };
  await hers('noteStageWork', false, { asked: good.url, on: good.url, missing: { count: 2, names: ['skin.png', 'hair.png'] } });
  const shown = await call('modelLoadOutcome', good.url), after = await now();
  report.shown = { state: shown.state, missing: shown.missing?.count, model: after.model.url === good.url, cards: after.cards - before.cards, hers: after.card !== before.card };
  // Her pictures are put back: picking the same file on her card loads it anew, at a new address.
  const again = call('bindCharacterModelFile', after.card);
  await waitUntil(async () => (await now()).model.url !== good.url, 'the same file is loaded again');
  const mended = (await now()).model;
  await hers('noteStageWork', false, { asked: mended.url, on: mended.url });
  await again;
  report.mended = { path: mended.path === after.model.path, card: (await now()).card === after.card };
  good.url = mended.url;
  report.trayQuiet = !tray.some(label => label.includes('没能载入'));
  // It cannot be loaded any more (as at the next start): the tray says so.
  await hers('noteStageWork', false, { asked: good.url, on: '' });
  report.tray = tray.some(label => label.includes('没能载入') && label.includes(after.model.name));
  // The file picker on the active card must wait for the companion, just like the stage picker above.
  const replacement = path.join(process.env.SOFT_HEARTS_STAND_IN_ROOT!, 'other.pmx');
  copyFileSync(before.model.path, replacement);
  electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [replacement] });
  const binding = async () => (await call('getCharacterCards')).cards.find((c: any) => c.id === after.card)?.modelName;
  const oldLink = await binding();
  const changing = call('bindCharacterModelFile', after.card);
  await waitUntil(async () => (await now()).model.url !== good.url, 'the selected file is tried');
  const trying = await now(), linkWhileTrying = await binding();
  await hers('noteStageWork', false, { asked: trying.model.url, on: good.url });
  const answer = await changing, restored = await now();
  report.badBinding = { delayed: linkWhileTrying === oldLink, restored: restored.model.url === good.url,
    sameCard: restored.card === after.card, sameLink: (await binding()) === oldLink, failed: !!answer?.notice };
  if (restored.model.url === good.url) {
    const retry = call('bindCharacterModelFile', after.card);
    await waitUntil(async () => (await now()).model.url === trying.model.url, 'the file is tried again');
    await hers('noteStageWork', false, { asked: trying.model.url, on: trying.model.url });
    const done = await retry;
    report.goodBinding = { success: !!done && !done.notice, linked: (await binding()) === trying.model.name, sameCard: (await now()).card === after.card };
  }
} catch (error) { report.error = String((error as Error)?.stack ?? error); }
process.stdout.write(`MODEL-PICKED-REPORT ${JSON.stringify(report)}\n`, () => process.exit(process.exitCode ?? 0));
