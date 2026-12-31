// I-286 step 3: the whole path to her mouth as a scorer predictor. A sentence is cut into the chunks a cloud voice delivers, each scheduled a
// little before it sounds; the vowel feed (shared/voice/vowel-feed/) reads every chunk, the real VoiceMouthDrive (src/unbound/voice-mouth/,
// minimum hold, cross-fade, trust, closed) turns the speech-face cues 'levels' and 'vowels' into what the lips show at each moment of the
// sound. So the class at frame f is the shape she SHOWS at that moment (after hold and smoothing, lead and easing included), not the
// reader's raw output. Run through tsx. See pipeline-eval.mjs for the table.
import { rmsLevels } from '../../../src/voice/speech-face/timing';
import { VoiceMouthDrive, VOICE_MOUTH } from '../../../src/unbound/voice-mouth';
import { FLAP_PEAK } from '../../../shared/behaviors/part-mix/mouth';
import { VowelFeed } from '../../../shared/voice/vowel-feed';
import { DEFAULT_OPEN_SHARE } from './baselines.mjs';

/**
 * Options: `speed` how many times faster than the voice the PCM arrives (the network; 1 = just as it plays), `chunkMs` the chunk length,
 * `leadMs` how long after the first chunk arrives the sound starts (EmotionalVoice PLAYBACK_START_LEAD_S = 0.1 s), `vowels: false` sends
 * only the loudness (today's mouth), `knobs` overrides VOICE_MOUTH, `openShare` the opening that counts as an open mouth.
 */
export function pipelineMouth({ speed = 2.5, chunkMs = 100, leadMs = 100, vowels = true, knobs = {}, openShare = DEFAULT_OPEN_SHARE } = {}) {
  let wall = 0; // ms: the feeds' clock, moved by each chunk's arrival
  const feeds = new Map(); // one reader per voice, kept across sentences as the voice output keeps it across replies
  const merged = { ...VOICE_MOUTH, ...knobs };
  return (samples, sampleRate, { stepMs, frames, sentence }) => {
    const voice = sentence?.voice ?? 'voice';
    let feed = feeds.get(voice);
    if (!feed) { feed = new VowelFeed({ now: () => wall }); feeds.set(voice, feed); }
    feed.use(voice, sampleRate);
    const drive = new VoiceMouthDrive(undefined, merged);
    const chunk = Math.round((sampleRate * chunkMs) / 1000), count = Math.ceil(samples.length / chunk);
    const events = [];
    for (let k = 0; k < count; k++) events.push({ at: (k * chunkMs) / speed, k });
    events.push({ at: ((count - 1) * chunkMs) / speed, end: true });
    const out = [];
    let next = 0, value = 0;
    const dt = stepMs / 1000;
    for (let f = 0; f < frames; f++) {
      const t = leadMs + (f + 0.5) * stepMs; // ms on the same clock: the sound plays from `leadMs`
      while (next < events.length && events[next].at <= t) {
        const ev = events[next++];
        wall = ev.at;
        if (ev.end) { if (vowels) for (const run of feed.end()) drive.cue({ kind: 'vowels', key: 'eval#0', aheadMs: run.aheadMs, stepMs: run.stepMs, frames: run.frames }, wall / 1000); continue; }
        const part = samples.subarray(ev.k * chunk, (ev.k + 1) * chunk), ahead = leadMs + ev.k * chunkMs - wall;
        drive.cue({ kind: 'levels', key: 'eval#0', aheadMs: ahead, stepMs: 40, levels: rmsLevels(part, Math.round((sampleRate * 40) / 1000)) }, wall / 1000);
        const runs = feed.push('eval#0', part, ahead);
        if (vowels) for (const run of runs) drive.cue({ kind: 'vowels', key: 'eval#0', aheadMs: run.aheadMs, stepMs: run.stepMs, frames: run.frames }, wall / 1000);
      }
      const target = drive.frame(dt, t / 1000, true);
      value += (target - value) * (1 - Math.exp(-drive.easeRate * dt));
      if (value < openShare * FLAP_PEAK) { out.push('CLOSED'); continue; }
      const trust = drive.vowelTrust, s = drive.vowelShares;
      const w = { OPEN: 1 - trust + trust * s.a, SPREAD: trust * (s.i + s.e), ROUND: trust * (s.u + s.o) };
      out.push(w.OPEN >= w.SPREAD && w.OPEN >= w.ROUND ? 'OPEN' : w.SPREAD >= w.ROUND ? 'SPREAD' : 'ROUND');
    }
    if (next < events.length) feed.discard(); // the sentence was judged before its last events: nothing of it goes into the next one
    return out;
  };
}
