/**
 * I-288 batch 1: her instrument voice (src/voice/instrument/). The sound is made by code, so the tests listen to the numbers: how a text is
 * split into sounds, that one text always sounds the same, that no note starts or stops on a step, that the three instruments are equally
 * loud to the ear, that the mood tone moves speed and pitch the way it should, that a question ends high.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import { measureLoudness, setLoudness } from '../src/voice/instrument/loudness';
import { moodShape } from '../src/voice/instrument/mood';
import { INSTRUMENT_SAMPLE_RATE, synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { soundCount, tokenize } from '../src/voice/instrument/tokenize';
import { compose } from '../src/voice/instrument/compose';
import { INSTRUMENT_DEFAULTS } from '../src/voice/instrument/synthesize';
import { INSTRUMENTS, type ComposedNote, type Instrument, type InstrumentSpeech } from '../src/voice/instrument/types';
import { renderNote } from '../src/voice/instrument/timbres';
import { removeDrift } from '../src/voice/instrument/dsp';

const LINES = [
  '你回来啦！今天过得怎么样？',
  '嗯……我刚才在窗边看云，有一朵像你的杯子。',
  "Oh, you're back! How was your day?",
  'Hmm... I was watching the clouds. One looked just like your mug.',
  'おかえりなさい。今日はどうだった？',
  '안녕하세요, 오늘 어땠어요?',
];
const say = (text: string, instrument: Instrument, tone?: { rate: number; pitch: number }) => synthesizeInstrumentVoice(text, { instrument, tone });

/** Sound, then nothing at all straight after: a note that stopped on a step. */
function hardStops(pcm: Float32Array): number {
  let n = 0;
  for (let i = 0; i + 21 < pcm.length; i++) {
    if (Math.abs(pcm[i]) < 0.002) continue;
    let silent = true;
    for (let j = 1; j <= 20; j++) if (Math.abs(pcm[i + j]) > 0.0002) { silent = false; break; }
    if (silent) { n++; i += 20; }
  }
  return n;
}

/** A click: a sample-to-sample jump far above what the sound around it does, away from a note's own start (the first 20 ms of a note). */
function clicks(speech: InstrumentSpeech): number {
  const { pcm, sampleRate } = speech, onsets = speech.notes.map(note => Math.round(note.startSec * sampleRate));
  const block = 44, energy: number[] = [];
  for (let i = 1; i + block < pcm.length; i += block) { let e = 0; for (let j = 0; j < block; j++) e += (pcm[i + j] - pcm[i + j - 1]) ** 2; energy.push(e); }
  let n = 0;
  for (let b = 25; b < energy.length - 25; b++) {
    if (energy[b] < 1e-4) continue;
    // A low square has an edge in about half of all blocks, so the yardstick is the loud end of what is around, not the middle.
    const around = energy.slice(b - 25, b + 26).sort((x, y) => x - y)[45];
    if (energy[b] <= 6 * around + 1e-6) continue;
    const at = b * block;
    if (onsets.some(o => at - o > -0.008 * sampleRate && at - o < 0.02 * sampleRate)) continue; // a note's own attack (and the square's 20 ms pitch dip) is loud on purpose
    n++; b += 10;
  }
  return n;
}

test('the click detector itself finds a step put into a clean note (so "no clicks" below means something)', () => {
  // (A square wave is all steps of its own, so a step is not a click there; its note ends are guarded by the hard-stop count. The cello is a saw: an edge in every period as loud as the step
  // a click would be, so it is held to the stricter edge-step and zero-ends checks of tests/i296-cello.test.ts.)
  for (const instrument of INSTRUMENTS.filter(name => name !== 'square' && name !== 'cello')) {
    const speech = say('你回来啦', instrument), middle = Math.round((speech.notes[1].startSec + speech.notes[1].endSec) / 2 * speech.sampleRate) + 7;
    assert.equal(clicks(speech), 0, instrument);
    const step = speech.pcm.reduce((max, value) => Math.max(max, Math.abs(value)), 0); // as high as the sound itself, as when a note is cut off mid-wave (whatever the loudness knob says)
    for (let i = middle; i < speech.pcm.length; i++) speech.pcm[i] += step;
    assert.ok(clicks(speech) > 0, `${instrument}: a step in the middle of a note is a click`);
  }
});

