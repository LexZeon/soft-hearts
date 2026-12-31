// c636-4: a hidden mark her reply ended in the middle of. In her own ⟪ ⟫ it was already dropped; in a look-alike bracket it was shown and read aloud.
import assert from 'node:assert/strict';
import test from 'node:test';
import { filterSpeechBeats, SpeechBeatFilter } from '../shared/behaviors/speech-beats/choose';

test('a mark cut in half leaves nothing in her words, whatever bracket it began in', () => {
  for (const cut of ['【signal', '[half-pal', '[[quiet', '《alarm', '（remind', '【 signal ', '⟦milest', '[keep-', '⟪signal', '【signal|when=ta'])
    assert.deepEqual([filterSpeechBeats('好。' + cut).text, filterSpeechBeats('好。' + cut).alarms], ['好。', []], cut);
});

test('what is no mark stays as she wrote it, also at the very end', () => {
  for (const text of ['好。【', '好。[1', '好（笑', '看《三体', '好。[no', '好（qui', '[sig', '好。【signal】', '见（A']) assert.equal(filterSpeechBeats(text).text, text);
});

test('in pieces, as it streams: nothing of it goes out before the end either', () => {
  const filter = new SpeechBeatFilter(); let out = '';
  for (const piece of ['好。', '【si', 'gn', 'al']) out += filter.push(piece).text;
  assert.equal(out, '好。'); assert.equal(filter.end().text, '');
});
