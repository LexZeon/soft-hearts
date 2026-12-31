// I-296: writes tests/fixtures/instrument-legacy-golden.json: a fingerprint of what the three older instruments (square, hum, ocarina) sound like
// for a few texts and moods. The cello work must not change them by one sample; tests/i296-cello.test.ts checks the fingerprints still match.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/instrument-legacy-golden.ts
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import { LEGACY_CASES, type LegacyCase } from '../../tests/helpers/instrument-legacy-cases';

export function fingerprint(c: LegacyCase): string {
  const speech = synthesizeInstrumentVoice(c.text, { instrument: c.instrument as 'square', tone: c.tone, pitchSemitones: c.pitch });
  const q = new Int16Array(speech.pcm.length);
  for (let i = 0; i < q.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, speech.pcm[i])) * 32767);
  const h = createHash('sha1').update(Buffer.from(q.buffer)).update(JSON.stringify(speech.notes.map(n => [n.startSec.toFixed(6), n.endSec.toFixed(6), n.freq.toFixed(3), n.vowel]))).digest('hex');
  return `${speech.pcm.length}:${h}`;
}
if (process.argv[1]?.endsWith('instrument-legacy-golden.ts')) {
  const out: Record<string, string> = {};
  for (const c of LEGACY_CASES) out[c.id] = fingerprint(c);
  writeFileSync('tests/fixtures/instrument-legacy-golden.json', JSON.stringify(out, null, 1) + '\n');
  console.log(Object.keys(out).length, 'cases');
}