test('the hard-stop detector finds a note cut off in the middle of its sound', () => {
  for (const instrument of INSTRUMENTS) {
    const speech = say('你回来啦', instrument), note = speech.notes[1], cutAt = Math.round((note.startSec + (note.endSec - note.startSec) / 2) * speech.sampleRate);
    assert.equal(hardStops(speech.pcm), 0, instrument);
    speech.pcm.fill(0, cutAt, cutAt + Math.round(0.08 * speech.sampleRate));
    assert.ok(hardStops(speech.pcm) > 0, `${instrument}: sound that stops dead is found`);
  }
});

/** One note rendered on its own, the way renderNote makes it inside a sentence. */
function oneNote(instrument: Instrument, over: Partial<ComposedNote> = {}): Float32Array {
  const rate = INSTRUMENT_SAMPLE_RATE, out = new Float32Array(Math.round(0.8 * rate));
  renderNote(out, { start: 0, dur: 0.3, freq: 300, endFreq: 300, gain: 1, vowel: 0, text: 'x', ...over }, instrument, 7, rate);
  return out;
}
const peakOf = (pcm: Float32Array, from = 0, to = pcm.length) => { let max = 0; for (let i = from; i < to; i++) max = Math.max(max, Math.abs(pcm[i])); return max; };

test('every note starts from zero with an attack, and a note choked by the next one is silent from the next one on', () => {
  const rate = INSTRUMENT_SAMPLE_RATE;
  for (const instrument of INSTRUMENTS) {
    const free = oneNote(instrument), peak = peakOf(free);
    assert.ok(peak > 0.1, `${instrument}: it sounds`);
    assert.ok(Math.abs(free[0]) < 1e-6 && peakOf(free, 0, 10) < 0.05 * peak, `${instrument}: begins at zero and rises, no step at its start`);
    const choked = oneNote(instrument, { cut: 0.1 });
    assert.ok(peakOf(choked, 0, Math.round(0.08 * rate)) > 0.5 * peak, `${instrument}: sounds until the next note`);
    assert.ok(peakOf(choked, Math.round(0.13 * rate)) < 1e-4, `${instrument}: silent after the next note starts (not smeared into it)`);
    assert.ok(peakOf(free, Math.round(0.2 * rate), Math.round(0.28 * rate)) > 0.2 * peak, `${instrument}: without a next note it goes on`);
  }
});

test('removeDrift takes a constant offset out of a sound and leaves the sound', () => {
  const rate = INSTRUMENT_SAMPLE_RATE, pcm = Float32Array.from({ length: rate }, (_, i) => 0.3 + 0.1 * Math.sin(i * 0.3));
  removeDrift(pcm, rate);
  const tail = pcm.subarray(rate / 2);
  assert.ok(Math.abs(tail.reduce((sum, value) => sum + value, 0) / tail.length) < 1e-3);
  assert.ok(peakOf(pcm, rate / 2) > 0.09, 'the 0.1 wave is still there');
});

test('a text becomes sounds by script: one per Han character, kana or hangul syllable; about one per 2.8 letters in a word; punctuation is silence', () => {
  assert.equal(soundCount('你回来啦'), 4);
  assert.equal(soundCount('おかえりなさい'), 7);
  assert.equal(soundCount('안녕하세요'), 5);
  assert.equal(soundCount('Hello world'), 4, 'two words of five letters: two sounds each');
  assert.equal(soundCount('a'), 1, 'a word is at least one sound');
  assert.equal(soundCount('你好 2026 😀 ok'), 4, 'digits make a word, the emoji and the space make nothing');
  assert.equal(soundCount('？！…。，'), 0);
  assert.equal(soundCount(''), 0);
  // The long-vowel mark stretches the sound before it and is no sound of its own.
  const long = tokenize('らーめん');
  assert.deepEqual(long.map(token => token.kind), ['syl', 'extend', 'syl', 'syl']);
  // Marks of one pause merge into the longest, and what ends the phrase is the strongest of them.
  const merged = tokenize('好……？');
  assert.equal(merged.filter(token => token.kind === 'pause').length, 1);
  assert.equal((merged.at(-1) as { end: string }).end, 'question');
  // Nothing is recognised by meaning: the same count whatever the words say.
  assert.equal(soundCount('好吧'), soundCount('坏的'));
});

