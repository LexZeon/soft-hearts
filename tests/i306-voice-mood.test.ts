// I-306 voice (docs/claude/2026-12-22-mood-voice.md): what she says and how she sounds follow her mood. Every case starts at a real mood
// host's MoodView and goes through the app's own wiring (its text, or the real classes it calls), because that is where the faults were:
// the pure rules were right and nothing carried their answer to the voice. Made-up lines only; no real calls, no audio device.
// Reads as text (test-affected selects this test when they change): 'electron/wiring/voice-wiring.ts', 'electron/wiring/brain-stage-chat-wiring.ts'.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { MoodHost } from '../electron/mood/mood';
import { carryCare, composeSpeechConfig, ReplySpeechStyles } from '../electron/mood';
import { callStreamingSpeechFor } from '../electron/wiring/voice-call-speech-wiring';
import { characterSpeechPersona } from '../electron/voice';
import { readingVoice } from '../electron/voice/stage-voices';
import { ChimeTurns } from '../electron/brain/stage-chat/turns';
import { createPauseTalk } from '../electron/brain/pause-talk/wiring';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { speechToneFor, systemVoiceScale } from '../shared/voice/speech-mood-tone';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { chatWorld, settle } from './helpers/chat-world';
import { callTurn, herMood, readAloud, stageNumbers, until } from './helpers/mood-voice-runs';
import { wiringNodes } from './helpers/wiring-source';

const MIN = 60_000;
// ---------------------------------------------------------------- a reply read whole (her own lines, a greeting, a reply read late)

test('a reply read whole sounds as her mood says: brighter when happy, slower and lower when let down, the user\'s own voice at her usual', async t => {
  const calm = await herMood(t);
  assert.deepEqual(await readAloud(calm.mood).read('sense-calm'), { rate: 1, pitch: undefined }, 'at her baseline: exactly the user\'s voice');
  const happy = await herMood(t); happy.turn('positive', { D: 6, E: 6 }); happy.turn('positive', { D: 6, E: 6 });
  const bright = await readAloud(happy.mood).read('sense-happy');
  assert.ok(bright.rate > 1 && bright.pitch! > 1, JSON.stringify(bright));
  const low = await herMood(t); low.turn('disappointment', { D: -6 }); low.turn('disappointment', { D: -6 });
  const quiet = await readAloud(low.mood).read('sense-low');
  assert.ok(quiet.rate < 1 && quiet.pitch! < 1, JSON.stringify(quiet));
  const snapshot = low.mood.get().snapshot;
  const scale = systemVoiceScale(speechToneFor(snapshot), 100);
  assert.deepEqual(quiet, { rate: scale.rate, pitch: scale.pitch }, 'the very tone the host froze from her view');
  const worried = await herMood(t); worried.turn('concern'); worried.turn();
  const gentle = await readAloud(worried.mood).read('sense-worried');
  assert.ok(gentle.rate < 1, `her own line a turn after she worried: ${JSON.stringify(gentle)}`);
});

test('her instrument voice gets the same tone when it reads a reply whole; a preview keeps none', async t => {
  const happy = await herMood(t); happy.turn('positive', { D: 6, E: 6 }); happy.turn('positive', { D: 6, E: 6 });
  const rig = readAloud(happy.mood, 'instrument');
  const tone = () => (rig.output as unknown as { active: { instrument: { tone: unknown } } | null }).active?.instrument.tone;
  void rig.read('sense-song').catch(() => {});
  assert.deepEqual(tone(), speechToneFor(happy.mood.get().snapshot));
  rig.output.stop();
  void rig.output.preview('今天过得怎么样。', { replyId: 'sense-song' }).catch(() => {});
  assert.equal(tone(), null);
  rig.output.dispose();
});

// ---------------------------------------------------------------- the worry of the last reading, ten minutes

