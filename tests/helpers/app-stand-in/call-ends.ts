// Boots electron/main.ts under the stand-ins and, in one app, starts a voice call several times and each time does one thing that ends it
// (tests/call-end-reason.test.ts): the real part table and wiring carry the reason, the real window events carry hiding and showing.
// Prints one line `CALL-END-REPORT <json>`: per act, the call's view after it.
import './boot';
import './local-asr';

process.env.SOFT_HEARTS_CLAUDE_PERSISTENT = '0';
process.env.SOFT_HEARTS_CLAUDE_CODE_LINK = 'off';
process.on('unhandledRejection', () => { /* the stand-ins leave some optional promises unanswered on purpose */ });
await import('../../../electron/main');
const state = (globalThis as Record<string, any>).__softHeartsStandIn;
await state.ready;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (done: () => unknown) => { for (let i = 0; i < 2400 && !done(); i++) await wait(25); };
await until(() => state.quit || state.dialogs.length || state.sent.some((m: any) => m.channel === 'desk:settings'));
const controls = state.windows.find((w: any) => w.role === 'controls');
controls.show();
const call = async (method: string, ...args: unknown[]) => state.handlers.get(`desk:${method}`)!({ sender: controls.webContents, senderFrame: controls.webContents.mainFrame }, ...args);
const lastView = () => state.sent.filter((m: any) => m.channel === 'desk:voice-call' && m.window === 'controls').at(-1)?.args[0];
const report: Record<string, any> = {};
let captured = '';

/** A call in the control window with its microphone open (as the window does), then `act`; the view once the call is off. */
async function ends(name: string, act: () => unknown): Promise<void> {
  try {
    await call('setVoiceCall', true);
    captured = (await call('openVoiceCapture') as { captureSessionId: string }).captureSessionId;
    await act();
    await until(() => lastView()?.on === false);
    report[name] = lastView();
    // The window says its microphone capture is torn down, so the next call can open one.
    const mic = state.sent.filter((m: any) => m.channel === 'desk:audio-capture-state').map((m: any) => m.args[0]?.slots?.microphone).filter(Boolean).at(-1);
    if (mic) await call('ackAudioCapture', { id: mic.id, source: 'microphone', revision: mic.revision, phase: 'lost' });
  } catch (error) { report[name] = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
}

await ends('typed', () => call('chat', { id: 'call-end-turn', messages: [{ role: 'user', content: '你好' }], attachments: [], sentAt: Date.now() }));
await until(() => state.sent.some((m: any) => m.channel === 'desk:stream' && m.args[0]?.id === 'call-end-turn' && (m.args[0]?.type === 'done' || m.args[0]?.type === 'error')));
await ends('newConversation', () => call('newConversation'));
/** I-298: a call goes on over `act` (another character); then the user hangs up. */
async function goesOn(name: string, act: () => Promise<unknown>): Promise<void> {
  try {
    await call('setVoiceCall', true);
    const opened = await call('openVoiceCapture') as { captureSessionId: string }, from = state.sent.length;
    await act();
    const since = state.sent.slice(from).filter((m: any) => m.window === 'controls'), args = (channel: string) => since.filter((m: any) => m.channel === channel).map((m: any) => m.args[0]);
    const next = args('desk:voice-conversation').filter((e: any) => e.type === 'revoked').at(-1)?.next;
    const mic = () => state.sent.filter((m: any) => m.channel === 'desk:audio-capture-state').map((m: any) => m.args[0]?.slots?.microphone).at(-1);
    const micId = mic()?.id;
    report[name] = { on: lastView()?.on, micClosed: args('desk:runtime').some((r: any) => r.voiceInput === false), ended: args('desk:voice-call').some((v: any) => v.on === false),
      moved: !!next && next.captureSessionId !== opened.captureSessionId, hears: await call('signalVoiceCapture', next?.captureSessionId, 'speech-start'), sameMic: !!micId && mic()?.chat === true,
      leftTaken: await call('signalVoiceCapture', opened.captureSessionId, 'speech-start') };
    if (name === 'back') { // what a switch gave back is sent in the call
      const line = '周末想去海边', shown = () => state.sent.slice(from).some((m: any) => m.channel === 'desk:voice-conversation' && JSON.stringify(m.args[0]).includes(line));
      const taken = await call('signalVoiceCapture', next?.captureSessionId, { say: line });
      await until(shown);
      report.voiced = [await call('signalVoiceCapture', next?.captureSessionId, { voiced: true }), await call('signalVoiceCapture', opened.captureSessionId, { voiced: true })]; // T held, a voice begins
      report.said = { taken, shown: shown(), on: lastView()?.on, old: await call('signalVoiceCapture', opened.captureSessionId, { say: '你好' }), odd: await call('signalVoiceCapture', next?.captureSessionId, { other: '你好' }) };
    }
    await call('setVoiceCall', false);
    report[name].afterHangUp = [lastView()?.on, lastView()?.ended, (await call('getRuntimeState') as any).voiceInput, await call('signalVoiceCapture', next?.captureSessionId, 'speech-start')];
    if (micId) await call('ackAudioCapture', { id: micId, source: 'microphone', revision: (mic() ?? {}).revision ?? 0, phase: 'lost' });
    const last = state.sent.filter((m: any) => m.channel === 'desk:audio-capture-state').map((m: any) => m.args[0]).filter((s: any) => s?.slots?.microphone).at(-1)?.slots.microphone;
    if (last) await call('ackAudioCapture', { id: last.id, source: 'microphone', revision: last.revision, phase: 'lost' });
  } catch (error) { report[name] = { error: `${(error as Error).name}: ${(error as Error).message}` }; }
}
const cards = await call('getCharacterCards') as { cards: { id: string }[]; activeId: string };
const other = cards.cards.find(card => card.id !== cards.activeId)!.id;
await goesOn('character', () => call('switchCharacter', other));
await goesOn('back', () => call('activateCharacterCard', cards.activeId));
// Someone with another model on stage, then in a call the bundled model is loaded: the model picks her card.
await call('activateCharacterCard', (cards.cards as { id: string; name?: string }[]).find(card => card.name === 'One')!.id);
await goesOn('model', () => call('useBundledModel'));
// Without a call a switch still turns voice input off.
await call('setRuntimeState', { voiceInput: true }); await call('openVoiceCapture');
await call('activateCharacterCard', (await call('getCharacterCards') as typeof cards).activeId === other ? cards.activeId : other);
report.noCall = (await call('getRuntimeState') as any).voiceInput;
{ const last = state.sent.filter((m: any) => m.channel === 'desk:audio-capture-state').map((m: any) => m.args[0]).filter((s: any) => s?.slots?.microphone).at(-1)?.slots.microphone;
  if (last) await call('ackAudioCapture', { id: last.id, source: 'microphone', revision: last.revision, phase: 'lost' }); }
await ends('slept', async () => {
  state.powerMonitor.emit('suspend'); state.powerMonitor.emit('resume');
  await call('signalVoiceCapture', captured, 'capture-failed');
});
await ends('hidden', () => controls.hide());
controls.show();
await wait(100);
report.shownAgain = lastView();
process.stdout.write(`CALL-END-REPORT ${JSON.stringify(report)}\n`, () => process.exit(0));
