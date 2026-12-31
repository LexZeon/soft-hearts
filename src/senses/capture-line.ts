/**
 * Which line the microphone status shows for one chunk: heard you / 「音量偏低，请靠近麦克风」 (voice.capture.quiet) / just listening.
 * 2026-12-14: the quiet line was chosen against the gate actually in force, and while her voice is in the room
 * that gate is RAISED three times over (her echo must not count as you); a user talking at an ordinary level, between the normal gate and
 * the raised one, was told to come closer. A sound the VAD called not-speech (a cough, a keyboard) at any level was told so too.
 * The line now says "quiet" only when it can know you are: her voice is not in the room (no echo raise: any sound then may be hers), the sound
 * is speech-like (the VAD, when there is one, did not call it not-speech), and it is under the room's gate and over half of it.
 */
export type CaptureLine = 'voice.capture.detected' | 'voice.capture.quiet' | 'voice.capture.listening';

export interface CaptureLineInput {
  /** The chunk counts as speech under the gate in force (raised while her voice is playing). */
  voiced: boolean;
  /** The chunk's RMS. */
  level: number;
  /** The room's normal gate (SpeechLevelGate), without the echo raise. */
  baseThreshold: number;
  /** Her voice (or her short "嗯") is in the room, so the gate in force is the raised echo gate. */
  raised: boolean;
  /** The call's VAD verdict for the chunk; null when there is no VAD (older mode: loudness only). */
  vadSpeech: boolean | null;
}

export function captureLine({ voiced, level, baseThreshold, raised, vadSpeech }: CaptureLineInput): CaptureLine {
  if (voiced) return 'voice.capture.detected';
  if (raised) return 'voice.capture.listening'; // her sound is in the microphone: a level says nothing about how loud you are
  if (vadSpeech === false) return 'voice.capture.listening'; // not speech: nothing to ask you to speak up about
  return level >= baseThreshold / 2 && level < baseThreshold ? 'voice.capture.quiet' : 'voice.capture.listening';
}

/** What went wrong with a capture, in the words the user reads: recognition's own, without the internal channel's name in front. */
export function failureText(error: unknown, voice: boolean): string {
  const message = error instanceof Error ? error.message : String(error), prefix = "Error invoking remote method 'desk:transcribeAudio': Error: ";
  return voice && message.startsWith(prefix) ? message.slice(prefix.length) : message;
}
