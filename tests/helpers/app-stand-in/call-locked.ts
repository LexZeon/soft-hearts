// Boots electron/main.ts under the stand-ins, starts a call with the camera on and locks the screen in it (tests/call-when-locked.test.ts,
// docs/claude/2026-12-28-call-when-locked.md): the real wiring from the system's event to what every window is told. No screen is locked, no
// device is opened. Prints one line `CALL-LOCKED-REPORT <json>`.
import './boot';
import './local-asr';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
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
const last = (channel: string, window: string) => state.sent.filter((m: any) => m.channel === channel && m.window === window).at(-1)?.args[0];

/** How long ago the keyboard or mouse was touched, as the system would say; every question is counted (「知道你是不是在忙」 is off below, so nobody else asks). */
let asked = 0, idle: number | Error = 0;
state.powerMonitor.getSystemIdleTime = () => { asked++; if (idle instanceof Error) throw idle; return idle; };
await call('setUserActivity', false);
/** Whether the system says the screen is locked, and with what threshold it was asked; the app's own "still locked?" timer is run by hand. */
let system = 'active'; const thresholds: number[] = [], looks: (() => void)[] = [], every = globalThis.setInterval;
state.powerMonitor.getSystemIdleState = (threshold: number) => { thresholds.push(threshold); return system; };
(globalThis as any).setInterval = (run: () => void, ms: number, ...rest: unknown[]) => { if (ms === 5000) looks.push(run); return (every as any)(run, ms, ...rest); };

/** What a real window does with a descriptor: opens it, and says so when it is closed. */
let held: any = null;
const devices = async () => {
  for (let i = 0; i < 6; i++) {
    const now = last('desk:audio-capture-state', 'controls')?.slots?.microphone ?? null;
    if (held && (!now || now.id !== held.id)) { const id = held.id, gone = state.sent.filter((m: any) => m.channel === 'desk:audio-capture-state').map((m: any) => m.args[0]?.slots?.microphone).filter((m: any) => m?.id === id).at(-1); held = null; // its newest description, as the window has it
      await call('ackAudioCapture', { id: gone.id, source: 'microphone', revision: gone.revision, phase: 'released' }); }
    else if (now && !held) { held = now; await call('ackAudioCapture', { id: now.id, source: 'microphone', revision: now.revision, phase: 'ready' }); }
    await wait(10);
  }
};
const look = async (from = asked) => {
  await devices();
  const runtime = last('desk:runtime', 'controls'), mine = last('desk:voice-call', 'controls'), hers = state.sent.filter((m: any) => m.channel === 'desk:voice-call' && m.window !== 'controls').at(-1)?.args[0];
  return { microphone: !!last('desk:audio-capture-state', 'controls')?.slots?.microphone, voiceInput: runtime?.voiceInput, camera: runtime?.cameraSharing, held: runtime?.cameraHeld === true, locked: runtime?.locked === true,
    on: mine?.on, says: mine?.locked === true, hersSays: hers?.locked === true, asked: asked - from };
};
const lock = async (seconds: number | Error) => { idle = seconds; const from = asked; state.powerMonitor.emit('lock-screen'); return look(from); };
const unlock = async () => { state.powerMonitor.emit('unlock-screen'); return look(); };

