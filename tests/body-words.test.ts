// I-128 她回复里的 ⟦spin⟧ 和 ⟦point 80% 30%⟧: read, never shown or read aloud, offered and kept only in full-screen with the switch on, and kept
// in her history as she wrote them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeechBeatTurn } from '../electron/brain/speech-beats/turn';
import { speechBeatSituationOf } from '../shared/behaviors/speech-beats/availability';
import { SpeechBeatFilter, filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import type { SpeechBeatsEvent } from '../shared/behaviors/speech-beats/interface';

test('the marks are read, whole or in pieces, and none of them is left in the words', () => {
  const read = filterSpeechBeats('看这里⟦point 80% 30%⟧，我转给你看⟦spin⟧！');
  assert.equal(read.text, '看这里，我转给你看！');
  assert.deepEqual(read.beats.map(b => [b.word, b.goTo ?? null, b.at]), [['point', { percent: 80, down: 30 }, 3], ['spin', null, 9]]);
  const filter = new SpeechBeatFilter(), out: string[] = [], beats: string[] = [];
  for (const piece of ['看⟦po', 'int 8', '0% 3', '0%', '⟧好⟦sp', 'in⟧']) { const c = filter.push(piece); out.push(c.text); beats.push(...c.beats.map(b => b.word)); }
  out.push(filter.end().text);
  assert.equal(out.join(''), '看好'); assert.deepEqual(beats, ['point', 'spin']);
});

test('a point with no place, a place off the screen or a half one points nowhere, and is not shown either', () => {
  for (const mark of ['⟦point⟧', '⟦point 80%⟧', '⟦point 130% 20%⟧', '⟦point 80 30⟧', '⟦point -5% 20%⟧']) {
    const read = filterSpeechBeats(`看${mark}这`);
    assert.equal(read.text, '看这', mark); assert.deepEqual(read.beats.filter(b => b.word === 'point'), [], mark);
  }
});

function turn(surface: 'full' | 'window', bodyActs: boolean) {
  const events: SpeechBeatsEvent[] = [], pushed: string[] = [];
  const t = new SpeechBeatTurn(true, e => events.push(e), speechBeatSituationOf({ surface, shown: true, view: null, armsHeld: false, inCall: false, card: null, bodyActs }));
  const push = t.input<'delta'>((_type, text) => { pushed.push(text); t.shown(text); });
  push('delta', '好呀⟦spin⟧，你看⟦point 80% 30%⟧那边。'); void t.end((_type: 'delta', text) => { pushed.push(text); t.shown(text); });
  const text = pushed.join('');
  return { sentence: t.sentence(), text, history: t.complete(text).history, words: events.flatMap(e => e.beats ?? []).map(b => b.word) };
}
test('full-screen with the switch on: offered and played; the switch off or the small window: not offered, not played, never shown', () => {
  const on = turn('full', true);
  assert.match(on.sentence, /spin转一圈/u); assert.match(on.sentence, /⟦point 80% 30%⟧/u);
  assert.equal(on.history, '好呀⟦spin⟧，你看⟦point 80% 30%⟧那边。', 'her history keeps the marks where she wrote them, the place too');
  assert.deepEqual(on.words, ['spin', 'point']); assert.equal(on.text, '好呀，你看那边。');
  for (const off of [turn('full', false), turn('window', true), turn('window', false)]) {
    assert.ok(!/spin|point/u.test(off.sentence)); assert.deepEqual(off.words, []); assert.ok(!/spin|point/u.test(off.history ?? ''), 'what was not played is not kept as done'); assert.equal(off.text, '好呀，你看那边。');
  }
});
