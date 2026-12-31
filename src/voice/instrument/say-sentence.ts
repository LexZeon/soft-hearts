/**
 * I-288: one sentence of a reading in her instrument voice, made in this window and handed to the player. VoiceOutput owns the playback (its
 * gates, what is current, what follows); this makes the sound, marks the sentence's timeline the way a host request does, and stops making
 * it as soon as the playback no longer wants it. Kept out of VoiceOutput.ts, which is near its size pin.
 *
 * Making a sound costs about 1.2-2 ms a syllable (Codex T-678; measured in docs/claude/2026-12-11-i288-score-mouth.md), on the window's own
 * thread. So it is made in slices of a few ms with the window free in between (a click on stop, a drawn frame), a very long sentence in
 * pieces (./pieces.ts), and nothing further ahead of what is heard than QUEUE_AHEAD_S. The samples are the ones made in one go.
 */
import { speakableText } from '../../../shared/voice/speakable-text';
import { defaultAudioTimers, type AudioOutputTimers } from '../audio-output';
import type { SpeechTimeline } from '../speech-diagnostics';
import type { MelodyContext } from './melody/types';
import type { PlaybackSession } from '../voice-output-types';
import { sentencePieces } from './pieces';
import { melodyContextOf, soundOf, stepsOf, yieldToWindow, type InstrumentSound } from './reply-voice';

/** The window is free again after this much making (ms): well inside one frame at 60 a second. */
export const SLICE_MS = 6;
/** With this many seconds already waiting to be heard, the next piece is not made yet (memory, and work a stop would throw away); this, not a cap on the whole reading, bounds what the player holds. */
export const QUEUE_AHEAD_S = 120;
const QUEUE_POLL_MS = 500;

export interface SaySentencePorts {
  /** This sentence is still wanted: its playback is the current one and no stop, new reply or switch came. */
  wanted(): boolean;
  now(): number;
  timeline: SpeechTimeline | undefined;
  timers?: AudioOutputTimers;
}

/** Makes the session's current sentence; true once all of it is with the player, false when it was not wanted any more. */
export async function saySentence(session: PlaybackSession, { wanted, now, timeline, timers = defaultAudioTimers }: SaySentencePorts): Promise<boolean> {
  // Only the words are played, by the other voices' rule (stage directions stay in the bubble): every sentence made here comes through this, a
  // reply's, a preview's and the unheard one of a muted paid voice. Taken out before the cut into pieces, so a direction is never cut in two.
  const spoken = session.segments.map(speakableText);
  const index = session.segment, pieces = sentencePieces(spoken[index]), player = session.player!;
  // I-299: where this sentence stands in its reply (a reading whole at the start, or a reply that has closed, knows how many sentences there are; an open one is told more may follow)
  const context = melodyContextOf(spoken, index, !session.reply || session.reply.closed);
  let soundsBefore = 0;
  for (const [n, piece] of pieces.entries()) {
    await yieldToWindow();
    while (wanted() && (player.queuedSeconds ?? 0) > QUEUE_AHEAD_S) await new Promise<void>(done => { timers.set(done, QUEUE_POLL_MS); });
    if (!wanted()) return false;
    timeline?.mark('request', now());
    const sound = await make(piece, n + 1 < pieces.length, context);
    if (!sound) return false;
    soundsBefore += sound.sounds;
    timeline?.mark('firstPacket', now());
    if (timeline && timeline.hostFirstAudioMs === null) timeline.hostFirstAudioMs = sound.synthMs; // the journal's synthMs: ms to make it
    if (index === 0) session.firstAudioMs ??= sound.synthMs;
    session.requestHasAudio = true;
    await (session.queue = session.queue.then(async () => {
      if (!wanted()) return;
      session.drainedEarly?.delete(index);
      await player.acceptSamples!(session.playbackId, sound.pcm, sound.sampleRate, session.reply ? index : 0, index === 0 ? session.firstAudioMs : undefined, sound.vowels);
      session.totalBytes += sound.pcm.length * 2;
    }));
  }
  return wanted();

  /** The sound of one piece, null when it stopped being wanted on the way. */
  async function make(piece: string, goesOn: boolean, context: MelodyContext): Promise<(InstrumentSound & { sounds: number }) | null> {
    const started = now(), steps = stepsOf(piece, (session.instrument ?? session.standIn)!, soundsBefore, context);
    for (let since = performance.now(); ;) {
      const step = steps.next();
      if (step.done) return { ...soundOf(step.value, Math.max(0, Math.round(now() - started)), goesOn), sounds: step.value.notes.length };
      if (performance.now() - since < SLICE_MS) continue;
      await yieldToWindow();
      if (!wanted()) return null;
      since = performance.now();
    }
  }
}
