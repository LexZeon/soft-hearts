// I-288: renders sample sounds of her instrument voice to a folder (WAV + a spectrogram PNG each) and prints the numbers, so the sound can
// be listened to by a person and checked by eye or by number by someone who cannot hear.
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/instrument-samples.ts [outFolder]     (default: .local/i288-batch1)
//
// Per instrument: one Chinese and one English line; and the ocarina at both ends of the mood (the happy end, the sad end).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spectrogram, wav } from './audio-files';
import { measureLoudness } from '../../src/voice/instrument/loudness';
import { synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import { INSTRUMENTS, type Instrument } from '../../src/voice/instrument/types';

const OUT = path.resolve(process.argv[2] ?? '.local/i288-batch1');
mkdirSync(OUT, { recursive: true });
const NAMES: Record<Instrument, string> = { square: '方波', hum: '哼哼', ocarina: '陶笛', cello: '大提琴' };
const CHINESE = '你回来啦！今天过得怎么样？嗯……我刚才在窗边看云，有一朵像你的杯子。';
const ENGLISH = "Oh, you're back! How was your day? Hmm... I was watching the clouds. One looked just like your mug.";
const HAPPY = { rate: 0.8, pitch: 0.8 }, SAD = { rate: -0.8, pitch: -0.8 };

const report: string[] = [];
function save(name: string, text: string, instrument: Instrument, tone?: { rate: number; pitch: number }): void {
  const speech = synthesizeInstrumentVoice(text, { instrument, tone });
  writeFileSync(path.join(OUT, `${name}.wav`), wav(speech.pcm, speech.sampleRate));
  writeFileSync(path.join(OUT, `${name}.png`), spectrogram(speech.pcm, speech.sampleRate));
  const loud = measureLoudness(speech.pcm, speech.sampleRate), first = speech.notes[0].startSec, last = speech.notes.at(-1)!.endSec;
  const mean = speech.notes.reduce((sum, note) => sum + note.freq, 0) / speech.notes.length;
  report.push(`${name}: ${speech.durationSec.toFixed(2)} s, ${speech.notes.length} notes (${(speech.notes.length / (last - first)).toFixed(1)}/s), mean ${mean.toFixed(0)} Hz, level ${loud.rmsDb.toFixed(1)} dB, peak ${loud.peak.toFixed(2)}, dc ${loud.dc.toExponential(1)}`);
}

let n = 0;
for (const instrument of INSTRUMENTS) {
  save(`${++n}-${NAMES[instrument]}-中文`, CHINESE, instrument);
  save(`${++n}-${NAMES[instrument]}-English`, ENGLISH, instrument);
}
save(`${++n}-陶笛-心情开心端`, CHINESE, 'ocarina', HAPPY);
save(`${++n}-陶笛-心情难过端`, CHINESE, 'ocarina', SAD);
console.log(report.join('\n'));
