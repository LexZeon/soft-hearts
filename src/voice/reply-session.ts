/**
 * One playback session for a whole reply in a player voice (R02; cloud or her instrument voice): the session itself, a sentence
 * appended to it, its close, and "finish this sentence and no more". Moved out of ./VoiceOutput.ts unchanged (2026-12-25, size limit),
 * which keeps the owner's state; asking for each sentence, the gate for the next one and the stream's end are ./cloud-sentences.ts; the system voice's replies are ./system-reply.ts.
 */
import type { AppSettings } from "../../shared/foundation/settings";
import type { TtsConfig } from "../../shared/voice/tts";
import type { SpeechTone } from "../../shared/voice/speech-mood-tone";
import { speakableText } from "../../shared/voice/speakable-text";
import { identity, playbackVoiceId } from "./speech-split";
import { instrumentSpecOf } from "./instrument/reply-voice";
import { endNetwork, requestSentence } from "./cloud-sentences";
import type { PlaybackSession, ReplyGate, ReplyPlayback, SegmentSpeechRequestContext } from "./voice-output-types";
import type { VoiceOutput } from "./VoiceOutput";

/** The part of VoiceOutput.openReply after the voice is known to be a player voice. */
export function startReplySession(output: VoiceOutput, config: TtsConfig, voice: AppSettings["voice"], replyId: string): ReplyPlayback {
  output.stop('superseded');
  let resolve!: () => void, reject!: (error: Error) => void;
  const finished = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  void finished.catch(() => {});
  const session: PlaybackSession = {
    generation: ++output.generation, startedAt: output.now(), provider: config.provider, identity: identity(config), preview: false,
    context: Object.freeze({ replyId }), playbackId: output.id(), activityLease: null, activityEnd: null, activityRelease: null,
    player: null, segments: [], segment: 0, requestId: null, request: Promise.resolve(), requestHasAudio: false,
    queue: Promise.resolve(), networkDone: false, finishing: false, totalBytes: 0, systemInitializing: false,
    systemStarted: false, systemHasCompletion: false, systemEnded: false, finished, resolve, reject,
    timelines: [], voiceId: playbackVoiceId(config, voice.voiceURI), ...(config.provider === "instrument" ? { instrument: instrumentSpecOf(config, voice.instrumentStyle) } : {}),
    reply: { voice: { ...voice }, contexts: [], opened: false, closed: false, waiting: false, gates: [] },
  };
  output.active = session;
  output.audio.prewarm();
  output.wakes.speaks(voice);
  return {
    append: (text, context, tone) => appendReply(output, session, text, context, tone),
    close: () => { closeReply(output, session); return session.finished; },
    cancel: () => { if (output.current(session)) output.stop(); },
    finishCurrent: () => finishReply(output, session),
  };
}

/** Bailian reply: keep the segment being heard, drop everything after it (see ReplyPlayback.finishCurrent). */
function finishReply(output: VoiceOutput, session: PlaybackSession): void {
  const reply = session.reply!;
  if (!output.current(session) || reply.cutAt !== undefined) return;
  // The segment being heard: the newest one that became audible and has not ended.
  let heard = -1;
  session.timelines.forEach((timeline, index) => { if (timeline.time("playbackStart") !== undefined && !timeline.closed) heard = index; });
  if (heard < 0) { output.stop('voice-input'); return; } // nothing audible (or the sentence just ended): stop now
  reply.cutAt = heard; reply.closed = true;
  session.segments.length = Math.min(session.segments.length, heard + 1);
  for (const gate of reply.gates.slice(heard + 1)) if (!gate.settled) { gate.settled = true; gate.resolve(false); }
  if (session.segment > heard) {
    // Its synthesis is complete: a request for a later segment is dropped and the stream ends after it.
    const requestId = session.requestId; session.requestId = null;
    if (requestId) output.cancel(requestId);
    reply.waiting = false;
    if (!session.networkDone) session.queue = session.queue.then(() => endNetwork(output, session)).catch(error => output.fail(session, error));
  }
  // Otherwise its "done" ends the stream through the ordinary path (no segment follows it any more).
}

function appendReply(output: VoiceOutput, session: PlaybackSession, text: string, context: SegmentSpeechRequestContext, tone?: SpeechTone): Promise<boolean> {
  const reply = session.reply!;
  if (!output.current(session) || reply.closed) return Promise.resolve(false);
  // A segment that is only a stage direction ("（把脸埋低）") is shown and skipped by the voice (shared/voice/speakable-text.ts).
  if (!text.trim() || !speakableText(text)) { output.heard(context, 'skip'); return Promise.resolve(true); }
  let gate!: ReplyGate;
  const ready = new Promise<boolean>((resolve, reject) => { gate = { resolve, reject, network: false, heard: false, settled: false }; });
  void ready.catch(() => {});
  session.segments.push(text.trim());
  session.timelines.push(output.diagnostics.open({ provider: session.provider, voice: session.voiceId, kind: "reply",
    segmentIndex: context.segmentIndex ?? null, textLength: text.trim().length, replyId: context.replyId }));
  reply.contexts.push(Object.freeze({ replyId: context.replyId,
    ...(context.segmentIndex === undefined ? {} : { segmentIndex: context.segmentIndex }) }));
  reply.gates.push(gate);
  if (!reply.opened) {
    // The first approved segment opens the host activity lease and the player.
    reply.opened = true;
    if (session.instrument) session.instrument.tone = tone ?? null; // I-288: her mood for this reply, frozen with its first sentence
    void output.open(session, reply.voice).catch(error => output.fail(session, error));
  } else if (reply.waiting) { reply.waiting = false; requestSentence(output, session); }
  return ready;
}

function closeReply(output: VoiceOutput, session: PlaybackSession): void {
  const reply = session.reply!;
  if (!output.current(session) || reply.closed) return;
  reply.closed = true;
  if (!reply.opened) { output.active = null; output.generation++; session.resolve(); return; }
  if (!reply.waiting) return;
  reply.waiting = false;
  session.queue = session.queue.then(() => endNetwork(output, session)).catch(error => output.fail(session, error));
}

/** `live` is true only for a natural end; a stop tells the caller to ask for nothing more. */
export function settleGates(session: PlaybackSession, live: boolean, error?: Error): void {
  for (const gate of session.reply?.gates ?? []) {
    if (gate.settled) continue;
    gate.settled = true;
    if (error) gate.reject(error); else gate.resolve(live);
  }
}