test('worried for the user, she still sounds it on the next turn: nine minutes yes, eleven no, and a later calm reading ends it', async t => {
  const comfort = speechToneFor({ primary: 'calm', context: 'concern' });
  for (const [minutes, kept] of [[9, true], [11, false]] as const) {
    const her = await herMood(t), freeze = callTurn(her.mood, new ReplySpeechStyles());
    her.turn('concern');
    her.clock.now += minutes * MIN;
    her.turn(); // the next message: her context is "neutral" again before the voice is frozen
    assert.equal(her.mood.get().snapshot.context, 'neutral');
    assert.deepEqual(freeze(`r${minutes}`), kept ? comfort : { rate: 0, pitch: 0 }, `${minutes} minutes`);
  }
  const her = await herMood(t), freeze = callTurn(her.mood, new ReplySpeechStyles());
  her.turn('support'); her.turn('neutral'); her.turn();
  assert.deepEqual(freeze('after-neutral'), { rate: 0, pitch: 0 });
  her.turn('concern');
  her.mood.event({ type: 'appraisal', id: 'appraisal-again', responseTo: 'm4', context: 'neutral', delta: {} });
  her.turn();
  assert.deepEqual(freeze('after-repeat'), comfort, 'a refused second reading of one message ends nothing');
});

test('a typed turn asks for it twice: when the voice is frozen and when the finished reply restyles it', async () => {
  const w = chatWorld({});
  const asked: string[] = [];
  (w.env.companion as { mood: Record<string, unknown> }).mood.care = { carry: (id: string, mood: { primary?: string }) => { asked.push(`${id}:${mood.primary ?? 'frozen'}`); return mood; } };
  w.send('r1');
  await settle(() => w.settled('r1'), 'settles');
  assert.deepEqual(asked, ['c1:frozen', 'c1:happy']);
});

// ---------------------------------------------------------------- pause-talk and who answers on stage

test('pause-talk reads her numbers against her own baseline, and says none when there is no baseline to read them against', async t => {
  const prompts: string[] = [];
  const ask = async (prompt: string) => { prompts.push(prompt); return '{"pauses":[],"wait":null}'; };
  const her = await herMood(t);
  her.mood.ensure('mumi', { ...structuredClone(DEFAULT_MOOD_PARAMETERS), baseline: { D: 50, O: 70, E: 50, N: 50, C: 50 } });
  const pause = (view: () => never) => createPauseTalk({ enabled: () => true, available: () => true, mood: view, persona: () => '原创', send: () => {}, developerMode: () => false, ask });
  her.mood.activate('mumi');
  pause(() => her.mood.get() as never).userTurn('r1', '在吗', null, 'mumi');
  await until(() => prompts.length === 1);
  assert.match(prompts[0]!, /她现在（值\/基线）：D50\/50 O70\/70 /u, 'a card whose usual is 70 is not read as high');
  const bare = { ...her.mood.get(), parameters: { ...her.mood.get().parameters, baseline: undefined } };
  pause(() => bare as never).userTurn('r2', '在吗', null, 'mumi');
  await until(() => prompts.length === 2);
  assert.doesNotMatch(prompts[1]!, /基线|O ?70/u);
});

test('who answers on stage: her numbers are in the decision once they differ from her usual, and at her usual the prompt is what it was', async t => {
  const her = await herMood(t), prompts: string[] = [];
  const numbers = stageNumbers(her.mood);
  const ports = { chatModel: () => 'opus', character: () => ({ persona: '原创' }), available: () => true, decide: async (prompt: string) => { prompts.push(prompt); return '{"speak":false}'; } };
  const facts = { self: 'gene', selfName: 'Gene', present: [], recent: [], streak: 0, sinceUserMs: null, userBusy: null, userAway: null };
  const ask = (turns: ChimeTurns) => turns.ask('gene', facts, new AbortController().signal);
  await ask(new ChimeTurns({ ...ports, numbers } as never));
  await ask(new ChimeTurns(ports as never));
  assert.equal(prompts[0], prompts[1], 'at her usual: byte for byte');
  her.turn('neutral', { O: 6 }); her.turn('neutral', { O: 6 });
  await ask(new ChimeTurns({ ...ports, numbers } as never));
  assert.match(prompts[2]!, /她现在（值\/基线）：D50\/50 O6\d\/50 [^\n]*O 亲近/u);
});
