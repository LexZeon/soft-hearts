// Two lines that came in side by side (docs/claude/2026-12-30-join-six.md): 「朗读现在开着了」 (she-hears/voice-back.ts) and 「现在的设置」 (switched-off/words.ts).
// They read the same switch, so one turn must never say reading aloud is both off and back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SILENT } from '../electron/brain/she-hears/in-force';
import { VoiceBack } from '../electron/brain/she-hears/voice-back';
import { offLine } from '../electron/brain/switched-off/words';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';

const off = (enabled: boolean, said: boolean) => offLine({ speaksFirst: 'yes', sees: false, hears: false, together: false, recording: true,
  readAloud: { on: enabled, before: true, said }, screenSeen: null }, 'zh-CN');
const turn = (voice: VoiceBack, enabled: boolean, fact?: string) => {
  const back = voice.turn({ characterId: 'a', on: true, fact, voice: { enabled, volume: 1 }, speaksWith: () => 'instrument' });
  const text = turnFactsText({ voice: back.line, off: off(enabled, !!fact?.includes(SILENT)) });
  back.done();
  return text;
};

test('reading aloud off, then on: never off and back in one turn', () => {
  const voice = new VoiceBack();
  const silent = turn(voice, false, SILENT);
  assert.doesNotMatch(silent, /朗读现在开着了/);
  assert.match(silent, /朗读以前开过/);
  const back = turn(voice, true);
  assert.match(back, /朗读现在开着了/);
  assert.doesNotMatch(back, /朗读关着|现在的设置/);
});

test('her voice back comes before what is switched off', () => {
  const text = turnFactsText({ off: 'OFF', voice: 'VOICE', herDay: 'DAY' });
  assert.equal(text, '\n\nVOICE\n\nDAY\n\nOFF');
});
