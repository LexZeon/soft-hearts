/**
 * The sentences of a player voice: asking the service (or her instrument voice) for one, taking its sound, what the player then says
 * about it (started, played out), the step to the next sentence, the gate that lets it be appended, and the end of the stream. Moved out
 * of ./VoiceOutput.ts unchanged (2026-12-25, size limit).
 */
import { isCloudTtsProvider } from "../../shared/voice/tts";
import { StreamingVoicePlayer, type VoicePlaybackMark } from "./EmotionalVoice";
import { INSTRUMENT_REQUEST_PREFIX } from "./instrument/reply-voice"; // I-288 batch 2
import { saySentence } from "./instrument/say-sentence";
import { standInWhenMuted } from "./muted-reading";
import type { PlaybackSession, StreamCallbacks, VoiceOutputEvent } from "./voice-output-types";
import type { VoiceOutput } from "./VoiceOutput";

export async function readCloud(output: VoiceOutput, session: PlaybackSession, volume: number): Promise<void> {
  const callbacks: StreamCallbacks = {
    onSpeaking: active => { if (output.current(session)) output.mouth(session, active); },
    onState: state => {
      if (!output.current(session)) return;
      if (state.phase === "error") output.fail(session, new Error(state.message || "语音播放失败。"));
      else output.publish(session, state);
    },
    onError: message => output.fail(session, new Error(message)),
  };
  const streamCallbacks: StreamCallbacks = { ...callbacks, output: output.audio, onMark: mark => playerMark(output, session, mark),
    onLevels: levels => { if (output.current(session)) output.face.chunk(`${session.provider}|${session.voiceId}`, output.faceKey(session, levels.tag), levels, session.preview); }, // I-286
    onInterrupted: (stopped, ms) => { if (output.current(session)) output.face[stopped ? "hold" : "resume"](ms); } };
  const player = session.player = output.options.createPlayer?.(streamCallbacks) ?? new StreamingVoicePlayer(streamCallbacks);
  session.muted = volume <= 0;
  // R02: synthesis is dispatched while the output device starts, not after it.
  // Early PCM waits inside the player and is scheduled once the device runs.
  const ready = player.begin(session.playbackId, volume, session.startedAt);
  void ready.catch(() => {});
  if (output.held) player.pause?.();
  void player.finished.then(() => {
    if (!output.current(session)) return;
    if (session.networkDone) output.finish(session);
    else output.fail(session, new Error("语音播放提前结束，请重试。"));
  }, error => output.fail(session, error));
  requestSentence(output, session);
  await ready;
}

export function requestSentence(output: VoiceOutput, session: PlaybackSession): void {
  if (!output.continue(session)) return;
  // B06: no paid synthesis while she is eating; resume() sends it.
  if (output.held) { session.requestDeferred = true; return; }
  let local = !!session.instrument; // I-288: made here, no host request
  try { local = standInWhenMuted(session, output.options) || local; } catch (error) { output.fail(session, error); return; }
  const requestId = session.requestId = (local ? INSTRUMENT_REQUEST_PREFIX : "") + output.id();
  session.requestHasAudio = false;
  // A reply session speaks each approved segment under its own host identity.
  if (session.reply) session.context = session.reply.contexts[session.segment];
  const context = session.context;
  if (local) { session.request = instrumentRequest(output, session, requestId); return; }
  session.request = Promise.resolve().then(() => {
    if (!output.continue(session) || session.requestId !== requestId) return;
    output.timeline(session)?.mark("request", output.now());
    return output.options.api.synthesizeSpeech(requestId, session.segments[session.segment], context);
  }).catch(error => {
    if (output.current(session) && session.requestId === requestId) output.fail(session, error);
  });
}

export function receiveSpeechEvent(output: VoiceOutput, event: VoiceOutputEvent): void {
  if (output.tones.take(event)) return;
  const session = output.active;
  if (!session || session.finishing || !isCloudTtsProvider(session.provider) || event.id !== session.requestId || !output.continue(session)) return;
  // Arrival in the renderer, before any queued processing (IPC send is not arrival).
  const timeline = output.timeline(session);
  if (event.type === "audio") timeline?.mark("firstPacket", output.now());
  if (event.type !== "error" && timeline && timeline.hostFirstAudioMs === null && Number.isFinite(event.firstAudioMs)) timeline.hostFirstAudioMs = event.firstAudioMs!;
  // The host stopped this exact request: stop now, not behind PCM still waiting for the device in the queue below
  // (Codex X-321: that PCM was scheduled when the device ran, then stopped; a cancelled reading must never start).
  if (event.type === "error" && event.cancelled) { session.requestId = null; output.stop(); return; }
  session.queue = session.queue.then(async () => {
    if (!output.continue(session) || event.id !== session.requestId) return;
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "audio") {
      if (event.data) session.requestHasAudio = true;
      if (session.segment === 0) session.firstAudioMs ??= event.firstAudioMs;
      const { firstAudioMs: _firstAudioMs, ...audio } = event;
      // More audio after an early drain: that drain was an underrun, not the segment's end.
      if (event.data) session.drainedEarly?.delete(session.segment);
      await session.player!.accept({ ...audio, id: session.playbackId,
        ...(session.segment === 0 && session.firstAudioMs !== undefined ? { firstAudioMs: session.firstAudioMs } : {}) },
      session.reply ? session.segment : 0);
      return;
    }
    if (!session.requestHasAudio || event.audioBytes <= 0) throw new Error("语音服务没有返回可播放音频。");
    session.totalBytes += event.audioBytes;
    if (session.segment === 0) session.firstAudioMs ??= event.firstAudioMs;
    // The host may acknowledge at dispatch or after stream teardown. Wait before reusing its owner slot.
    await session.request;
    if (!output.continue(session) || event.id !== session.requestId) return;
    await segmentDone(output, session);
  }).catch(error => output.fail(session, error));
}

