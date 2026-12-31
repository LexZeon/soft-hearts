/**
 * The player's state shape, the status line made from it and the gain ramp helper. Moved out of EmotionalVoice.ts unchanged (I-288
 * batch 1) to keep that file from growing; EmotionalVoice.ts re-exports the first two, so imports elsewhere did not change.
 */
import { uiTemplate, uiText } from "../foundation/ui-language";
import { ENGLISH_SETTINGS_UI_COPY } from "../../shared/foundation/ui-copy.settings.en";
import type { SpeechStageSummary } from "../../shared/voice/speech-diagnostics";

export interface EmotionalVoicePlaybackState {
  phase: "idle" | "loading" | "playing" | "error";
  /** Host network: synthesis request dispatch to the first PCM bytes. */
  firstAudioMs?: number;
  /** Scheduling-time estimate kept for compatibility; never shown as "playback". */
  firstPlaybackMs?: number;
  /**
   * Speech request start to the audio clock reaching the first sample. Measured from the
   * device's output timestamp, unless `playbackStartEstimated` says it had to be inferred.
   */
  playbackStartMs?: number;
  /**
   * True when `playbackStartMs` is an estimate (X-088): no output timestamp, an output lag
   * capped at MAX_OUTPUT_LAG_S, or a first sample later than the timestamp (extrapolated,
   * e.g. released by a buffer's end). The status line then says "估计", never "实测".
   */
  playbackStartEstimated?: boolean;
  /** Measured: how long the audio output device took to start for this playback. */
  deviceStartMs?: number;
  /** R02: per-stage durations of this playback on the renderer clock (host network as a duration). */
  stages?: SpeechStageSummary;
  message?: string;
}

/** Compact "where did the time go" line; only measured stages appear. */
export function formatSpeechStages(stages: SpeechStageSummary | undefined): string {
  if (!stages) return "";
  const parts = [
    stages.leaseMs !== undefined ? uiTemplate`授权 ${stages.leaseMs}` : "",
    stages.prepareMs !== undefined ? uiTemplate`准备 ${stages.prepareMs}` : "",
    stages.deviceMs !== undefined ? uiTemplate`设备 ${stages.deviceMs}` : "",
    stages.requestToPacketMs !== undefined ? (stages.hostFirstAudioMs !== undefined
      ? uiTemplate`请求→首包 ${stages.requestToPacketMs}（主进程网络 ${stages.hostFirstAudioMs}）` : uiTemplate`请求→首包 ${stages.requestToPacketMs}`) : "",
    stages.packetToScheduledMs !== undefined ? uiTemplate`首包→排程 ${stages.packetToScheduledMs}` : "",
    stages.scheduledToAudibleMs !== undefined ? uiTemplate`排程→出声 ${stages.scheduledToAudibleMs}` : "",
    stages.outputLatencyMs !== undefined || stages.baseLatencyMs !== undefined
      ? uiTemplate`报告延迟 ${stages.baseLatencyMs ?? "-"}/${stages.outputLatencyMs ?? "-"}` : "",
  ].filter(Boolean);
  return parts.length ? uiTemplate`分段 ms：${parts.join(" · ")}` : "";
}

/** The settings page's line under the preview. Only measured values (no "browser estimate" of when a buffer was scheduled). */
export function playbackStatusLine(state: EmotionalVoicePlaybackState, slowDeviceMs: number): string {
  const metrics = [
    Number.isFinite(state.firstAudioMs) ? uiTemplate`首个音频包 ${Math.round(state.firstAudioMs!)} ms` : uiText("首个音频包未实测"),
    !Number.isFinite(state.playbackStartMs) ? uiText("播放延迟未实测")
      : state.playbackStartEstimated ? uiTemplate`开始出声 ${Math.round(state.playbackStartMs!)} ms（估计）`
      : uiTemplate`开始出声 ${Math.round(state.playbackStartMs!)} ms（实测）`,
    ...(Number.isFinite(state.deviceStartMs) && state.deviceStartMs! >= slowDeviceMs
      ? [uiTemplate`音频设备启动 ${Math.round(state.deviceStartMs!)} ms`] : []),
  ];
  const phase = { idle: uiText("就绪"), loading: uiText("正在合成…"), playing: uiText("流式播放中"), error: uiText("试听未完成") }[state.phase];
  const fixedMessage = state.message && (Object.hasOwn(ENGLISH_SETTINGS_UI_COPY, state.message)
    || Object.values(ENGLISH_SETTINGS_UI_COPY).includes(state.message));
  const message = state.message ? fixedMessage ? uiText(state.message) : uiText('语音输出未完成，请查看问题详情。') : phase;
  const stages = formatSpeechStages(state.stages);
  return `${message} · ${metrics.join(" · ")}${stages ? ` · ${stages}` : ""}`;
}

/** Gain automation from `points` ([value, time]); an AudioParam without automation just takes `fallback`. */
export function ramp(param: AudioParam, now: number, points: [number, number][], fallback: number): void {
  const p = param as Partial<AudioParam> & { value: number };
  try {
    if (typeof p.cancelScheduledValues === "function" && typeof p.setValueAtTime === "function" && typeof p.linearRampToValueAtTime === "function") {
      p.cancelScheduledValues(now);
      points.forEach(([value, time], index) => index === points.length - 1 && time > now ? p.linearRampToValueAtTime!(value, time) : p.setValueAtTime!(value, time));
      return;
    }
  } catch { /* Fall through to an immediate value. */ }
  p.value = fallback;
}
