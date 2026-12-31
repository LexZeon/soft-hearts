/**
 * 她的乐器声按心情换说法（src/voice/instrument/saying.ts，旋钮 shared/behaviors/instrument-mood/knobs.ts）。听不见，所以量数：
 * 相近的心情要在收尾、尾音、停顿、起音、连断、起伏、发抖上分得开；平静和以前一个采样不差；问句不变成陈述；整句长短、出声时刻、响度守住。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { INSTRUMENT_SAYING_JOIN, INSTRUMENT_SAYING_KNOBS } from '../shared/behaviors/instrument-mood/knobs';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import { INSTRUMENT_MELODY_KNOBS } from '../shared/behaviors/instrument-melody/knobs';
import { SPEECH_SAYS, speechToneFor, validSpeechTone, type SpeechSay } from '../shared/voice/speech-mood-tone';
import { ReplySpeechStyles } from '../electron/mood/speech-emotion';
import { ReplyTones } from '../src/voice/reply-tones';
import { measureLoudness } from '../src/voice/instrument/loudness';
import { moodShape } from '../src/voice/instrument/mood';
import { composeLetters } from '../src/voice/instrument/melody/letters';
import { composeMelody } from '../src/voice/instrument/melody/engine';
import { brightnessOf } from '../src/voice/instrument/melody/play';
import { frequencyOf } from '../src/voice/instrument/melody/scale';
import { sayNotes, SEMITONE_PITCH } from '../src/voice/instrument/saying';
import { INSTRUMENT_DEFAULTS, synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { INSTRUMENTS, type ComposedNote, type Instrument, type InstrumentSpeech } from '../src/voice/instrument/types';
import { apart, featuresOf, buzzOf, highestOf, trembleOf, MOODS, OTHER_MOODS, speak, toneFor, type MoodName } from './helpers/instrument-say-measure';

const LINE = '今天回来得好晚，我一直在窗边看雨。';
const SHORT = '这盏小灯还亮着。';
const LINES = [LINE, SHORT, '8:30，带2把伞、3杯茶，够吗？', '嗯。', '你回来啦！', '我想想……', "Oh, you're back? Tell me about it."];
const LONGER: readonly MoodName[] = ['longing', 'disappointed', 'sad'];
const STYLES = ['letters', 'melody'] as const;
const ALL: readonly MoodName[] = [...MOODS, ...OTHER_MOODS];

const toldApart = (a: MoodName, b: MoodName, old: boolean, style: 'letters' | 'melody', instrument: Instrument): number =>
  new Set([LINE, SHORT].flatMap(line => apart(featuresOf(speak(line, a, old, style, instrument)), featuresOf(speak(line, b, old, style, instrument))))).size;

test('a mood carries its way of saying it; calm carries none', () => {
  assert.equal(speechToneFor({ primary: 'calm', context: 'neutral' }).say, undefined);
  for (const mood of ALL) if (mood !== 'calm') assert.ok(toneFor(mood).say && toneFor(mood).say! in INSTRUMENT_SAYING_KNOBS, mood);
  assert.deepEqual([...SPEECH_SAYS].sort(), Object.keys(INSTRUMENT_SAYING_KNOBS).sort());
  assert.deepEqual(validSpeechTone({ rate: 0, pitch: 0, say: 'sad' }), { rate: 0, pitch: 0, say: 'sad' });
  assert.deepEqual(validSpeechTone({ rate: 0, pitch: 0, say: '__proto__' }), { rate: 0, pitch: 0 });
});

test('the way of saying it reaches the reading: the host sends it with the sentence and the window keeps it', () => {
  const styles = new ReplySpeechStyles(() => 0), sent: unknown[] = [];
  styles.onTone = (_owner, _id, tone) => sent.push(tone);
  styles.begin(1, 'r1', 'scope');
  styles.complete(1, 'r1', 'scope', { primary: 'longing', context: 'neutral', gesture: 'none' } as never);
  assert.equal(styles.withTone(1, 'r1', 'scope', { text: 'x' }).tone?.say, 'longing');
  const tones = new ReplyTones();
  tones.take({ id: 'r1', type: 'tone', tone: sent[0] } as never);
  assert.equal(tones.of('r1')?.say, 'longing');
});

test('missing and disappointed, calm and close: before, not told apart at all; now, on several counts, on every instrument and in both styles', () => {
  for (const style of STYLES) for (const instrument of INSTRUMENTS) for (const [a, b] of [['longing', 'disappointed'], ['calm', 'close']] as const) {
    if (style === 'letters') assert.ok(toldApart(a, b, true, style, instrument) <= 1, `${a}/${b} ${instrument}: the old voice`);
    const now = toldApart(a, b, false, style, instrument);
    assert.ok(now >= (style === 'letters' && instrument !== 'cello' ? 3 : 2), `${a}/${b} ${style} ${instrument}: told apart on ${now}`);
  }
});

// Happy and excited now share one shape (two runs upward): the listeners kept the earlier happy and, apart from it, the softened excited.
// They differ in pace, how high they go and how bright they are: one of these counts in the per-character style, none in the melody.
const ALIKE = new Set(['happy/excited']);

test('in the default voice every two moods differ on at least two counts, but for happy and excited', () => {
  for (const style of STYLES) {
    const table = new Map(ALL.map(mood => [mood, [LINE, SHORT].map(line => featuresOf(speak(line, mood, false, style)))] as const));
    for (const [i, a] of ALL.entries()) for (const b of ALL.slice(i + 1)) {
      const n = new Set([0, 1].flatMap(k => apart(table.get(a)![k], table.get(b)![k]))).size;
      assert.ok(n >= (!ALIKE.has(`${a}/${b}`) ? 2 : style === 'letters' ? 1 : 0), `${style} ${a}/${b}: ${n}`);
    }
  }
});

test('calm sounds exactly as before, and one text in one mood is the same every time', () => {
  for (const style of STYLES) for (const instrument of INSTRUMENTS) {
    assert.deepEqual(speak(LINE, 'calm', false, style, instrument).pcm, synthesizeInstrumentVoice(LINE, { instrument, playStyle: style }).pcm);
    assert.deepEqual(speak(LINE, 'longing', false, style, instrument).pcm, speak(LINE, 'longing', false, style, instrument).pcm);
  }
});

const limits = (notes: ComposedNote[], shape: { shift: number }) => ({ top: Math.max(...notes.map(n => n.freq)) * 2 ** (-shape.shift / 12), ringS: 0.3 });

/** The notes before and after the saying, for both styles. */
function said(text: string, mood: MoodName, style: 'letters' | 'melody') {
  const tone = toneFor(mood), shape = moodShape(tone), voice = { instrument: 'square' as const, ...INSTRUMENT_DEFAULTS.square }, profile = { classId: 'neutral' as const, seed: 'a' };
  if (style === 'letters') {
    const made = composeLetters(text, voice, shape, profile), before = made.notes.map(n => ({ ...n }));
    const written = made.phrases.map(p => ({ ...p }));
    sayNotes(made.notes, made.phrases, tone.say, made.next, SEMITONE_PITCH, limits(made.notes, shape));
    return { before, after: made.notes, phrases: made.phrases, written, tune: null };
  }
  const tune = composeMelody(text, voice, shape, brightnessOf(tone), profile), before = tune.notes.map(n => ({ ...n }));
  const written = tune.phrases.map(p => ({ ...p }));
  sayNotes(tune.notes, tune.phrases, tone.say, tune.next, { unit: 2, fixedFinal: true, whole: true, read: n => n.degree!, freqAt: (_n, d) => frequencyOf(tune.mode, tune.tonicHz, d) }, limits(tune.notes, shape));
  return { before, after: tune.notes, phrases: tune.phrases, written, tune };
}
const lastOf = (notes: ComposedNote[], p: { first: number; count: number }) => notes[p.first + p.count - 1];

