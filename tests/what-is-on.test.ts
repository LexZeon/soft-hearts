// What is being taken in, said truly everywhere (docs/claude/2026-12-30-says-true.md). The computer's sound was being captured while the control window's
// dot, its 「…」 menu, its privacy card and the home page all said nothing was on. Now one list answers all of them (shared/senses/what-is-on.ts);
// these tests hold that list against the other lists of senses the software has, so a new sense that is not in it fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TAKEN_IN, listenButtonLook, listeningNow, soundLost, whatIsOn, type TakenIn, type WhatIsOnFacts } from '../shared/senses';
import { audioReadingSources, audioReadingPurposes, createAudioReadingView, type AudioReadingSource } from '../shared/voice/audio-reading-toggles';
import type { AudioCaptureState } from '../shared/senses/audio-capture';
import type { RuntimeState } from '../shared/foundation/runtime-state';
import { NO_SENSES, sensesFrom, type UnboundSenses, type SenseKey } from '../shared/unbound/senses';
import { SENSE_ROWS, type SenseRow } from '../shared/unbound/sense-switches';
import { PERCEPTION_LABELS } from '../electron/safety/agent-channel/tools/senses';
import type { PerceptionKind } from '../electron/safety/agent-channel/tools/app-bridge';
import { senseCardLine, whatIsOnWords } from '../src/senses/what-is-on-words';
import { listenSwitchStatus } from '../src/senses/ListenTogetherSwitch';
import { SENSE_WHY_LINES } from '../shared/unbound/sense-switches';
import { setUiLanguage } from '../shared/foundation/ui-language';
import '../shared/foundation/ui-copy.en';

setUiLanguage('zh-CN');
const OFF: RuntimeState = { voiceInput: false, screenSharing: false, cameraSharing: false, voiceOwner: null, cameraOwner: null };
type Slot = { chat?: boolean; dance?: boolean; words?: boolean };
const capture = (slots: Partial<Record<AudioReadingSource, Slot>> = {}): AudioCaptureState => ({ revision: 1, slots: Object.fromEntries(audioReadingSources.map(source => {
  const slot = slots[source];
  return [source, slot ? { id: 'c', source, owner: 'pet', revision: 1, chat: slot.chat === true, dance: slot.dance === true, ambient: slot.words ? { scopeId: 's', source, epoch: 1 } : null } : null]; // no-pet-ok: the owner's existing name
})) as unknown as AudioCaptureState['slots'] });
const view = (source: AudioReadingSource, purpose: 'music' | 'movie') => { const value = createAudioReadingView('s'); value.sources[source][purpose].intent = true; return value; };

/** Each thing the host can be taking in, as the host says it. */
const ALONE: Readonly<Record<TakenIn, WhatIsOnFacts[]>> = {
  microphone: [{ runtime: { ...OFF, voiceInput: true } }, { runtime: OFF, capture: capture({ microphone: { chat: true } }) }, { runtime: OFF, capture: capture({ microphone: { dance: true } }) }, { runtime: OFF, view: view('microphone', 'music') }],
  screen: [{ runtime: { ...OFF, screenSharing: true } }],
  cameraImages: [{ runtime: { ...OFF, cameraSharing: true, cameraImages: true } }],
  cameraPose: [{ runtime: { ...OFF, cameraSharing: true, cameraLocal: true } }, { runtime: { ...OFF, cameraSharing: true } }],
  systemAudio: [{ runtime: OFF, capture: capture({ 'system-audio': { dance: true, words: true } }) }, { runtime: OFF, capture: capture({ 'system-audio': { dance: true } }) },
    ...audioReadingPurposes.map(purpose => ({ runtime: OFF, view: view('system-audio', purpose) })), { runtime: OFF, capture: { ...capture(), waitingDance: ['system-audio'] as AudioReadingSource[] } }],
};

