// I-286 step 4: the free system voice's path to her mouth as a scorer predictor. The browser plays the sentence and reports only its start
// and each word boundary (late, on its polling step: measured 12-08, about 50 ms steps, 15-20 ms after the sound); the host's shadow is the
// same voice saying the same words, so here the shadow's sound IS the sentence's sound (the real engine is deterministic and the same voice;
// what differs live is only where each starts, which is what the alignment has to find). Its frames come from the real reader through the
// host's own readShadowFrames, its word marks from word-marks.ps1; the real ShadowAligner (src/voice/system-shadow/align.ts) times them from
// the simulated events, the real VoiceMouthDrive shows them on the beat (the system voice has no loudness). Run through tsx; see
// pipeline-eval.mjs for the table.
import fs from 'node:fs';
import path from 'node:path';
import { VoiceMouthDrive, VOICE_MOUTH } from '../../../src/unbound/voice-mouth';
import { FLAP_PEAK } from '../../../shared/behaviors/part-mix/mouth';
import { VowelReader } from '../../../shared/voice/vowel-reader';
import { readShadowFrames, shadowLevels } from '../../../shared/voice/system-shadow';
import { ShadowAligner, SYSTEM_SHADOW, shadowCues } from '../../../src/voice/system-shadow';
import { DEFAULT_OPEN_SHARE } from './baselines.mjs';

/** A small fixed pseudo-random sequence per sentence (the polling phase), so every run scores the same. */
function seeded(text) { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; }; }

/**
 * Options: `shadow` 'none' (today: the beat alone) | 'ready' (here before the sound starts: the warm case) | a number (ms after the start it
 * arrives: a cold engine); `reader` 'warm' (one per voice kept across sentences, as the host keeps it) | 'cold' (a fresh one per sentence);
 * `words` false: no boundaries (start only); `pollMs`/`lateMs` the browser's event timing; `startLagMs` how long after the sound starts the
 * browser says "started" (unknown live; 0 = on the same poll); `knobs` overrides VOICE_MOUTH, `shadowKnobs` SYSTEM_SHADOW.
 */
export function systemShadowMouth({ dir, shadow = 'ready', reader = 'warm', words = true, loudness = true, pollMs = 50, lateMs = 15, startLagMs = 0, knobs = {}, shadowKnobs = {}, openShare = DEFAULT_OPEN_SHARE } = {}) {
  const readers = new Map();
  const merged = { ...VOICE_MOUTH, ...knobs }, alignKnobs = { ...SYSTEM_SHADOW, ...shadowKnobs };
  return (samples, sampleRate, { stepMs, frames, sentence }) => {
    const voice = sentence?.voice ?? 'voice';
    let r = reader === 'warm' ? readers.get(voice) : null;
    if (!r) { r = new VowelReader(sampleRate); if (reader === 'warm') readers.set(voice, r); }
    const marks = JSON.parse(fs.readFileSync(path.join(dir, 'words', `${sentence.id}.json`), 'utf8')).flat();
    const durationMs = (samples.length / sampleRate) * 1000;
    const read = shadow === 'none' ? null : readShadowFrames(r, samples);
    // I-286 step 5: the shadow's loudness goes with its frames (`loudness` false: step 4, vowels only)
    const result = read && { stepMs: 20, frames: read, words: marks, durationMs, levels: loudness ? shadowLevels(samples, sampleRate, read.length / 7) : [] };
    const random = seeded(sentence.id), phase = random() * pollMs;
    const late = (t) => Math.ceil((t + lateMs - phase) / pollMs) * pollMs + phase; // the next poll after the sound reached t
    // Events on the sound's clock (ms; the sound starts at 0).
    const events = [{ at: late(startLagMs), type: 'start' }];
    if (words) for (let n = 0; n < marks.length; n += 3) events.push({ at: late(marks[n + 2]), type: 'word', charIndex: marks[n] });
    if (result) events.push({ at: shadow === 'ready' ? -1 : late(0) + shadow, type: 'shadow' });
    for (let t = 0; t < durationMs + alignKnobs.horizonMs; t += alignKnobs.pumpMs) events.push({ at: t, type: 'pump' });
    events.sort((a, b) => a.at - b.at);
    const aligner = new ShadowAligner(alignKnobs), drive = new VoiceMouthDrive(undefined, merged);
    const startAt = events.find(e => e.type === 'start').at;
    drive.cue({ kind: 'start', key: 'eval#0', text: sentence.text, voiced: true }, startAt / 1000);
    const out = [];
    let next = 0, value = 0;
    const dt = stepMs / 1000;
    const send = (now) => { for (const run of aligner.due(now)) for (const cue of shadowCues('eval#0', run)) drive.cue(cue, now / 1000); };
    for (let f = 0; f < frames; f++) {
      const t = (f + 0.5) * stepMs;
      while (next < events.length && events[next].at <= t) {
        const ev = events[next++];
        if (ev.type === 'shadow') aligner.setShadow(result, sentence.text.length);
        else if (ev.type === 'start') aligner.start(ev.at);
        else if (ev.type === 'word') aligner.word(ev.at, ev.charIndex);
        if (result) send(ev.at);
      }
      // Her mouth moves from the browser's "started" until the sound ends (the system voice reports no pauses inside a sentence).
      const target = drive.frame(dt, t / 1000, t >= startAt && t <= durationMs + 30);
      value += (target - value) * (1 - Math.exp(-drive.easeRate * dt));
      if (value < openShare * FLAP_PEAK) { out.push('CLOSED'); continue; }
      const trust = drive.vowelTrust, s = drive.vowelShares;
      const w = { OPEN: 1 - trust + trust * s.a, SPREAD: trust * (s.i + s.e), ROUND: trust * (s.u + s.o) };
      out.push(w.OPEN >= w.SPREAD && w.OPEN >= w.ROUND ? 'OPEN' : w.SPREAD >= w.ROUND ? 'SPREAD' : 'ROUND');
    }
    return out;
  };
}
