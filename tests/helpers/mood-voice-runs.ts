/** The voice package's runs of the app's own wiring (I-306): used by tests/i306-voice-mood.test.ts and tests/mood-links.test.ts.
 * Reads as text: 'electron/wiring/voice-wiring.ts', 'electron/wiring/brain-stage-chat-wiring.ts'. */
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { chimeNumbers } from '../../electron/brain';
import { MoodHost } from '../../electron/mood/mood';
import { carryCare, completeReading, composeSpeechConfig, ReplySpeechStyles } from '../../electron/mood';
import { callStreamingSpeechFor } from '../../electron/wiring/voice-call-speech-wiring';
import { characterSpeechPersona } from '../../electron/voice';
import { readingVoice } from '../../electron/voice/stage-voices';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../../shared/voice/tts';
import type { FatiguePhase } from '../../shared/mood';
import { type MoodContext, type MoodValues } from '../../shared/foundation/mood';
import { VoiceOutput } from '../../src/voice/VoiceOutput';
import { WIRING_PRELUDE, wiringFunction, wiringNodes, wiringOption } from './wiring-source';
import { until as waitUntil } from './until';

/** Pause-talk asks on a timer of its own. */
export const until = (done: () => unknown) => waitUntil(done);

const MIN = 60_000, NOW = Date.UTC(2026, 10, 5, 12);
export const run = <T>(body: string, env: Record<string, unknown>): T => new Function(...Object.keys(env),
  ts.transpileModule(`${WIRING_PRELUDE}\n${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(env)) as T;


export async function herMood(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i306-voice-')), clock = { now: NOW };
  const mood = new MoodHost(directory, () => {}, () => clock.now);
  await mood.load(); mood.activate('gene');
  t.after(async () => { await mood.flush(); await rm(directory, { recursive: true, force: true }); });
  let turns = 0;
  /** One message of the user's, then what the reading of it said. */
  const turn = (context?: MoodContext, delta: Partial<MoodValues> = {}) => {
    const id = `m${++turns}`;
    mood.event({ type: 'chat', id });
    if (context) mood.event({ type: 'appraisal', id: `appraisal-${id}`, responseTo: id, context, delta });
  };
  return { mood, clock, turn };
}


export const settings = () => ({ ...structuredClone(DEFAULT_SETTINGS), provider: { ...DEFAULT_SETTINGS.provider, kind: 'claude' as const },
  voice: { ...DEFAULT_SETTINGS.voice, enabled: true, rate: 1, volume: 1, moodInfluence: 100 }, tts: { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' as const } });
export const CARD = { id: 'gene', name: 'Gene', personality: '原创测试角色', description: '', systemPrompt: '' };


/** The wiring's freeze for her own lines and its send of the tone, into the real window-side voice with a recording system engine. */
export function readAloud(mood: MoodHost, provider: 'system' | 'instrument' = 'system', phase?: FatiguePhase, influence = 100) {
  const spoken: { rate: number; pitch?: number }[] = [];
  let receive: (event: never) => void = () => {};
  const styles = new ReplySpeechStyles();
  const current = settings();
  current.voice.moodInfluence = influence;
  const output = new VoiceOutput({
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent: (callback: (event: never) => void) => { receive = callback; return () => {}; } } as never,
    getTtsConfig: () => ({ ...current.tts, provider }) as never, getVoiceConfig: () => current.voice, onSpeaking: () => {}, onError: () => {},
    audio: { prewarm() {}, warm() {}, wake() {}, wakeHoldMs: () => 0, dispose() {} } as never,
    createSystem: () => ({ voices: () => [], stop() {}, speak: (_text: string, voice: { rate: number; pitch?: number }) => { spoken.push({ rate: voice.rate, pitch: voice.pitch }); return Promise.resolve(); } }) as never,
  });
  const windows = () => [{ webContents: { id: 7, send: (channel: string, value: never) => { if (channel === 'desk:speech') receive(value); } } }];
  const toneSends = wiringNodes((node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && node.left.getText() === 'replySpeechStyles.onTone');
  const env = { characterCards: { getActive: () => CARD, getCard: () => CARD }, companion: { mood }, store: { current }, replySpeechStyles: styles, windows,
    ownerScope: () => 'scope', composeSpeechConfig, characterSpeechPersona, completedFatigueFeeling: () => phase && { phase }, readingVoice, completeReading };
  const begin = run<(sender: number, id: string) => void>(`${toneSends.map(row => row.node.getText(row.ast)).join(';\n')};\n${wiringFunction('beginInitiativeSpeech')}\nreturn beginInitiativeSpeech;`, env);
  return { styles, output, spoken,
    async read(id: string) { begin(7, id); await output.speak('今天过得怎么样。', current.voice, { replyId: id }); return spoken.at(-1)!; } };
}


/** A spoken turn's freeze (electron/wiring/voice-call-speech-wiring.ts), and the tone her voice then has. */
export function callTurn(mood: MoodHost, styles: ReplySpeechStyles) {
  const current = settings();
  const speech = callStreamingSpeechFor({ styles, voiceCall: { on: true, controller: { owner: 'her-window' }, noteSpeech() {} }, plan: { beginCommit: () => ({}), cancelPending() {} },
    needs: { store: { current }, characterCards: { getActive: () => CARD }, companion: { mood, userState: { current: () => null } }, replyRhythm: { freeze() {} }, completedFatigueFeeling: () => undefined },
    holding: () => false, playback: () => false, cancelled: () => {} } as never);
  return (id: string) => {
    assert.equal(speech.begin({ owner: 'her-window', sender: 7, replyId: id, scope: 'scope', userText: '嗯' }), true);
    return (styles.withTone(7, id, 'scope', {}) as { tone?: { rate: number; pitch: number } }).tone ?? { rate: 0, pitch: 0 };
  };
}


/** What the stage wiring hands the "who answers" decision for her: the wiring's own `numbers` option over this mood host. */
export function stageNumbers(mood: MoodHost): (id: string) => string {
  const option = ts.transpileModule(`return (${wiringOption('turns', 'numbers')});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function('needs', 'chimeNumbers', option)(() => ({ companion: { mood } }), chimeNumbers) as (id: string) => string;
}