test('only punctuation or nothing: no sound data, no notes, nothing to play', () => {
  for (const text of ['', '？！', '…', '   ', '😀😀']) {
    const speech = say(text, 'square');
    assert.equal(speech.pcm.length, 0, JSON.stringify(text));
    assert.deepEqual(speech.notes, []);
  }
});

test('the same text, instrument and mood always give exactly the same sound; another text or mood gives another', () => {
  for (const instrument of INSTRUMENTS) {
    const a = say(LINES[0], instrument), b = say(LINES[0], instrument);
    assert.equal(a.pcm.length, b.pcm.length);
    assert.ok(a.pcm.every((value, i) => value === b.pcm[i]), instrument);
    assert.deepEqual(a.notes, b.notes);
    const other = say(LINES[1], instrument);
    assert.notDeepEqual(other.notes.map(note => note.freq), a.notes.map(note => note.freq));
    const moody = say(LINES[0], instrument, { rate: 0.8, pitch: 0.8 });
    assert.notDeepEqual(moody.notes.map(note => note.freq), a.notes.map(note => note.freq));
  }
});

test('the notes say when each sounds, in order, inside the sound, with a pseudo-vowel each', () => {
  for (const instrument of INSTRUMENTS) {
    const speech = say(LINES[0], instrument);
    assert.equal(speech.sampleRate, INSTRUMENT_SAMPLE_RATE);
    assert.equal(speech.notes.length, soundCount(LINES[0]));
    let last = -1;
    for (const note of speech.notes) {
      assert.ok(note.startSec > last && note.endSec > note.startSec, note.text);
      assert.ok(note.endSec <= speech.durationSec, 'the last note ends inside the sound');
      assert.match(note.vowel, /^[aiueo]$/u);
      last = note.startSec;
    }
    assert.ok(Math.abs(speech.durationSec - speech.pcm.length / speech.sampleRate) < 1e-9);
  }
});

test('sentences read one after the other pause as long as the same words made in one go (a reply is read sentence by sentence)', () => {
  const PAIRS: [string, string][] = [['你回来啦！', '今天怎么样？'], ['今天怎么样？', '我等了你好一会儿呢。'], ['我去泡了一杯热的。', '你呢？'], ['Did you eat?', 'I was waiting for you.'], ['嗯……', '好吧。']];
  for (const instrument of INSTRUMENTS) for (const tone of [undefined, { rate: 1, pitch: 1 }, { rate: -1, pitch: -1 }]) for (const [first, second] of PAIRS) {
    const where = `${instrument} ${JSON.stringify(tone)} ${first}`, one = say(first, instrument, tone), both = say(first + second, instrument, tone), n = one.notes.length;
    const inside = both.notes[n].startSec - both.notes[n - 1].endSec, between = one.durationSec - one.notes.at(-1)!.endSec + say(second, instrument, tone).notes[0].startSec;
    assert.ok(Math.abs(between - inside) < 0.1, `${where}: ${between.toFixed(2)} s between two sentences, ${inside.toFixed(2)} s inside one`);
  }
});

test('a sentence that ends with no mark, or with a comma, still leaves a breath before the next one', () => {
  for (const instrument of INSTRUMENTS) for (const [plain, marked] of [['我在呢', '我在呢。'], ['好呀，', '好呀。'], ['I am here', 'I am here.']]) {
    const breath = (text: string) => { const speech = say(text, instrument); return speech.durationSec - speech.notes.at(-1)!.endSec; };
    assert.ok(Math.abs(breath(plain) - breath(marked)) < 0.12, `${instrument} ${plain}: ${breath(plain).toFixed(2)} s, with a full stop ${breath(marked).toFixed(2)} s`);
  }
});

