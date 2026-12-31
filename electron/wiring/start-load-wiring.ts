// The start's own page loads, and what is said when the start fails (docs/claude/2026-12-29-slow-quit.md).
// - loadWindowAtStart: electron/wiring/shell-wiring.ts loadWindowsEarly. A failed load is tried again (foundation/page-life/start-load.ts);
//   the page watch leaves the window alone meanwhile, so only one of the two ever loads it. Every failed try is printed and recorded.
// - tellStartFailed: electron/main.ts's fatal catch. The box does not block the main thread (the old showErrorBox did: the quit switch
//   and the nightly update could not close the app under it), and what had started is stopped and hidden behind it.
import { app, BrowserWindow, dialog } from 'electron';
import { t } from '../../shared/foundation/ui-language';
import { holdForStart } from '../foundation/page-life/host';
import { loadAtStart } from '../foundation/page-life/start-load';
import { failedTestStart, fatalStartDialog } from './health-wiring';
import { recordStartLoad } from './page-life-wiring';
import { exiting } from './quit-wiring';

export async function loadWindowAtStart(win: BrowserWindow, window: 'control' | 'small', load: () => Promise<void>): Promise<void> {
  const contents = win.webContents, began = Date.now();
  // Why a load failed is not in its error: the page's process and the helper processes that ended meanwhile are said with it.
  const ended: string[] = [];
  const page = (_event: unknown, details: { reason?: string }) => { ended.push(`page:${details?.reason}`); };
  const helper = (_event: unknown, details: { type?: string; serviceName?: string; reason?: string }) => { ended.push(`${details?.serviceName ?? details?.type}:${details?.reason}`); };
  contents.on('render-process-gone', page);
  app.on('child-process-gone', helper);
  const release = holdForStart(contents);
  try {
    await loadAtStart({
      load,
      closing: () => exiting || win.isDestroyed(),
      wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
      failed: (attempt, code, again) => {
        console.error(`page-load-failed window=${window} try=${attempt} code=${code} again=${again} after=${Date.now() - began}ms ended=${ended.join(',') || 'nothing'}`);
        recordStartLoad(window, { event: again ? 'gone' : 'stopped', ended: 'load-failed', exitCode: code, recent: attempt, ms: null });
      },
      recovered: attempt => recordStartLoad(window, { event: 'back', ended: null, exitCode: null, recent: attempt, ms: Date.now() - began }),
    });
  } finally {
    release();
    contents.removeListener('render-process-gone', page);
    app.removeListener('child-process-gone', helper);
  }
}

/** The ready chain's one fatal catch: says so (a test app just ends) and quits. A quit that arrives first ends the app with the box open. */
export async function tellStartFailed(error: unknown, stopClock: () => void): Promise<void> {
  if (!failedTestStart(error) && !exiting) await showStartFailed(fatalStartDialog(error), stopClock); // exiting: not finishing is no failure then
  app.quit();
}
async function showStartFailed(detail: string, stopClock: () => void): Promise<void> {
  stopClock();
  for (const win of BrowserWindow.getAllWindows()) win.hide();
  const title = t('soft hearts 启动失败');
  await dialog.showMessageBox({ type: 'error', title, message: title, detail, noLink: true, buttons: [t('确定')] });
}
