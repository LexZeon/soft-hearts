import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, soundCount } from '../src/voice/instrument/tokenize';
import { compose } from '../src/voice/instrument/compose';
import { NEUTRAL_MOOD_SHAPE } from '../src/voice/instrument/mood';

const segmenter = new Intl.Segmenter(undefined, {granularity:'grapheme'});
const voice = {instrument:'square' as const, base:523, speed:10};
const fixtures = [
  ['RTL', 'مرحبًا بالعالم', 2, 8],
  ['no spaces', 'ภาษาไทยไม่มีช่องว่าง', 2, 12],
  ['conjuncts', 'नमस्ते दुनिया', 2, 6],
  ['decomposed', 'cafe\u0301', 1, 2],
  ['ZWJ family and modifiers', '👩🏽‍🚀👨‍👩‍👧‍👦🏳️‍🌈', 0, 1],
  ['supplementary Han', '𠀀𠀁𠮷', 3, 3],
  ['fullwidth', 'ＡＢＣ１２３，日？', 2, 5],
  ['URL and digits', 'https://a12.example/９９?x=3.14', 4, 16],
  ['isolated marks after a boundary', '\u0301\u0308　\uFE0F', 0, 0],
] as const;

test('text in different scripts stays in a plausible range without inventing notes for orphan marks', () => {
  for (const [label,line,min,max] of fixtures) {
    const count = soundCount(line);
    assert.ok(count >= min && count <= max, label + ' produced ' + count);
  }
  assert.equal(soundCount('café'),soundCount('cafe\u0301'));
});

test('seeded mixed-script generation keeps counts bounded, timing finite and repeated results identical', () => {
  const pieces = [...fixtures.map(([,line]) => line), '，', '…', '!', ' ', '\u2067', '\u2069', '\u200D', '\u0301', '\uD800', '\uDC00'];
  let state = 0x679;
  function pick(n: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  }
  for (let round=0; round<512; round++) {
    const line = Array.from({length:1 + pick(10)}, () => pieces[pick(pieces.length)]).join('');
    const tokens = tokenize(line);
    const n = tokens.filter(t => t.kind==='syl').length;
    const bound = [...segmenter.segment(line)].length;
    assert.ok(n <= bound, 'seed 0x679 round ' + round);
    assert.deepEqual(tokenize(line),tokens);
    const first = compose(line,voice,NEUTRAL_MOOD_SHAPE);
    assert.equal(first.notes.length,n);
    assert.deepEqual(compose(line,voice,NEUTRAL_MOOD_SHAPE),first);
    let prev=-1;
    for (const note of first.notes) {
      assert.ok(note.start>prev && note.dur>0 && Number.isFinite(note.freq) && note.freq>0);
      prev=note.start;
    }
    assert.ok(Number.isFinite(first.end) && first.end>=0);
  }
});