test('every instrument, every line: no hard stop, no click away from a note start, no drift, the peak stays under its ceiling', () => {
  for (const instrument of INSTRUMENTS) {
    for (const line of LINES) {
      for (const tone of [undefined, { rate: 1, pitch: 1 }, { rate: -1, pitch: -1 }]) {
        const speech = say(line, instrument, tone), where = `${instrument} ${tone ? JSON.stringify(tone) : 'calm'} ${line.slice(0, 8)}`;
        assert.equal(hardStops(speech.pcm), 0, `hard stops: ${where}`);
        assert.equal(clicks(speech), 0, `clicks: ${where}`);
        const loud = measureLoudness(speech.pcm, speech.sampleRate);
        assert.ok(Math.abs(loud.dc) < 1e-6, `dc ${loud.dc}: ${where}`);
        assert.ok(loud.peak <= INSTRUMENT_VOICE_KNOBS.peakCeiling + 1e-6 && loud.peak > 0.02, `peak ${loud.peak}: ${where}`);
        assert.ok(speech.pcm.every(Number.isFinite), where);
      }
    }
  }
});

test('the three instruments are equally loud to the ear (within 1.5 dB), at the knob\'s level, in every mood', () => {
  for (const line of LINES) {
    for (const tone of [undefined, { rate: 1, pitch: 1 }, { rate: -1, pitch: -1 }]) {
      const levels = INSTRUMENTS.map(instrument => measureLoudness(say(line, instrument, tone).pcm, INSTRUMENT_SAMPLE_RATE).rmsDb);
      assert.ok(Math.max(...levels) - Math.min(...levels) <= 1.5, `${line.slice(0, 8)} ${JSON.stringify(tone)}: ${levels.map(l => l.toFixed(1))}`);
    }
  }
  // Calm sits on the knob (the mood scales it afterwards: tired and quiet is lower, bright and fast a little higher).
  const calm = INSTRUMENTS.map(instrument => measureLoudness(say(LINES[0], instrument).pcm, INSTRUMENT_SAMPLE_RATE).rmsDb);
  for (const level of calm) assert.ok(Math.abs(level - INSTRUMENT_VOICE_KNOBS.loudnessDb) < 0.6, String(level));
  const sad = measureLoudness(say(LINES[0], 'ocarina', { rate: -1, pitch: -1 }).pcm, INSTRUMENT_SAMPLE_RATE).rmsDb;
  const happy = measureLoudness(say(LINES[0], 'ocarina', { rate: 1, pitch: 1 }).pcm, INSTRUMENT_SAMPLE_RATE).rmsDb;
  assert.ok(sad < calm[2] - 1 && happy > calm[2] + 0.3, `sad ${sad}, calm ${calm[2]}, happy ${happy}`);
});

test('a spiky sound is lowered as a whole to stay under the peak ceiling, never clipped, while keeping its shape', () => {
  const rate = INSTRUMENT_SAMPLE_RATE, pcm = new Float32Array(rate);
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.01 * Math.sin(i * 0.2);
  pcm[1000] = 0.5; pcm[1001] = -0.5; // one loud click in a quiet sound: reaching the level by gain alone would send it far past full scale
  const before = Float32Array.from(pcm);
  setLoudness(pcm, rate, -10, 1, 0.8);
  const peak = pcm.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  assert.ok(Math.abs(peak - 0.8) < 1e-6, `peak ${peak}`);
  const gain = pcm[1000] / before[1000];
  assert.ok(pcm.every((value, i) => Math.abs(value - before[i] * gain) < 1e-6), 'the whole sound is scaled by one gain');
  const silent = new Float32Array(100); setLoudness(silent, rate, -24, 1, 0.9);
  assert.ok(silent.every(value => value === 0), 'silence stays silence');
});

test('the voice sits about 4 dB under the cloud read-aloud (21 Drama 3 voices measured 2026-12-12: the middle one is at -17 dB), and the knob is what sets it', () => {
  assert.equal(INSTRUMENT_VOICE_KNOBS.loudnessDb, -17 - 4);
  assert.equal(INSTRUMENT_VOICE_KNOBS.peakCeiling > 0.5 && INSTRUMENT_VOICE_KNOBS.peakCeiling < 1, true);
});

