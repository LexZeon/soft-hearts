// Boots electron/main.ts under the stand-ins, shares the screen and moves the shared source in every way a user can (tests/audit-c639-eyes-
// source.test.ts): the real part table, IPC handlers and wiring; the system's window list is made up. Prints `SOURCE-MOVES-REPORT <json>`.
import './boot';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const state = () => (globalThis as Record<string, any>).__softHeartsStandIn;
const { desktopCapturer } = await import('./electron');
const listed = new Map([['window:11:0', 'Film A'], ['window:22:0', 'Film B'], ['screen:9:0', 'Second screen']]);
(desktopCapturer as Record<string, unknown>).getSources = async () => [...listed].map(([id, name]) => ({ id, name, display_id: id, thumbnail: { isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }) } }));

// What was read off the old pictures and lives outside the vision context: how often each is told to drop it.
const dropped = { glance: 0, timeline: 0, presence: 0 };
const { ScreenGlance } = await import('../../../electron/senses/screen-glance');
const { WatchSession } = await import('../../../electron/senses/watch-notes/session');
const glance = ScreenGlance.prototype.forgetPictures, timeline = WatchSession.prototype.sourceMoved;
ScreenGlance.prototype.forgetPictures = function () { dropped.glance++; return glance.call(this); };
WatchSession.prototype.sourceMoved = function () { dropped.timeline++; return timeline.call(this); };

await import('../../../electron/main');
await state().ready;
await waitUntil(() => state().quit || state().dialogs.length || state().sent.some((m: any) => m.channel === 'desk:settings'), 'the app is up');
const controls = state().windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state().handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const senses = await import('../../../electron/wiring/senses-wiring');
await waitUntil(() => senses.userActivity, 'the activity reading is there');
const activity = senses.userActivity!, changed = activity.screenChanged;
activity.screenChanged = (on: boolean) => { if (!on) dropped.presence++; return changed(on); };

const cleared = () => state().sent.filter((m: any) => m.channel === 'desk:vision-context-cleared').length;
const report: Record<string, unknown> = {};
/** What one step cleared: the times both windows were told to drop her sight, and the three readings outside it. */
async function step(name: string, act: () => Promise<unknown>): Promise<void> {
  const before = { cleared: cleared(), ...dropped };
  try { await act(); } catch (error) { report[name] = `${(error as Error).name}: ${(error as Error).message}`; return; }
  report[name] = { sight: cleared() > before.cleared, glance: dropped.glance - before.glance, timeline: dropped.timeline - before.timeline, presence: dropped.presence - before.presence };
}
await call('screenSourceMenu');
await step('pickedWhileOff', () => call('chooseScreenSource', 'window:11:0'));
await step('shareOn', () => call('setRuntimeState', { screenSharing: true }));
await step('samePick', () => call('chooseScreenSource', 'window:11:0'));
await step('otherWindow', () => call('chooseScreenSource', 'window:22:0'));
await step('backToDefault', () => call('chooseScreenSource', null));
await step('secondScreen', () => call('chooseScreenSource', 'screen:9:0'));
await step('unplugged', async () => { listed.delete('screen:9:0'); await call('screenSourceMenu'); });
// Off, and at once on again: nothing read off the old opening may still be there (the watch timeline only looked once a second).
await step('shareOff', () => call('setRuntimeState', { screenSharing: false }));
await step('shareBack', () => call('setRuntimeState', { screenSharing: true }));
report.choice = (await call('getScreenSource') as { choice: string | null }).choice;
report.stillSharing = (await call('getRuntimeState') as { screenSharing: boolean }).screenSharing;
process.stdout.write(`SOURCE-MOVES-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
