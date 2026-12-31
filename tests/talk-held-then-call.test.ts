// T said something over her reading, and 「打电话」 is pressed before the verdict is there (docs/claude/2026-12-27-voice-walk.md, 1). The call uses the same
// capture; the window lets go (setCall), but the host is in a call by then and that word is for the call's own hold: it lets go of the hold before it too.
// Else every word or two of the user's in that call was held. The routing and the gate below are the app's own text (senses-voice-input-wiring.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { MediaInput, encodeWav } from '../src/senses/MediaInput';
import { TalkYield } from '../src/voice';
import { TalkOver } from '../electron/voice/talk-over';
import { gateClip } from '../electron/voice/utterance-gate';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { wiringNodes } from './helpers/wiring-source';
const js = (text: string, scope: Record<string, unknown>) => new Function(...Object.keys(scope), ts.transpileModule(`const value = (${text});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + '; return value;')(...Object.values(scope));
const routeText = wiringNodes(ts.isConditionalExpression as never).map(one => (one.node as ts.Node).getText()).find(text => text.startsWith("typeof signal.over === 'boolean'"))!;
const gateText = (() => { const call = wiringNodes((node): node is ts.NewExpression => ts.isNewExpression(node) && node.expression.getText() === 'VoiceChatHost')[0]!.node; return ((call.arguments![0] as ts.ObjectLiteralExpression).properties.find(p => p.name?.getText() === 'gate') as ts.PropertyAssignment).initializer.getText(); })();
for (const [when, verdictFirst] of [['before the verdict', false], ['after it (control)', true]] as const) test(`a call begun ${when}: a word of yours in her silence is a turn, and her own voice is known for hers`, async () => {
  const g = globalThis as any, old = Object.getOwnPropertyDescriptor(g, 'window'); let reading = true, text = '我去了海边，捡到一枚贝壳。'; const toCall: unknown[] = [];
  const voiceCall = { on: false, controller: { owner: 'controls' }, addOn: { unanswered: () => null }, held() {}, heardOverHer() {}, herText: (t: string) => t }, open = { owner: 'controls', sender: 1 };
  const talkOver = new TalkOver({ capture: () => 'c1', reading: () => reading, text: () => reading ? text : '' });
  Object.defineProperty(g, 'window', { configurable: true, value: { desktop: { openVoiceCapture: async () => ({ captureSessionId: 'c1', epoch: 'e1' }), submitVoicePcm: async (v: any) => ({ state: 'queued', groupId: 'g', segmentId: 's', captureSeq: v.captureSeq }), noteJournalFact: async () => true,
    signalVoiceCapture: async (sessionId: string, signal: any) => { if (signal && typeof signal === 'object' && 'over' in signal) return js(routeText, { signal, voiceCall, open, talkOver, sessionId, callListen: { over: { signal: (_: unknown, v: unknown) => { toCall.push(v); return true; } } } }); return true; } } } });
  const timers: { at: number; run(): void }[] = [], port = { set: (run: () => void, ms: number) => { const t = { at: ms, run }; timers.push(t); return t; }, clear: (t: any) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); } };
  const y = new TalkYield({ on: () => true, pause: () => null, tell: h => { void media.tellOver(h); }, others() {}, timers: port });
  const media: any = new MediaInput({ windowKind: 'controls', pushToTalk: true, talkYield: y, onTranscript() {}, onError() {} } as any), wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  try {
    await media.applyRuntime({ voiceInput: true, voiceOwner: 'controls', cameraSharing: false, cameraOwner: null, screenSharing: false }); media.microphoneReady(true);
    media.holdToTalk(performance.now()); assert.equal(talkOver.over(), true);
    for (let i = 0; i < 40; i++) { media.pushVoicePcm(new Float32Array(160).fill(.2), 16000, performance.now()); await wait(10); }
    media.releaseToTalk(true); await wait(20); assert.equal(y.holding, true);
    if (verdictFirst) { y.verdict(true); for (const t of timers.splice(0)) t.run(); await wait(5); }
    voiceCall.on = true; media.setCall(VOICE_CALL_KNOBS); await wait(5);
    assert.equal(y.holding, false, 'the window has let go'); reading = false; // her old reading is over; the call goes on, she has answered and is silent
    const gate = js(gateText, { voiceCall, talkOver, callListen: { over: { holds: () => false } }, herVoiceSounds: () => reading, herWords: () => talkOver.over() ? talkOver.text() : '她在通话里说的话', callStreamingSpeech: { readingText: () => '' }, stageReading: { text: () => null }, onStage: { unanswered: () => null }, needs: { safety: { overheard() {} } }, voiceSpeakerFor: () => null, faceCheck: null, voiceInCall: () => true }) as any;
    const wav = encodeWav(new Float32Array(16000).fill(.2)), short = gateClip(gate, 'controls', '好的', wav);
    assert.equal(talkOver.over(), false); assert.deepEqual(toCall, verdictFirst ? [] : [false], 'the call hears it as before');
    assert.equal(short.pass, true, '「好的」 said while she is silent never reaches her, for the rest of the call');
  } finally { media.dispose(); if (old) Object.defineProperty(g, 'window', old); else delete g.window; }
});