test('a question stays a question in every mood: its last note is the highest of its phrase and never slides', () => {
  for (const style of STYLES) for (const mood of ALL) for (const text of ['嗯？', '今天过得怎么样？', '你一个人在家的时候，会不会有一点点想我呢？', '8:30，带2把伞、3杯茶，够吗？']) {
    const { after, phrases } = said(text, mood, style);
    const p = phrases.at(-1)!, last = lastOf(after, p), before = after.slice(p.first, p.first + p.count - 1);
    assert.equal(p.end, 'question');
    if (mood !== 'calm') assert.ok(before.every(n => n.freq < last.freq), `${style} ${mood} ${text}: something above the question's end`);
    assert.ok(!last.slide, `${style} ${mood}: the question slides`);
  }
});

test('a statement never ends higher than it was written; in the melody every phrase keeps its cadence pitch and every note is on the scale', () => {
  for (const style of STYLES) for (const mood of ALL) for (const text of [LINE, SHORT, '你回来啦！', '我想想……', '早上好，外面下雨了，记得带伞。']) {
    const { before, after, phrases, written, tune } = said(text, mood, style);
    for (const [j, p] of phrases.entries()) {
      const was = lastOf(before, written[j]).freq, now = lastOf(after, p).freq;
      if (style === 'melody') assert.equal(now, was, `${mood} ${text}: the cadence moved`);
      else assert.ok(now <= was * 1.0001, `${mood} ${text}: the statement ends higher`);
    }
    if (tune) for (const n of after) assert.ok(Math.abs(n.freq - frequencyOf(tune.mode, tune.tonicHz, n.degree!)) < 1e-6, `${mood} ${text}: off the scale`);
  }
});