/** I-288: one sentence of her instrument voice, made here and handed over (instrument/say-sentence.ts); then the same steps as a host "done". */
async function instrumentRequest(output: VoiceOutput, session: PlaybackSession, requestId: string): Promise<void> {
  const wanted = () => output.continue(session) && session.requestId === requestId;
  const now = output.tones.from(session.context?.replyId); if (now && session.instrument) session.instrument.tone = now; // I-312
  try { if (await saySentence(session, { wanted, now: () => output.now(), timeline: output.timeline(session), timers: output.options.timers })) await segmentDone(output, session); }
  catch (error) { if (wanted()) output.fail(session, error); }
}

/** A sentence's sound is all in (the host's "done", or her instrument voice made it): its gate, then the next sentence or the end. */
async function segmentDone(output: VoiceOutput, session: PlaybackSession): Promise<void> {
    output.face.end(); // I-286: this sentence's last vowels (the reader holds the final 160 ms back)
    if (session.reply) {
      // Both facts are in: everything this segment had already played out, so it ended at that drain.
      const drainedAt = session.drainedEarly?.get(session.segment);
      const timeline = session.timelines[session.segment];
      if (drainedAt !== undefined && timeline) {
        session.drainedEarly!.delete(session.segment);
        timeline.stalls = Math.max(0, timeline.stalls - 1);
        output.diagnostics.close(timeline, "ended", drainedAt);
        output.heard(session.reply.contexts[session.segment], 'end');
      }
      gate(output, session, session.segment, "network");
      // finishCurrent(): the kept sentence had already played out before its synthesis said "done".
      if (drainedAt !== undefined && session.reply.cutAt === session.segment) { output.stop('voice-input'); return; }
    }
    session.segment++;
    if (session.segment < session.segments.length) { requestSentence(output, session); return; }
    // A reply waits (playing what it has) until the host approves its next segment.
    if (session.reply && !session.reply.closed) { session.reply.waiting = true; return; }
    await endNetwork(output, session);
}

/** Player facts on the renderer clock; also opens the reply's next-segment gate. */
function playerMark(output: VoiceOutput, session: PlaybackSession, mark: VoicePlaybackMark): void {
  if (!output.current(session)) return;
  const at = session.startedAt + mark.atMs;
  if (mark.kind === "device") {
    const first = session.timelines[0];
    first?.mark("deviceStart", at - (mark.waitMs ?? 0)); first?.mark("deviceEnd", at);
    if (first) first.deviceColdStartMs = output.audio.lastStartMs ?? null;
    return;
  }
  const timeline = output.timeline(session, mark.tag);
  if (mark.kind === "scheduled") {
    if (timeline && timeline.time("scheduled") === undefined) {
      timeline.mark("scheduled", at);
      timeline.startLeadMs = mark.leadMs ?? null;
      timeline.baseLatencyMs = mark.baseLatencyMs ?? null;
      timeline.outputLatencyMs = mark.outputLatencyMs ?? null;
      timeline.clockLagMs = mark.clockLagMs ?? null;
      if (mark.wakeHoldMs) timeline.wakeHoldMs = mark.wakeHoldMs;
    }
    return;
  }
  if (mark.kind === "audible") {
    if (!session.preview && timeline?.time("playbackStart") === undefined) output.heard(session.reply ? session.reply.contexts[mark.tag] : session.context, 'start');
    timeline?.mark("playbackStart", at);
    const text = session.reply ? session.segments[mark.tag] : session.segments.join("");
    if (typeof text === "string") output.speechFace(session, { kind: 'start', key: output.faceKey(session, mark.tag), text, voiced: true });
  }
  else {
    // Drained: the end of this segment, or an underrun before its synthesis finished.
    const synthesized = session.reply ? !!session.reply.gates[mark.tag]?.network : session.networkDone;
    if (!synthesized) {
      if (timeline) timeline.stalls++;
      // Possibly the segment's real end; decided when its "done" arrives (or more audio does).
      if (session.reply) (session.drainedEarly ??= new Map()).set(mark.tag, at);
    }
    else if (session.reply) { output.diagnostics.close(timeline, "ended", at); output.heard(session.reply.contexts[mark.tag], 'end'); }
  }
  if (session.reply) gate(output, session, mark.tag, "heard");
  // finishCurrent(): the kept sentence has played out; audio of a later one already scheduled is never heard.
  if (mark.kind === "drained" && session.reply?.cutAt === mark.tag && session.reply.gates[mark.tag]?.network) output.stop('voice-input');
}

export async function endNetwork(output: VoiceOutput, session: PlaybackSession): Promise<void> {
  if (!output.continue(session)) return;
  session.networkDone = true;
  await session.player!.accept({ id: session.playbackId, type: "done", firstAudioMs: session.firstAudioMs ?? 0, audioBytes: session.totalBytes });
}

/** Release the next append once segment `index` has both finished synthesis and become audible. */
export function gate(output: VoiceOutput, session: PlaybackSession, index: number, fact: "network" | "heard"): void {
  const gate = session.reply?.gates[index];
  if (!gate || gate.settled || !output.current(session)) return;
  gate[fact] = true;
  if (gate.network && gate.heard) { gate.settled = true; gate.resolve(true); }
}
