// I-286 step 5: the face cues a cloud voice's reply would send for one recorded clip, without any network: its loudness per 40 ms as the
// player reports it (EmotionalVoice: rmsLevels per 960 samples at 24 kHz) and the vowel reader's frames (src/voice/voice-vowels.ts), as if
// the whole clip had arrived before it sounds. talk-shots.mjs replays them next to the clip's sound (a Fish recording already on disk).
// Prints JSON: { sampleRate, durationMs, pcm16: base64 of the 16-bit samples, levels, vowels: [{ aheadMs, stepMs, frames }] }. Run through tsx:
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-shots/fish-cues.ts <clip.wav>
import fs from 'node:fs';
import { rmsLevels } from '../../../src/voice/speech-face/timing';
import { VoiceVowels } from '../../../src/voice/voice-vowels';

function readWav(file: string): { sampleRate: number; pcm16: Buffer } {
  const data = fs.readFileSync(file);
  if (data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let at = 12, sampleRate = 0, bits = 0, channels = 0;
  while (at + 8 <= data.length) {
    const id = data.toString('ascii', at, at + 4), size = data.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') { channels = data.readUInt16LE(body + 2); sampleRate = data.readUInt32LE(body + 4); bits = data.readUInt16LE(body + 14); }
    if (id === 'data') {
      if (channels !== 1 || bits !== 16) throw new Error(`mono 16-bit only (${channels} ch, ${bits} bit)`);
      return { sampleRate, pcm16: data.subarray(body, Math.min(data.length, body + size)) };
    }
    at = body + size + (size % 2);
  }
  throw new Error('no data chunk');
}

const file = process.argv[2];
if (!file) { console.error('usage: fish-cues.ts <clip.wav>'); process.exit(2); }
const { sampleRate, pcm16 } = readWav(file);
const pcm = new Float32Array(pcm16.length / 2);
for (let n = 0; n < pcm.length; n++) pcm[n] = pcm16.readInt16LE(n * 2) / 32768;
const levels = rmsLevels(pcm, sampleRate * 0.04);
const vowels = new VoiceVowels(() => 0, sampleRate).whole('fish-replay', 'replay#0', pcm, 0)
  .flatMap(cue => (cue.kind === 'vowels' ? [{ aheadMs: cue.aheadMs, stepMs: cue.stepMs, frames: cue.frames }] : []));
process.stdout.write(JSON.stringify({ sampleRate, durationMs: Math.round((pcm.length / sampleRate) * 1000), pcm16: pcm16.toString('base64'), levels, vowels }));