const rise = (speech: InstrumentSpeech): number => {
  const top = speech.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return speech.pcm.findIndex(v => Math.abs(v) > top * 0.05) / speech.sampleRate;
};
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

function keptInEveryMood(): void {
  for (const style of STYLES) for (const instrument of INSTRUMENTS) for (const text of LINES) for (const mood of ALL) {
    const old = speak(text, mood, true, style, instrument), now = speak(text, mood, false, style, instrument), at = `${style} ${instrument} ${mood} ${text}`;
    const ratio = now.durationSec / old.durationSec;
    // a tenth (missing, disappointed, sad: a fifth); a line of one or two syllables is under a second, so there the room is in seconds
    assert.ok(Math.abs(ratio - 1) <= (LONGER.includes(mood) ? 0.205 : 0.105) || Math.abs(now.durationSec - old.durationSec) <= 0.15, `${at}: length ${ratio.toFixed(2)}`);
    // fewer, longer sounds are allowed (several characters in one), never a character lost or out of order
    assert.ok(now.notes.length <= old.notes.length && now.notes.length >= Math.min(2, old.notes.length), at);
    assert.equal(now.notes.map(n => n.text).join(''), old.notes.map(n => n.text).join(''), at);
    assert.equal(now.notes[0].startSec, old.notes[0].startSec, at);
    assert.ok(rise(now) <= rise(old) + 0.012, `${at}: heard ${Math.round((rise(now) - rise(old)) * 1000)} ms later`);
    const level = measureLoudness(now.pcm, now.sampleRate), was = measureLoudness(old.pcm, old.sampleRate);
    // as loud as now, or (a one-syllable line the meter overshoots today) as loud as she is meant to be
    const meant = INSTRUMENT_VOICE_KNOBS.loudnessDb + 20 * Math.log10(moodShape(toneFor(mood)).gain);
    assert.ok(Math.abs(level.rmsDb - was.rmsDb) <= 1 || Math.abs(level.rmsDb - meant) <= 1, `${at}: level ${(level.rmsDb - was.rmsDb).toFixed(2)} dB`);
    assert.ok(level.peak <= 1 && Math.abs(level.dc) < 0.01, at);
    assert.ok(Math.abs(now.pcm[0]) < 1e-4 && Math.abs(now.pcm[now.pcm.length - 1]) < 1e-3, `${at}: ends`);
    assert.ok(hardStops(now.pcm) <= hardStops(old.pcm), `${at}: a note stops dead`);
    for (const [i, note] of now.notes.entries()) {
      assert.ok(note.endSec > note.startSec && note.startSec < now.durationSec, at);
      if (i) assert.ok(note.startSec > now.notes[i - 1].startSec, at);
    }
  }
}