test('each sense alone: every line of the control window says it is on, and none says all of them are off', () => {
  const none = whatIsOnWords({ runtime: OFF, capture: capture(), view: createAudioReadingView('s') });
  assert.deepEqual([none.on, none.line, none.card, senseCardLine(none.on)], [[], '输入与共享已关闭', '屏幕与摄像头：共享关闭', '麦克风、屏幕、摄像头、电脑的声音都关着']);
  for (const kind of TAKEN_IN) for (const facts of ALONE[kind]) {
    const words = whatIsOnWords(facts);
    assert.deepEqual(words.on, [kind], JSON.stringify(facts));
    assert.match(words.line, /已开启$/u); assert.match(senseCardLine(words.on), /^开着：/u);
    assert.notEqual(words.card, none.card, kind + ': the privacy card says it too');
    assert.doesNotMatch(words.line + senseCardLine(words.on), /都关着|已关闭/u);
  }
  assert.equal(whatIsOnWords(ALONE.systemAudio[0]!).line, '电脑的声音已开启');
  assert.equal(whatIsOnWords(ALONE.systemAudio[0]!).card, '屏幕与摄像头：共享关闭 · 另外开着：电脑的声音');
});

test('everything on at once: each is named, in the header, on the privacy card and on the home card', () => {
  const words = whatIsOnWords({ runtime: { ...OFF, voiceInput: true, screenSharing: true, cameraSharing: true, cameraImages: true, cameraLocal: true }, capture: capture({ 'system-audio': { dance: true }, microphone: { chat: true } }) });
  assert.deepEqual(words.on, [...TAKEN_IN]);
  assert.equal(words.line, '语音输入 · 屏幕共享 · 摄像头发图片 + 姿势识别 · 电脑的声音已开启');
  assert.match(words.card, /^屏幕共享已开启.*另外开着：语音输入、摄像头发图片 \+ 姿势识别、电脑的声音$/u);
  assert.equal(senseCardLine(words.on), '开着：麦克风、屏幕、摄像头、电脑的声音');
});

test('the home card with nothing on names every sense it can list', () => {
  const none = senseCardLine([]);
  for (const kind of TAKEN_IN) assert.ok(none.includes(senseCardLine([kind]).replace('开着：', '')), kind);
});

test('every other list of senses the software has is covered: full screen, the panel out there, the internal channel, the audio sources', () => {
  // A new entry on any of these lists has no place here, so this fails (and tsc before it): it must also be told in the control window.
  const LIGHT: Record<SenseKey, readonly TakenIn[]> = { camera: ['cameraImages', 'cameraPose'], microphone: ['microphone'], screen: ['screen'], audio: ['systemAudio'] };
  const ROW: Record<SenseRow, readonly TakenIn[]> = { camera: ['cameraImages', 'cameraPose'], microphone: ['microphone'], screen: ['screen'], audio: ['systemAudio'] };
  // The face check takes no picture of its own: it reads the camera's pose frames, so it is only ever on with the camera.
  const CHANNEL: Record<PerceptionKind, readonly TakenIn[]> = { camera: ['cameraImages', 'cameraPose'], camera_images: ['cameraImages'], camera_pose: ['cameraPose'], face_check: ['cameraPose'], microphone: ['microphone'], screen: ['screen'], system_audio: ['systemAudio'] };
  for (const [name, list, places] of [['the light near her', Object.keys(NO_SENSES), LIGHT], ['her senses panel', SENSE_ROWS, ROW], ['set_perception', Object.keys(PERCEPTION_LABELS), CHANNEL]] as const) {
    for (const key of list) assert.ok((places as Record<string, readonly TakenIn[]>)[key]?.length, `${name}: 「${key}」 is not told in the control window`);
    assert.deepEqual([...new Set(Object.values(places).flat())].sort(), [...TAKEN_IN].sort(), name + ' knows them all too');
  }
  for (const source of audioReadingSources) assert.equal(whatIsOn({ runtime: OFF, capture: capture({ [source]: { dance: true } }) }).length, 1, source);
  for (const kind of TAKEN_IN) { // and full screen lights for the same facts
    if (kind === 'systemAudio') { assert.equal(sensesFrom(OFF, true).audio, true); continue; }
    assert.ok(Object.values(sensesFrom(ALONE[kind][0]!.runtime as RuntimeState, false)).some(Boolean), kind);
  }
});

