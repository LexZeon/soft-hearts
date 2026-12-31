// The grey line of a reply that only performs is written when the reply ends, with no word from the stage: a hand, a kiss or a hug may not
// have happened (her hand held by a greeting, a model without arms, a window that does not show it). It says she wanted to (Codex T-1813).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEECH_BEAT_MEANINGS, describeBeats, filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';

test('hands, kiss and hug are told as what she wanted to do, never as done', () => {
  for (const word of ['hand-cheek', 'v', 'kiss', 'hug', 'hug-held'] as const) assert.match(SPEECH_BEAT_MEANINGS[word].told, /^想/, word);
  assert.equal(describeBeats(filterSpeechBeats('⟦v⟧').beats), '（想比个 V）');
  assert.equal(describeBeats(filterSpeechBeats('⟦shy⟧⟦hand-cheek⟧').beats), '（害羞地笑了，想把手放到脸边）', 'her face is hers: told as it is');
});