test('length, first sound, loudness, clean ends and the mouth’s times are kept in every mood', keptInEveryMood);

test('one switch gives a sound for every character again, and everything above still holds', () => {
  const long = '你刚才发来的那张照片，我看了好几遍。', moods = ['close', 'longing', 'disappointed', 'upset'] as const;
  INSTRUMENT_SAYING_JOIN.oneSoundPerCharacter = true;
  try {
    for (const mood of moods) assert.equal(speak(long, mood).notes.length, speak(long, mood, true).notes.length, mood);
    keptInEveryMood();
  } finally { INSTRUMENT_SAYING_JOIN.oneSoundPerCharacter = false; }
  for (const mood of moods) assert.ok(speak(long, mood).notes.length < speak(long, mood, true).notes.length, mood);
});

test('upset is not suddenly hit in the middle: a sentence end inside the line gets only a little of the weight', () => {
  const speech = speak('外面起风了。阳台的衣服收了吗？', 'upset');
  const db = speech.notes.map(n => { const a = Math.round(n.startSec * speech.sampleRate), b = Math.round(n.endSec * speech.sampleRate); let e = 0; for (let i = a; i < b; i++) e += speech.pcm[i] ** 2; return 10 * Math.log10(e / (b - a)); });
  const inner = db.slice(1), spread = Math.max(...inner) - Math.min(...inner);
  assert.ok(spread <= 1.2, `a middle sound stands out by ${spread.toFixed(1)} dB`);
  assert.ok(db[0] - Math.max(...inner) >= 1.2, 'the first one is still the heavy one');
});

test('a soft start never touches the first note: she is heard no later', () => {
  for (const say of SPEECH_SAYS as readonly SpeechSay[]) {
    const made = composeLetters(LINE, { instrument: 'square', ...INSTRUMENT_DEFAULTS.square }, moodShape(null), { classId: 'neutral', seed: 'a' });
    sayNotes(made.notes, made.phrases, say, made.next, SEMITONE_PITCH, limits(made.notes, moodShape(null)));
    assert.equal(made.notes[0].attack, undefined, say);
  }
});

test('the user’s own pitch still counts in every mood', () => {
  for (const mood of ALL) {
    const up = synthesizeInstrumentVoice(SHORT, { instrument: 'square', pitchSemitones: 5, tone: toneFor(mood), playStyle: 'letters' });
    const plain = speak(SHORT, mood);
    assert.ok(Math.abs(12 * Math.log2(up.notes[0].freq / plain.notes[0].freq) - 5) < 0.01, mood);
  }
  assert.ok(INSTRUMENT_MELODY_KNOBS.classes.neutral);
});

const NEW_LINES = [LINE, SHORT, '好呀。', '那我先去睡啦。', '你刚才发来的那张照片，我看了好几遍。', '周末要不要一起去海边走走？', '楼下面包店6点开门，我想买3个。', '外面起风了。阳台的衣服收了吗？'];

test('no mood buzzes: the same pitch does not keep starting again softly (the first version did, 4 to 7 times a second)', () => {
  for (const style of STYLES) for (const instrument of INSTRUMENTS) for (const text of NEW_LINES) for (const mood of ALL) {
    const now = buzzOf(speak(text, mood, false, style, instrument)), calm = buzzOf(speak(text, 'calm', false, style, instrument));
    assert.ok(now <= calm + 2.5, `${style} ${instrument} ${mood} ${text}: ${now.toFixed(1)} a second (calm ${calm.toFixed(1)})`);
  }
});

