// Boots electron/main.ts under the stand-ins: a line of hers still being written from the shared screen holds the one proactive-speech
// lease (the look line, the 一起听 pause line and her inner lines all go through it); the user turns sharing off. Prints `SHARE-OFF-REPORT <json>`.
import './boot';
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
const initiative = await import('../../../electron/wiring/initiative-wiring');
const senses = await import('../../../electron/wiring/senses-wiring');

const report: Record<string, unknown> = {};
for (const [name, off] of [['switch', () => call('setRuntimeState', { screenSharing: false })], ['windowGone', async () => senses.closeScreenShare()]] as const) {
  await call('setRuntimeState', { screenSharing: true });
  const gate = initiative.proactiveSpeechGate;
  // The scope the host itself keeps the gate on (a test scope of its own would be swapped out by the next mood publish, which also drops the line).
  const scope = (gate as unknown as { scope: string }).scope;
  const lease = gate.tryAcquire({ scope, opportunityId: `line-${name}`, expiresAt: Date.now() + 30_000 }, 'ambient');
  const before = !!lease && !lease.signal.aborted;
  await off();
  report[name] = { held: before && !!scope, dropped: lease?.signal.aborted === true, couldStillBeSaid: lease?.commit() === true };
}
process.stdout.write(`SHARE-OFF-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