test('mood: the happy end says more notes a second, higher; the sad end fewer, lower; calm is between', () => {
  const stats = (tone?: { rate: number; pitch: number }) => {
    const speech = say(LINES[1], 'ocarina', tone), first = speech.notes[0].startSec, last = speech.notes.at(-1)!.endSec;
    return { perSecond: speech.notes.length / (last - first), meanFreq: speech.notes.reduce((sum, note) => sum + note.freq, 0) / speech.notes.length, seconds: speech.durationSec };
  };
  const happy = stats({ rate: 1, pitch: 1 }), calm = stats(), sad = stats({ rate: -1, pitch: -1 });
  assert.ok(happy.perSecond > calm.perSecond * 1.05 && calm.perSecond > sad.perSecond * 1.1, JSON.stringify({ happy, calm, sad }));
  assert.ok(happy.meanFreq > calm.meanFreq * 1.05 && calm.meanFreq > sad.meanFreq * 1.1, JSON.stringify({ happy, calm, sad }));
  assert.ok(sad.seconds > calm.seconds && calm.seconds > happy.seconds);
  // The same tone object the system voice uses is read as it is: out-of-range or broken numbers cannot break the voice.
  assert.deepEqual(moodShape({ rate: 9, pitch: -9 }), moodShape({ rate: 1, pitch: -1 }));
  assert.deepEqual(moodShape({ rate: NaN, pitch: Infinity } as never), moodShape(null));
  // The shape is continuous: a half tone is half way, not a step.
  const half = moodShape({ rate: 0.5, pitch: 0.5 }), full = moodShape({ rate: 1, pitch: 1 }), none = moodShape(null);
  assert.ok(half.speed > none.speed && half.speed < full.speed && Math.abs(half.shift - full.shift / 2) < 1e-9);
});

test('a question ends higher than the note before it, in every language and instrument; a full stop ends lower than a question', () => {
  const questions = ['今天过得怎么样？', 'How was your day?', '今日はどうだった？', '오늘 어땠어요?', '嗯？', '你好吗？我很好，你呢？'];
  for (const instrument of INSTRUMENTS) {
    for (const line of questions) {
      const { notes } = compose(line, { instrument, ...INSTRUMENT_DEFAULTS[instrument] }, moodShape(null));
      if (notes.length < 2) continue;
      const last = notes.at(-1)!, before = notes.at(-2)!;
      assert.ok(last.freq > before.freq, `${instrument} ${line}: ${before.freq.toFixed(1)} -> ${last.freq.toFixed(1)}`);
      assert.ok(last.endFreq >= last.freq, `${line}: still rising at its end`);
      const stop = compose(line.replace(/[？?]$/u, line.includes('?') ? '.' : '。'), { instrument, ...INSTRUMENT_DEFAULTS[instrument] }, moodShape(null)).notes;
      assert.ok(stop.at(-1)!.endFreq < last.endFreq, `${line}: a full stop ends lower`);
    }
  }
});

test('the ellipsis stretches and slides the last note; a comma pauses less than a full stop', () => {
  const voice = { instrument: 'ocarina' as const, ...INSTRUMENT_DEFAULTS.ocarina }, shape = moodShape(null);
  const trail = compose('我想想……', voice, shape).notes, plain = compose('我想想', voice, shape).notes;
  assert.ok(trail.at(-1)!.dur > plain.at(-1)!.dur * 1.8);
  assert.ok(trail.at(-1)!.endFreq < trail.at(-1)!.freq, 'slides down');
  const comma = compose('好的，嗯', voice, shape), stop = compose('好的。嗯', voice, shape);
  assert.ok(comma.notes.at(-1)!.start < stop.notes.at(-1)!.start, 'the comma\'s pause is shorter');
});

test('a very long text is cut at the knob (nothing eats memory), a pitch offset moves every note, and bad numbers fall back', () => {
  const long = '好'.repeat(INSTRUMENT_VOICE_KNOBS.maxChars + 500);
  assert.equal(say(long, 'square').notes.length, INSTRUMENT_VOICE_KNOBS.maxChars, 'what is past the knob is not made');
  const high = synthesizeInstrumentVoice('你好呀', { instrument: 'square', pitchSemitones: 12 }), base = say('你好呀', 'square');
  high.notes.forEach((note, i) => assert.ok(Math.abs(note.freq / base.notes[i].freq - 2) < 1e-9));
  const broken = synthesizeInstrumentVoice('你好呀', { instrument: 'square', pitchSemitones: NaN });
  assert.deepEqual(broken.notes, base.notes);
});
