// I-296: renders the cello audition (WAV + spectrogram per sound) and prints the numbers.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/cello-audition.ts [outFolder]     (default: .local/i296-cello)
// The cello the user chose (2026-12-14, "a" of three auditions): a Chinese line, an English line, the happy and the sad end of the mood; and the ocarina on the Chinese line.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CELLO_STYLE } from '../../src/voice/instrument/cello';
import { compose } from '../../src/voice/instrument/compose';
import { measureLoudness } from '../../src/voice/instrument/loudness';
import { moodShape } from '../../src/voice/instrument/mood';
import { synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import { attackMs, harmonics, oneNote, edgeStepRatio, vibrato } from '../../tests/helpers/cello-measure';
import { spectrogram, wav } from './audio-files';

const OUT = path.resolve(process.argv[2] ?? '.local/i296-cello');
mkdirSync(OUT, { recursive: true });
const CHINESE = '你回来啦！今天过得怎么样？嗯……我刚才在窗边看云，有一朵像你的杯子。';
const ENGLISH = "Oh, you're back! How was your day? Hmm... I was watching the clouds. One looked just like your mug.";
const HAPPY = { rate: 0.8, pitch: 0.8 }, SAD = { rate: -0.8, pitch: -0.8 };

const lines: string[] = [];
function save(name: string, text: string, instrument: 'cello' | 'ocarina', tone?: { rate: number; pitch: number }): void {
  const speech = synthesizeInstrumentVoice(text, { instrument, tone });
  writeFileSync(path.join(OUT, `${name}.wav`), wav(speech.pcm, speech.sampleRate));
  writeFileSync(path.join(OUT, `${name}.png`), spectrogram(speech.pcm, speech.sampleRate));
  const loud = measureLoudness(speech.pcm, speech.sampleRate), first = speech.notes[0].startSec, last = speech.notes.at(-1)!.endSec;
  const steps = edgeStepRatio(speech.pcm, speech.notes.flatMap(n => [n.startSec, n.endSec]));
  lines.push(`${name}: ${speech.durationSec.toFixed(2)} s, ${speech.notes.length} syllables (${(speech.notes.length / (last - first)).toFixed(1)}/s), level ${loud.rmsDb.toFixed(1)} dB, peak ${loud.peak.toFixed(2)}, dc ${loud.dc.toExponential(1)}, edge step ratio ${steps.toFixed(2)} (1 or less = no click)`);
}
{
  const label = '大提琴A';
  save(`${label}-中文`, CHINESE, 'cello');
  save(`${label}-English`, ENGLISH, 'cello');
  save(`${label}-中文-心情开心端`, CHINESE, 'cello', HAPPY);
  save(`${label}-中文-心情难过端`, CHINESE, 'cello', SAD);
  const style = CELLO_STYLE;
  const composed = compose(CHINESE, { instrument: 'cello', base: style.base, speed: style.speed, cello: style }, moodShape(null)).notes;
  lines.push(`${label} Chinese line: ${composed.length} syllables in ${new Set(composed.map(n => n.bow)).size} bows`);
  const note = oneNote(style, style.base * 1.5), h = harmonics(note, style.base * 1.5), v = vibrato(note, style.base * 1.5);
  lines.push(`${label} single note at ${(style.base * 1.5).toFixed(0)} Hz: attack ${attackMs(note)} ms, vibrato ${v.hz.toFixed(1)} Hz +-${v.cents.toFixed(0)} cents, centroid ${h.centroid.toFixed(0)} Hz, harmonics 1-8 (dB) ${h.db.slice(0, 8).map(d => d.toFixed(0)).join(' ')}`);
}
save('陶笛-中文（对照）', CHINESE, 'ocarina');
console.log(lines.join('\n'));
