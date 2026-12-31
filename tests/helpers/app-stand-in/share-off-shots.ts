// Boots electron/main.ts under the stand-ins: screenshots of watching together are on the disk and the user turns sharing off (by the
// switch and by the window that was shared being gone) or says 「别看」, first as shipped and then with 「关掉屏幕共享就马上删截图」 ticked. Counted before the call returns to the loop. Prints `SHOTS-REPORT <json>`.
import './boot';
import { readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { until as waitUntil } from '../until';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
const state = () => (globalThis as Record<string, any>).__softHeartsStandIn;

await import('../../../electron/main');
await state().ready;
await waitUntil(() => state().quit || state().dialogs.length || state().sent.some((m: any) => m.channel === 'desk:settings'), 'the app is up');
const controls = state().windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state().handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const senses = await import('../../../electron/wiring/senses-wiring');
await waitUntil(() => !!senses.watchTogether, 'watching together is made');
const cache = senses.watchTogether!.screenshots;
const root = path.join((senses.watchTogether as unknown as { ports: { directory: string } }).ports.directory, 'watch-screens');
const frames = (): string[] => { try { return readdirSync(root, { recursive: true }).map(String).filter(name => name.endsWith('.frame')); } catch { return []; } };
const count = (): number => frames().length;

const report: Record<string, Record<string, unknown>> = { plain: {}, ticked: {} };
const roads = [['switch', () => call('setRuntimeState', { screenSharing: false })], ['windowGone', async () => senses.closeScreenShare()],
  ['noLook', () => call('sharedAttachments', { text: '别看我屏幕' })]] as const;
for (const pass of ['plain', 'ticked'] as const) {
  if (pass === 'ticked') { const seen = await call('getSettings'); await call('saveSettings', { ...seen, deleteShotsOnShareOff: true }, undefined, seen); }
  for (const [name, off] of roads) {
    await call('setRuntimeState', { screenSharing: false });
    for (const name of frames()) unlinkSync(path.join(root, name)); // the pictures only: Windows refuses a file in a folder it is still removing
    await call('setRuntimeState', { screenSharing: true });
    const at = Date.now();
    await cache.put('gene', `${name}a`, 'data:image/jpeg;base64,AAAA', at);
    await cache.put('mumi', `${name}b`, 'data:image/jpeg;base64,AAAA', at);
    const kept = count();
    await off();
    report[pass][name] = { kept, left: count() };
  }
}
process.stdout.write(`SHOTS-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
