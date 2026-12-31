// no-pet-ok-file: the companion window's existing name in the wiring's needs and as a media owner
// Reviews c634 (8, 9, 10) and c636 (3, 8, the character switch), docs/claude/2026-12-24-review-c634-636-calls.md: only minimized, she is still
// here; hanging up a call that never connected leaves what she reads alone and leaves no word behind; what was heard over the character who
// left is nothing of the one who came. Fakes only: no window, no microphone, no sound.
// Reads as text: 'electron/wiring/voice-wiring.ts', 'electron/wiring/senses-voice-input-wiring.ts', 'electron/wiring/senses-look-wiring.ts',
// 'electron/wiring/brain-cleanup-wiring.ts', 'electron/wiring/stage-window-wiring.ts'.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { ReadCancelCauses } from '../electron/voice/read-cancel-cause';
import { gateClip, type UtteranceGatePorts } from '../electron/voice/utterance-gate';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { wireCallListen, type CallListenNeeds } from '../electron/wiring/call-listen-wiring';
import { lateReader } from '../electron/wiring/reading-settlement-wiring';
import { setEarlyOn } from '../shared/foundation/early-features';
import { abortsWithClosedWindow, herHere, leaveClearsVision, toTray, windowPresenceFacts } from '../shared/foundation/step-away';
import type { RuntimeState } from '../shared/foundation/runtime-state';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { encodeWav } from '../src/senses/voice-pcm';
import { until } from './helpers/until';
import { WIRING_PRELUDE, wiringFunction, wiringOption } from './helpers/wiring-source';

