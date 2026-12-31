// Boots electron/main.ts under the stand-ins with a window's first page load failing (tests/start-load.test.ts). STAND_IN_START_FAIL:
// once (the control window's first load), renderer (the same, its page process gone with it), always, missing (no such file). With
// `always` and `missing` the failure box is left open, then the quit switch arrives. Prints `START-LOAD-REPORT <json>`.
import './boot';
import './local-asr';
import path from 'node:path';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
// The profile is not "inside the temp folder" for the app, so a failed start takes the user's path (a box), not a test app's (exit 1).
process.env.TEMP = process.env.TMP = process.env.TMPDIR = path.join(process.env.SOFT_HEARTS_STAND_IN_ROOT!, 'elsewhere');
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const mode = process.env.STAND_IN_START_FAIL!;
const attempts: { role: string; at: number }[] = [];
(globalThis as Record<string, any>).__standInLoadFails = (role: string, contents: any) => {
  attempts.push({ role, at: Date.now() });
  const count = attempts.filter(a => a.role === role).length;
  if (role !== 'controls' || ((mode === 'once' || mode === 'renderer') && count > 1)) return null;
  if (mode === 'renderer') contents.forcefullyCrashRenderer();
  const errno = mode === 'missing' ? -6 : -2;
  return Object.assign(new Error(`${mode === 'missing' ? 'ERR_FILE_NOT_FOUND' : 'ERR_FAILED'} (${errno}) loading 'file:///index.html'`), { errno });
};
const electron = await import('./electron');
const boxes: { title?: string; detail?: string; message?: string }[] = [];
(electron.dialog as any).showMessageBox = (...args: any[]) => { boxes.push(args.at(-1)); return new Promise(() => {}); }; // left open
const state = () => (globalThis as Record<string, any>).__softHeartsStandIn;
const started = Date.now();
await import('../../../electron/main');
await state().ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const fails = mode === 'always' || mode === 'missing';
await waitUntil(() => state().quit || state().dialogs.length || boxes.length || (!fails && attempts.filter(a => a.role === 'controls').length > 1), 'the start to end one way or the other', 120_000);
const failedAfterMs = Date.now() - started;
await wait(1_500); // nothing else may load a page meanwhile
const report = { attempts: attempts.map(a => ({ role: a.role, at: a.at - started })), failedAfterMs, errorBoxes: state().dialogs.length,
  boxes: boxes.map(b => `${b.message ?? ''}\n${b.detail ?? ''}`), quitBeforeSwitch: state().quit as boolean, quitAfterSwitch: false };
if (boxes.length) {
  electron.app.emit('second-instance', {}, ['soft-hearts', '--soft-hearts-quit'], '', { softHeartsQuit: 1 });
  await waitUntil(() => state().quit, 'the quit switch to close the app with the box open').catch(() => {});
  report.quitAfterSwitch = state().quit;
}
process.stdout.write(`START-LOAD-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