const report: Record<string, any> = {};
try {
  await call('setVoiceCall', true);
  const capture = (await call('openVoiceCapture') as { captureSessionId: string }).captureSessionId;
  await call('setRuntimeState', { cameraSharing: true, cameraImages: true });
  report.before = await look();
  report.self = await lock(4); report.selfOpen = await unlock();
  report.computer = await lock(600); report.computerOpen = await unlock();
  report.unclear = await lock(new Error('no answer')); report.unclearOpen = await unlock();
  // Asleep behind the locked screen, awake again, unlocked: the call is still the same one.
  await lock(4); state.powerMonitor.emit('suspend'); state.powerMonitor.emit('resume'); report.slept = await look(); report.sleptOpen = await unlock();
  report.sameCapture = await call('signalVoiceCapture', capture, 'speech-start'); await call('signalVoiceCapture', capture, 'endpoint');
  // The next words in the call: her model is told once from when to when nothing was heard.
  const said = async (line: string) => { const from = calls.length; await call('signalVoiceCapture', capture, { say: line }); await until(() => calls.length > from); await wait(200); return calls.slice(from).map(c => `${c.systemPrompt ?? ''}\n${c.prompt}`).join('\n'); };
  const first = await said('我回来了'), second = await said('今天有点累');
  const note = /（从 \d\d:\d\d 到 \d\d:\d\d，用户的电脑锁着屏，这段时间你没有听到用户这边的声音。）/u;
  report.told = { spoke: first.includes('我回来了') && second.includes('今天有点累'), first: note.test(first), second: note.test(second) };
  // Turned off behind the lock: still off when it opens.
  await lock(4); await call('setRuntimeState', { cameraSharing: false }); await call('setVoiceCall', false); report.hungUp = await look(); report.hungUpOpen = await unlock();
  // Nothing hears: the system is not asked, and a microphone turned on behind that lock waits for the unlock.
  report.silent = await lock(4); await call('setRuntimeState', { voiceInput: true }); report.turnedOn = await look(); report.turnedOnOpen = await unlock();
  // The computer locked it; the microphone goes off and is asked for again behind the lock, as the user's own Claude would.
  await lock(600); await call('setRuntimeState', { voiceInput: false }); await call('setRuntimeState', { voiceInput: true }); report.againBehind = await look(); report.againBehindOpen = await unlock();
  // The computer locked it, slept, and was woken without being unlocked.
  await lock(600); state.powerMonitor.emit('suspend'); state.powerMonitor.emit('resume'); report.woken = await look(); report.wokenOpen = await unlock();
  // The system never sent "unlocked": it is asked, and believed only when it had said "locked" in this lock.
  const ask = async () => { const from = asked; for (const run of looks.splice(0)) run(); return look(from); };
  system = 'active'; await lock(4); report.neverSaid = await ask(); await unlock(); looks.length = 0;
  system = 'locked'; await lock(4); system = 'unknown'; looks[0]!(); system = 'locked'; looks[0]!(); report.stillLocked = await look();
  system = 'active'; report.missed = await ask(); report.thresholds = Math.min(...thresholds); system = 'active'; await unlock();
  // 语音输入 left on, without a call.
  const { senseDeviceNow } = await import('../../../electron/wiring/sense-device-wiring'); // what the user's own Claude is told about the devices
  report.input = await lock(4); report.device = senseDeviceNow('microphone'); report.inputOpen = await unlock(); report.deviceOpen = senseDeviceNow('microphone');
  // By itself, after the app is done with it: what was half said ends when the devices close, and only then.
  const { wireCallLocked } = await import('../../../electron/wiring/call-locked-wiring'), did: string[] = [], on = new Map<string, () => void>();
  wireCallLocked({ media: () => undefined, mediaChanged() {}, voiceCall: { on: false, controller: { since: null }, voiceChanged() {} }, halfSaid: () => { did.push('over'); }, power: { on: (event, then) => on.set(event, then), getSystemIdleTime: () => 4 } })
    .switched();
  on.get('lock-screen')!(); report.halfSaidOff = did.length;
  wireCallLocked({ media: () => ({ state: { voiceInput: true }, holdForLock: () => { did.push('close'); return false; } }) as never, mediaChanged() {}, voiceCall: { on: false, controller: { since: null }, voiceChanged() {} }, halfSaid: () => { did.push('over'); },
    power: { on: (event, then) => on.set(event, then), getSystemIdleTime: () => 4 } });
  on.get('lock-screen')!(); on.get('unlock-screen')!(); report.halfSaid = did;
} catch (error) { report.error = `${(error as Error).stack}`; }
process.stdout.write(`CALL-LOCKED-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