/** A window as Windows has it: minimized is not visible; hide() leaves a minimized one minimized. */
class Win {
  visible = true; minimized = false; crashed = false;
  readonly webContents: { id: number; isDestroyed(): boolean; isCrashed(): boolean; send(): void };
  constructor(id: number) { this.webContents = { id, isDestroyed: () => false, isCrashed: () => this.crashed, send() {} }; }
  isDestroyed() { return false; } isVisible() { return this.visible; } isMinimized() { return this.minimized; }
  hide() { this.visible = false; }
  minimize() { this.visible = false; this.minimized = true; }
}
const run = <T>(body: string, env: Record<string, unknown>): T => new Function(...Object.keys(env),
  ts.transpileModule(`${WIRING_PRELUDE}\n${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(env)) as T;
const presence = `${wiringFunction('herOnScreen')}\n${wiringFunction('herHereNow')}\n`;
/** Where she can be, and whether she is still here. */
const places: [string, (win: Win) => void, boolean][] = [
  ['shown', () => {}, true], ['minimized', win => win.minimize(), true],
  ['in the tray', win => toTray(win), false], ['minimized, then in the tray', win => { win.minimize(); toTray(win); }, false],
];

for (const [place, go, here] of places) {
  test(`her window is ${place}: a late reading with the chat page gone ${here ? 'is hers to read' : 'has no reader'}`, () => {
    const companion = new Win(7), controls = new Win(8); controls.crashed = true; go(companion);
    const reader = lateReader({ needs: { pet: companion, controls } as never, windows: () => [companion, controls] as never }, 8);
    assert.equal(reader === (companion as never), here); assert.equal(reader === null, !here);
  });

  test(`her window is ${place} and the chat page closes: the reply asked for there ${here ? 'goes on' : 'ends'}`, () => {
    const companion = new Win(7); go(companion); let aborted = 0;
    const pending = new Map([['chat', { owner: 8, kind: 'chat', source: 'chat', controller: { abort: () => { aborted++; } } }]]);
    run<(win: null, owner: string, id: number) => void>(`${presence}${wiringFunction('abortWindowTasks')}\nreturn abortWindowTasks;`,
      { pet: companion, unbound: null, pending, abortsWithClosedWindow, herHere, windowPresenceFacts })(null, 'controls', 8);
    assert.deepEqual([aborted, pending.size], here ? [0, 1] : [1, 0]);
  });

  // Win+D takes both windows; so does minimizing her first and then the chat page.
  for (const how of ['minimized', 'closed'] as const) for (const camera of [false, true]) {
    test(`her window is ${place}, sharing the screen, and the chat page is ${how}${camera ? ' with its camera on' : ''}: the reply under way ${here ? 'is kept' : 'ends'}`, () => {
      const companion = new Win(7), controls = new Win(8); go(companion); if (how === 'minimized') controls.minimize(); else controls.hide();
      const did: string[] = [], state = { screenSharing: true, cameraSharing: camera, cameraOwner: 'controls' };
      run<(win: Win, owner: string) => void>(`${presence}${wiringFunction('releaseCameraOnLeave')}\nreturn releaseCameraOnLeave;`, {
        pet: companion, unbound: null, leaveClearsVision, herHere, windowPresenceFacts, proactiveVision: { pendingId: null }, lookAttachments: { busy: false },
        media: { state, update: (patch: { cameraSharing: boolean }) => { state.cameraSharing = patch.cameraSharing; did.push('camera off'); } },
        clearVisionContext: (keep: boolean) => { did.push(keep ? 'cleared after her reply' : 'cleared now'); }, mediaChanged() {} })(controls, 'controls');
      assert.deepEqual(did, [...(here ? camera ? ['cleared after her reply'] : [] : ['cleared now']), ...(camera ? ['camera off'] : [])], 'and a camera is let go either way');
    });
  }
}

/** The real call host with the app's own way to stop her voice and to tell the windows, over a microphone the test lets open. */
function callWorld(reading: { host?: boolean; window?: boolean }) {
  const state = { voiceInput: false, voiceOwner: null } as unknown as RuntimeState, causes = new ReadCancelCauses(), stopped: string[] = [], views: { on: boolean; ended: string | null }[] = [];
  let open: ((ok: boolean) => void) | null = null;
  const env = { journalExtras: { readCancel: causes }, speechRuntime: { get busy() { return reading.host === true; }, stop: () => { stopped.push('voice'); } },
    completedReplySpeech: { get busy() { return reading.host === true; } }, speechPlaybackActivity: { get busy() { return reading.window === true; } }, callStreamingSpeech: { cancelAll() {} }, clearReplySpeech() {},
    broadcast: (channel: string, value: never) => { if (channel === 'desk:voice-call') views.push(value); else stopped.push(channel); }, unboundInputCall: () => ({ changed() {} }) };
  const wired = run<{ stopHerVoice(): void; broadcast(view: never): void }>(`${['noteReadCancel', 'replySpeechBusy', 'stopForHangUp'].map(name => wiringFunction(name)).join('\n')}
    return { stopHerVoice: ${wiringOption('voiceCall', 'stopHerVoice')}, broadcast: ${wiringOption('voiceCall', 'broadcast')} };`, env);
  const host = new VoiceCallHost({ now: () => 0, timers: { set: () => 0, clear() {} }, media: () => state,
    turnOnVoice: owner => new Promise<boolean>(resolve => { open = ok => { Object.assign(state, { voiceInput: ok, voiceOwner: ok ? owner : null }); resolve(ok); }; }),
    turnOffVoice: () => { Object.assign(state, { voiceInput: false, voiceOwner: null }); }, windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {}, journal() {}, directory: () => null, synthesize: async () => {}, ...wired });
  return { host, causes, stopped, views, microphone: async (ok = true) => { await until(() => open !== null); open!(ok); } };
}

test('hung up while it is still connecting: she reads on, and a stop pressed afterwards is a stop, not a hang-up', async () => {
  const w = callWorld({ host: true, window: true }), calling = w.host.set('pet', true);
  await until(() => w.host.connecting);
  await w.host.set('pet', false);
  assert.deepEqual(w.stopped, [], 'the call never was: what she reads is from the chat');
  assert.equal(w.views.at(-1)?.ended, 'user');
  w.causes.note('stop');
  assert.equal(w.causes.take(), 'stop');
  await w.microphone(); await calling;
  assert.deepEqual(w.stopped, [], 'also when the microphone answers late'); assert.equal(w.causes.take(), null);
});

test('hanging up a call that is on stops her, and says so when there was something to stop', async () => {
  for (const [reading, noted] of [[{ host: true }, 'hang-up'], [{ window: true }, 'hang-up'], [{}, null]] as const) {
    const w = callWorld(reading), calling = w.host.set('pet', true);
    await w.microphone(); await calling; assert.equal(w.host.on, true);
    await w.host.set('pet', false);
    assert.deepEqual(w.stopped, ['voice', 'desk:voice-reading-stop']);
    assert.equal(w.causes.take(), noted, noted ? 'the reading row can name it' : 'nothing was cut: no word waits for a later cut');
  }
});

test('the user\'s own words: noted as what cut her only while she was reading', () => {
  // `sounding`: a window holds a reading although the plan is done and no mouth moves (waiting for the first sound, or between two sentences).
  for (const [busy, mouths, sounding, noted] of [[true, 0, false, 'stop'], [false, 1, false, 'stop'], [false, 0, true, 'stop'], [false, 0, false, null]] as const) {
    const causes = new ReadCancelCauses(), stopped: string[] = [];
    run<(mode?: string) => void>(`return ${wiringOption('voiceHost', 'stopReading')};`, { replySpeechBusy: () => busy, ambientSpeakingOwners: { size: mouths }, speechPlaybackActivity: { busy: sounding }, journalExtras: { readCancel: causes },
      speechRuntime: { stop: () => { stopped.push('voice'); } }, clearReplySpeech() {}, broadcast: (channel: string) => { stopped.push(channel); } })();
    assert.deepEqual(stopped, ['voice', 'desk:voice-reading-stop'], 'she is stopped all the same'); assert.equal(causes.take(), noted);
  }
});

// ---- 「打电话时更会听」 and what was heard over her

const clip = encodeWav(new Float32Array(16_000).fill(0.2));
/** A call that is on, with the real host, listener and gate; she reads `her`, silent when ''. */
async function listening() {
  const w = { her: '' }, state = { voiceInput: false, voiceOwner: null } as unknown as RuntimeState, words: { give(text: string): void }[] = [], stops: string[] = [], notes: string[] = [];
  const call = new VoiceCallHost({ now: () => 0, timers: { set: () => 0, clear() {} }, media: () => state, turnOnVoice: owner => { Object.assign(state, { voiceInput: true, voiceOwner: owner }); return true; }, turnOffVoice() {},
    windowShown: () => true, asleep: () => false, ttsConfig: () => null, characterId: () => 'c1', mood: () => ({}), keepWarm() {}, broadcast() {}, journal: row => { if (row.event === 'interrupt') stops.push(row.by); }, directory: () => null, synthesize: async () => {} });
  const listen = wireCallListen({ voiceCall: call, voiceRoute: { engine: 'local', transcribe: () => new Promise<string>(resolve => { words.push({ give: resolve }); }) },
    foregroundAsr: { runBackground: (signal: AbortSignal, _current: () => boolean, work: (signal: AbortSignal) => Promise<string>) => work(signal) }, localReady: () => true, locked: () => false, mine: async () => true,
    herVoice: () => w.her !== '', herText: () => w.her, quiet: () => { w.her = ''; }, notYours() {}, mood: () => ({}) } as unknown as CallListenNeeds);
  const gate = { herVoice: () => listen.over.holds() || w.her !== '', herText: () => w.her, continuous: () => true, attentive: () => true, stoppedBy: (owner: never, text: string) => listen.over.finished(owner, text),
    cutLine: (text: string) => { notes.push(text); }, interrupted: (_owner: string, _by: string, _over: boolean, heard?: { text: string }) => { notes.push(heard!.text); w.her = ''; } } as unknown as UtteranceGatePorts;
  await call.set('controls', true);
  return { ...w, w, call, over: listen.over, words, stops, notes, say: (text: string) => gateClip(gate, 'controls', text, clip).pass,
    /** The user starts over her and is heard so far. */
    async soFar(text?: string) { const n = words.length, heard = listen.over.signal('controls', clip); await until(() => words.length > n); if (text !== undefined) { words[n].give(text); await heard; } return { heard, give: words[n].give }; } };
}
const withListening = (body: () => Promise<void>) => async () => { setEarlyOn(['call-listen']); try { await body(); } finally { setEarlyOn([]); } };

test('she held still for the user and her character changed: the one who came is silent, and a short answer to her is a turn', withListening(async () => {
  const h = await listening(); h.w.her = '从前有一座山，山里有一座庙。';
  assert.equal(await h.over.signal('controls', true), true); h.w.her = '';
  assert.equal(h.over.holds(), true); assert.equal(h.say('好'), false, 'said over her: half a word does not stop her');
  h.call.moved();
  assert.equal(h.over.holds(), false); assert.equal(h.say('好'), true);
}));

test('what was said over the one who left does not stop the one who came, and does not pass her gate', withListening(async () => {
  const late = await listening(); late.w.her = '从前有一座山。';
  await late.over.signal('controls', true); const { heard, give } = await late.soFar();
  late.call.moved(); late.w.her = '你好呀，我来啦。'; give('等等');
  assert.equal(await heard, false); assert.deepEqual(late.stops, []); assert.equal(late.w.her, '你好呀，我来啦。', 'she goes on');
  const cut = await listening(); cut.w.her = '从前有一座山。';
  await cut.over.signal('controls', true); await cut.soFar('等等'); assert.deepEqual(cut.stops, ['command']);
  cut.call.moved(); cut.w.her = '你好呀，我来啦。';
  assert.equal(cut.say('嗯'), false, 'a small sound over her greeting is not the rest of a sentence to somebody else');
}));

test('she was stopped, speaks again and the user talks over her again: the whole sentence is still a turn she is told about; a "嗯" is not taken for it', withListening(async () => {
  const again = async (text: string) => {
    const h = await listening(); h.w.her = '从前有一座山。'; await h.over.signal('controls', true); await h.soFar('等等');
    h.w.her = '山里有一座庙。'; await h.over.signal('controls', true);
    return { passed: h.say(text), notes: h.notes, her: h.w.her };
  };
  assert.deepEqual(await again('等等我先说'), { passed: true, notes: ['等等我先说'], her: '' });
  assert.deepEqual(await again('嗯'), { passed: false, notes: [], her: '山里有一座庙。' });
}));