test('nothing trembles: at most four quick notes in a row before she breathes (heard as shaking when there are more)', () => {
  for (const style of STYLES) for (const instrument of INSTRUMENTS) for (const text of NEW_LINES) for (const mood of ALL) {
    // calm is exactly what it was; happy is left free, as the listeners kept it (`free` in the knobs)
    if (mood === 'calm' || INSTRUMENT_SAYING_KNOBS[toneFor(mood).say!].free) continue;
    const n = trembleOf(speak(text, mood, false, style, instrument));
    assert.ok(n <= 4, `${style} ${instrument} ${mood} ${text}: ${n} in a row`);
  }
});

test('happy is as the listeners kept it: her quick notes are not broken up, and it is still not the same sound as excited', () => {
  assert.ok(trembleOf(speak('今天回来得好晚，我一直在窗边看雨。', 'happy')) > 4);
  for (const style of STYLES) assert.notDeepEqual(speak(LINE, 'happy', false, style).pcm, speak(LINE, 'excited', false, style).pcm);
});

test('a line of two characters is two sounds, heard apart; missing and upset say a long line in a few', () => {
  for (const mood of ALL) {
    if (mood === 'calm') continue;
    const two = speak('好呀。', mood).notes;
    assert.equal(two.length, 2, mood);
    assert.ok(two[0].endSec - two[0].startSec >= 0.04 && two[1].endSec - two[1].startSec >= 0.08, `${mood}: too short to hear`);
    assert.ok(two[1].startSec - two[0].startSec >= 0.155, `${mood}: the two run together`);
  }
  const long = '你刚才发来的那张照片，我看了好几遍。';
  assert.ok(speak(long, 'longing').notes.length <= 6 && speak(long, 'upset').notes.length <= 6);
});

test('no mood is shriller than calm: its highest note is no higher, and not much louder', () => {
  for (const text of NEW_LINES) for (const mood of ALL) {
    const calm = highestOf(speak(text, 'calm')), now = highestOf(speak(text, mood));
    assert.ok(now.semitones <= calm.semitones + 0.3, `${mood} ${text}: ${(now.semitones - calm.semitones).toFixed(2)} semitones higher`);
    assert.ok(now.db <= calm.db + 5, `${mood} ${text}: its highest note is ${(now.db - calm.db).toFixed(1)} dB louder`);
  }
});

test('the shapes the listeners described: close answers its own call at once, missing calls and waits, disappointed goes soft half way, upset ends in a low "hm", happy laughs twice, sad lets every character fall on its own', () => {
  const f = (mood: MoodName, text = '你刚才发来的那张照片，我看了好几遍。') => { const speech = speak(text, mood); return { speech, values: featuresOf(speech) }; };
  const gaps = (s: InstrumentSpeech) => s.notes.slice(1).map((n, i) => n.startSec - s.notes[i].endSec);
  for (const text of ['好呀。', '那我先去睡啦。', '你刚才发来的那张照片，我看了好几遍。']) {
    const close = f('close', text), longing = f('longing', text), gone = f('disappointed', text);
    assert.ok(gaps(close.speech)[0] < 0.08 && gaps(longing.speech)[0] > 0.15, `${text}: close answers at once, missing waits`);
    assert.ok(gone.values[7] >= 5, `${text}: disappointed second half softer by ${gone.values[7].toFixed(1)} dB`);
    const upset = f('upset', text).speech.notes, happy = f('happy', text).speech;
    assert.ok(upset.at(-1)!.freq < upset[0].freq * 2 ** (-4 / 12), `${text}: upset ends low`);
    assert.ok(Math.max(...gaps(happy)) > 0.05, `${text}: happy stops between its two runs`);
  }
  // sad: a sound for every character, apart from each other, each falling away on its own, going down
  const sad = f('sad').speech;
  assert.equal(sad.notes.length, speak('你刚才发来的那张照片，我看了好几遍。', 'calm').notes.length, 'sad says every character');
  assert.ok(gaps(sad).every(g => g > 0.015), 'sad notes stand apart');
  assert.ok(sad.notes.at(-1)!.freq < sad.notes[0].freq * 2 ** (-2 / 12), 'sad goes down');
});
