// Boots electron/main.ts under the stand-ins and changes characters while her window never says a word about any model
// (tests/switch-at-once.test.ts): a slow or broken model is no reason to hold 「换成她」, nor the settings behind it.
// Prints one line `SWITCH-AT-ONCE <json>`.
import './boot';
import { copyFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const electron = await import('electron') as unknown as { dialog: { showOpenDialog: unknown } };
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
await waitUntil(() => state.sent.some((m: any) => m.channel === 'desk:settings'));
await wait(300);
const controls = state.windows.find((w: any) => w.role === 'controls');
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args) as any;
const now = async () => ({ model: (await call('getSettings')).model as { url: string; path: string }, card: (await call('getCharacterCards')).activeId as string });
/** Milliseconds, or 'held' when it has not come after 20 s. */
const timed = async (run: Promise<unknown>) => { const from = performance.now(); return Promise.race([run.then(() => Math.round(performance.now() - from)), wait(20_000).then(() => 'held' as const)]); };
const report: Record<string, any> = {};
try {
  // A card of the user's own, with a model file of its own.
  const first = await now(), file = path.join(process.env.SOFT_HEARTS_STAND_IN_ROOT!, 'own.pmx');
  copyFileSync(first.model.path, file);
  await call('createCharacterForCurrentModel');
  const mine = (await now()).card;
  await call('switchCharacter', first.card);
  electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  await call('bindCharacterModelFile', mine);
  const start = await now();
  report.there = await timed(call('switchCharacter', mine));
  const came = await now();
  report.came = { from: start.card === first.card, card: came.card === mine, model: came.model.url !== start.model.url };
  const settings = await call('getSettings'), back = call('switchCharacter', first.card);
  await wait(60); // the switch is at work
  report.saved = await timed(call('saveSettings', { ...settings, groundShadow: !settings.groundShadow }, undefined, settings));
  report.back = await timed(back);
  report.home = (await now()).card === first.card;
  // The file is gone: she comes, the model on the stage stays, and the page is told.
  rmSync(file);
  const answer = await call('switchCharacter', mine) as { notice?: string }, end = await now();
  report.gone = { card: end.card === mine, model: end.model.url === start.model.url, told: /模型不可用/u.test(answer.notice ?? '') };
} catch (error) { report.error = String((error as Error)?.stack ?? error); }
process.stdout.write(`SWITCH-AT-ONCE ${JSON.stringify(report)}\n`, () => process.exit(process.exitCode ?? 0));