test('the recognizer card: listening only while the microphone or the computer\'s sound is on, and not behind a locked screen', () => {
  assert.equal(listeningNow({ runtime: OFF, capture: capture() }), false);
  for (const facts of [...ALONE.microphone, ...ALONE.systemAudio]) assert.equal(listeningNow(facts), true);
  for (const facts of [...ALONE.screen, ...ALONE.cameraImages, ...ALONE.cameraPose]) assert.equal(listeningNow(facts), false);
  assert.equal(listeningNow({ runtime: { ...OFF, voiceInput: true, locked: true } }), false);
});

test('the note button says what the switch in its panel says, in every state of 「和她一起听」 and 「和她一起看」', () => {
  for (const music of [false, true]) for (const movie of [false, true]) for (const dance of [false, true]) for (const phase of ['off', 'waiting', 'ready', 'paused', 'error'] as const) {
    const value = createAudioReadingView('s'), system = value.sources['system-audio'];
    system.music.intent = music; system.movie.intent = movie; system.capture.phase = phase as typeof system.capture.phase;
    const look = listenButtonLook(value, dance), status = listenSwitchStatus({ view: value, systemDance: dance, danceActive: dance }), at = JSON.stringify({ music, movie, dance, phase });
    assert.equal(look.on, !status.startsWith('关着'), at);
    assert.equal(/关着，/u.test(look.tooltip), !look.on, at);
    assert.equal(/没能听到/u.test(look.tooltip), /没能听到/u.test(status), at);
    if (movie && !music) assert.ok(look.tooltip.includes('和她一起看') && status.includes('和她一起看'), at + ': it says whose the sound is');
  }
});

test('the computer\'s sound could not be opened, or ended by itself: it stays on, and every line says it is not heard, in full screen\'s words', () => {
  const lost = (purpose: 'music' | 'movie', runtime = OFF, slots: Parameters<typeof capture>[0] = {}): WhatIsOnFacts => { const value = view('system-audio', purpose); value.sources['system-audio'].capture.phase = 'error'; return { runtime, capture: capture(slots), view: value }; };
  const said = SENSE_WHY_LINES.audio['no-sound']!;
  for (const purpose of audioReadingPurposes) {
    const facts = lost(purpose), words = whatIsOnWords(facts);
    assert.equal(soundLost(facts), true); assert.deepEqual(words.on, ['systemAudio'], 'the switch is on: the dot stays, and 「这些全关」 has something to turn off');
    assert.equal(words.line, said); assert.equal(senseCardLine(words.on, true), said); assert.equal(words.card, '屏幕与摄像头：共享关闭 · ' + said);
    assert.equal(listeningNow(facts), false, 'the recognizer card does not say it is listening');
  }
  const both = lost('movie', { ...OFF, voiceInput: true, screenSharing: true }), words = whatIsOnWords(both);
  assert.equal(words.line, '语音输入 · 屏幕共享已开启 · ' + said); assert.equal(senseCardLine(words.on, true), '开着：麦克风、屏幕 · ' + said);
  assert.match(words.card, /另外开着：语音输入 · 开着，但现在听不到/u); assert.equal(listeningNow(both), true, 'the microphone still is');
  const value = createAudioReadingView('s'); value.sources['system-audio'].capture.phase = 'error';
  assert.equal(soundLost({ runtime: OFF, capture: capture(), view: value }), false, 'off is off, whatever is left of the last try');
  for (const phase of ['waiting', 'ready', 'paused'] as const) { const fine = view('system-audio', 'music'); fine.sources['system-audio'].capture.phase = phase; assert.equal(soundLost({ runtime: OFF, view: fine }), false, phase); }
});
