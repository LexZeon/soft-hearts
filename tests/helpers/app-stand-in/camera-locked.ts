// Boots electron/main.ts under the stand-ins with the camera on and the microphone off, and locks the screen (tests/camera-when-locked-app.test.ts,
// docs/claude/2026-12-28-call-when-locked.md): from the system's event to what the windows, the permission handler and her next typed turn are told.
// No screen is locked, no camera is opened. Prints one line `CAMERA-LOCKED-REPORT <json>`.
import './boot';
import './local-asr';
import { PoseComponentStore } from '../../../electron/senses/pose/component-store';

// The pose component is there too, so that 「姿势识别」 can be switched on (its window is a stand-in's).
(PoseComponentStore.prototype as unknown as { checkInstalled(this: { component: string }): Promise<boolean> }).checkInstalled = async function () { return this.component !== 'face'; };
process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
type Check = (contents: unknown, permission: string, origin: string, details: { isMainFrame: boolean; mediaType: string }) => boolean;
let check!: Check;
const { session } = await import('electron') as unknown as { session: { defaultSession: Record<string, unknown> } }, inert = session.defaultSession;
session.defaultSession = new Proxy(inert, { get: (target, name) => name === 'setPermissionCheckHandler' ? (handler: Check) => { check = handler; } : target[name as string] });
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
const calls = (globalThis as Record<string, any>).__softHeartsClaudeCalls as { prompt: string; systemPrompt?: string }[];
await state.ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (done: () => unknown, tries = 1200) => { for (let i = 0; i < tries && !done(); i++) await wait(25); };
await until(() => state.quit || state.dialogs.length || state.sent.some((m: any) => m.channel === 'desk:settings'));
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args) as any;
const runtime = () => state.sent.filter((m: any) => m.channel === 'desk:runtime' && m.window === 'controls').at(-1)?.args[0];
let asked = 0, idle: number | Error = 0;
state.powerMonitor.getSystemIdleTime = () => { asked++; if (idle instanceof Error) throw idle; return idle; };
let system = 'unknown'; const looks: (() => void)[] = [], every = globalThis.setInterval;
state.powerMonitor.getSystemIdleState = () => system;
(globalThis as any).setInterval = (run: () => void, ms: number, ...rest: unknown[]) => { if (ms === 5000) looks.push(run); return (every as any)(run, ms, ...rest); };
await call('setUserActivity', false); // nobody else asks the system
const mayOpen = () => check(controls.webContents, 'media', 'file://', { isMainFrame: true, mediaType: 'video' });
/** [locked, the camera's switch, may the window open the camera, how often the system was asked] */
const look = (from = asked) => { const open = mayOpen(), now = runtime(); return [now?.locked === true, now?.cameraSharing === true, open, asked - from]; };
const lock = (seconds: number | Error) => { idle = seconds; const from = asked; state.powerMonitor.emit('lock-screen'); return look(from); };
const unlock = () => { state.powerMonitor.emit('unlock-screen'); return look(); };
let turn = 0;
/** What her model is given for one typed line. */
const typed = async (text: string) => { const from = calls.length, id = `camera-locked-${++turn}`; await call('chat', { id, messages: [{ role: 'user', content: text }], attachments: [], sentAt: Date.now() });
  await until(() => state.sent.some((m: any) => m.channel === 'desk:stream' && m.args[0]?.id === id && ['done', 'error', 'stopped'].includes(m.args[0]?.type))); await wait(200);
  return calls.slice(from).map(c => `${c.systemPrompt ?? ''}\n${c.prompt}`).join('\n'); };

const report: Record<string, any> = {};
try {
  report.off = lock(4); unlock();
  await call('setRuntimeState', { cameraSharing: true, cameraImages: true });
  report.before = look();
  report.computer = lock(600); report.computerOpen = unlock();
  report.unclear = lock(new Error('no answer')); report.unclearOpen = unlock();
  lock(600); state.powerMonitor.emit('suspend'); state.powerMonitor.emit('resume'); report.woken = look(); report.wokenOpen = unlock();
  looks.length = 0; system = 'locked'; lock(4); looks[0]!(); system = 'active'; looks[0]!(); report.missed = look(); system = 'unknown'; unlock();
  report.self = lock(4); report.selfOpen = unlock();
  const NOTE = /（从 \d\d:\d\d 到 \d\d:\d\d，用户的电脑锁着屏，这段时间摄像头停着，你没有看到用户。）/u;
  const first = await typed('我回来了'), second = await typed('今天有点累');
  report.told = { spoke: first.includes('我回来了') && second.includes('今天有点累'), first: NOTE.test(first), second: NOTE.test(second), heard: /没有听到用户这边/u.test(first + second) };
  // Behind the computer's own lock the microphone is turned on as well: everything rests.
  lock(600); await call('setRuntimeState', { voiceInput: true }); report.micBehind = look(); report.micBehindOpen = unlock(); await call('setRuntimeState', { voiceInput: false });
  // Behind the computer's own lock the other camera switch, first one way, then the other: a picture may not start to leave there.
  for (const [was, more] of [['cameraLocal', 'cameraImages'], ['cameraImages', 'cameraLocal']] as const) {
    await call('setRuntimeState', { cameraImages: false, cameraLocal: false }); await call('setRuntimeState', { [was]: true }); const from = lock(600), on = runtime()?.[was] === true && !from[0];
    await call('setRuntimeState', { [more]: true }); report[`beside:${was}`] = [on, ...look(), unlock()[2]];
  }
  await call('setRuntimeState', { cameraLocal: false }); await typed('嗯');
  await call('setRuntimeState', { cameraImages: false, cameraSharing: false });
  const quiet = await typed('那我去忙了'); report.offTold = NOTE.test(quiet);
  // The control window's snapshot: the camera without either switch.
  await call('setCameraPermission', true); report.snapshot = look(); report.snapshotLocked = lock(4); await call('setCameraPermission', false); report.snapshotOpen = unlock();
  report.offAgain = lock(4); await call('setCameraPermission', true); report.snapshotBehind = look(); await call('setCameraPermission', false); unlock();
} catch (error) { report.error = `${(error as Error).stack}`; }
process.stdout.write(`CAMERA-LOCKED-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
