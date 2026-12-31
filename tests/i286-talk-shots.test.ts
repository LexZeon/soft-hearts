/**
 * I-286 step 5: the pure parts of the talking shots (scripts/voice/lipsync-shots/talk-shots-plan.mjs): the takes, picking a voice, the
 * utterances and the word heard at a moment, the sheet layout, and the numbers read off the vowel weights she showed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { LONG_TEXT, TAKES, mouthNumbers, pickVoice, sheetLayout, sheetsOf, timeLabel, utterances, vowelsOf, wordAt } from '../scripts/voice/lipsync-shots/talk-shots-plan.mjs';

const NAMES = { aa: 'あ', ih: 'い', ou: 'う', ee: 'え', oh: 'お' };

test('the takes: Chinese and English in the three system voices, two held expressions, and about a minute of reading', () => {
  assert.deepEqual([...new Set(TAKES.map(t => t.voice))].sort(), ['david', 'huihui', 'zira']);
  assert.ok(TAKES.some(t => t.mood) && TAKES.some(t => t.beat === 'pout') && new Set(TAKES.map(t => t.id)).size === TAKES.length);
  assert.ok(LONG_TEXT.length / 4.5 > 40 && LONG_TEXT.length / 4.5 < 90, `${LONG_TEXT.length} characters`);
});

test('pickVoice: the OneCore voice by name, never an online one when a local one is there; none for an unknown key', () => {
  const voices = [{ name: 'Microsoft Zira Online (Natural) - English' }, { name: 'Microsoft Zira - English (United States)' }, { name: 'Microsoft Huihui - Chinese (Simplified, PRC)' }];
  assert.equal(pickVoice(voices, 'zira')?.name, 'Microsoft Zira - English (United States)');
  assert.equal(pickVoice(voices, 'huihui')?.name, 'Microsoft Huihui - Chinese (Simplified, PRC)');
  assert.equal(pickVoice(voices, 'david'), null);
  assert.equal(pickVoice(voices, 'nobody'), null);
});

test('utterances and wordAt: on the recording clock; the word whose boundary came last; nothing between utterances', () => {
  const log = [
    { text: '嗯…', voice: 'h', events: [{ type: 'end', t: 1050 }] }, // never started: left out
    { text: '你好呀，我们', voice: 'h', events: [{ type: 'start', t: 1100 }, { type: 'boundary', name: 'word', charIndex: 0, t: 1110 }, { type: 'boundary', name: 'word', charIndex: 4, t: 1500 }, { type: 'end', t: 1900 }] },
  ];
  const list = utterances(log, 1000);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].words.map(w => [w.t, w.text]), [[110, '你好呀，'], [500, '我们']]);
  assert.equal(wordAt(list, 50), '');
  assert.equal(wordAt(list, 105), '(你好呀，)');
  assert.equal(wordAt(list, 300), '你好呀，');
  assert.equal(wordAt(list, 600), '我们');
  assert.equal(wordAt(list, 1000), '');
});

test('sheets: ten across, pictures in time order, sixty a sheet; the time label', () => {
  const layout = sheetLayout({ count: 23 });
  assert.equal(layout.cells.length, 23); assert.deepEqual(layout.cells[10], { x: 4, y: 30 + 160 + 36 + 4 });
  assert.equal(layout.height, 30 + 3 * (160 + 36 + 4) + 4);
  const frames = Array.from({ length: 130 }, (_, k) => ({ t: k, img: k % 2 === 0 ? {} : undefined }));
  assert.deepEqual(sheetsOf(frames).map(s => s.length), [60, 5]);
  assert.deepEqual(sheetsOf(frames, 60, { from: 20, to: 39 }).map(s => s.map(f => f.t)), [[20, 22, 24, 26, 28, 30, 32, 34, 36, 38]]);
  assert.equal(timeLabel(1234), '+1.234 s'); assert.equal(timeLabel(-50), '-0.050 s');
});

test('mouthNumbers: a mouth that opens and closes per syllable flaps; one held open does not; pauses and the tail are read shut or open', () => {
  const list = [{ text: 'x', start: 0, end: 2000, words: [{ t: 0, from: 0, to: 1, text: 'a' }, { t: 1400, from: 1, to: 2, text: 'b' }] }];
  const flapping = Array.from({ length: 150 }, (_, k) => { const t = k * 1000 / 60; const open = t > 900 && t < 1350 ? 0 : 0.4 * Math.abs(Math.sin(Math.PI * 4 * t / 1000)); return { t, w: { あ: open } }; });
  const held = Array.from({ length: 150 }, (_, k) => ({ t: k * 1000 / 60, w: k % 30 < 15 ? { あ: 0.35, い: 0 } : { あ: 0, い: 0.35 } }));
  const a = mouthNumbers(flapping, NAMES, list), b = mouthNumbers(held, NAMES, list);
  assert.ok(a.flaps! > 2.5, `flaps ${a.flaps}`); assert.ok(b.flaps! < 0.6, `held: flaps ${b.flaps}`);
  assert.ok(b.shapeChanges! > 1, 'the held mouth changes shape all the same');
  assert.equal(a.pauses, 1); assert.ok(a.pauseOpen! < 0.05 && b.pauseOpen! > 0.25);
  assert.equal(a.bigSteps, 1, 'the cut into the pause and out of it are one-frame jumps: two in two seconds'); assert.equal(b.bigSteps, 0);
  assert.deepEqual(vowelsOf({ t: 0, w: { あ: 0.5, お: 0.2 } }, { ...NAMES, ee: null }), [0.5, 0, 0, 0, 0.2]);
});
