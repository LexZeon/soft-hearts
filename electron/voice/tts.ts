import {
  DEFAULT_TTS_CONFIG,
  MAX_TTS_STYLE_BINDINGS,
  TTS_EMOTIONS,
  type TtsConfig,
  type TtsEmotion,
  type TtsStreamEvent,
  type TtsSynthesisResult,
} from "../../shared/voice/tts";
import { bailianCodeFailure, httpFailure, type SpeechFailure } from "../../shared/voice/speech-failure";
import type { SpeechErrorKind } from "../../shared/voice/voice-gaps-journal";
import { cleanFishActingStyle, FISH_UNREADABLE_NOTICE, fishRequestText, utf8Bytes, validFishMonthlyCap } from "../../shared/voice/fish-voice";
import { neverSent, watchedSend, refusedUnbilled } from "./fish-billing";
import type { FishCharge } from "./fish-voice-host";

export const BAILIAN_TTS_PATH = "/api/v1/services/audio/tts/SpeechSynthesizer";
export const TTS_TEXT_LIMIT = 2000;
const MAX_EVENT_CHARS = 2_000_000;
const MAX_AUDIO_BYTES = 16_000_000;
const KEY_SENTINEL = "••••••••";

/** Deliberately sanitized adapter errors are the only messages safe for renderer IPC. */
export class TtsError extends Error {
  /** Closed category for the experience journal (never the message text itself). */
  /** 2026-11-24: the same sentence was tried a second time and failed again (electron/voice/fish-retry.ts sets it). */
  retried = false;
  /** 2026-12-23: this reading is not wanted any more (her greeting, once its own gate says no): it ends as a stopped one does, no message and no failure row. */
  quiet = false;
  constructor(readonly publicMessage: string, readonly failure: SpeechFailure = "other", /** The finer closed kind for the journal's speech row (never the message). */ readonly kind?: SpeechErrorKind) {
    super(publicMessage);
    this.name = "TtsError";
  }
}

function bounded(value: unknown, fallback: string, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : fallback;
}

export function validateTtsConfig(value: unknown): TtsConfig {
  const input = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<TtsConfig> : {};
  let apiHost = bounded(input.apiHost, "", 2000);
  if (apiHost) {
    let url: URL;
    try { url = new URL(apiHost); }
    catch { throw new TtsError("请填写从百炼控制台复制的完整 HTTPS API Host。"); }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || !["/", BAILIAN_TTS_PATH].includes(url.pathname))
      throw new TtsError("百炼 API Host 必须为 HTTPS 地址或官方 SpeechSynthesizer 端点，不能包含其它路径、凭据或查询参数。");
    apiHost = url.origin;
  }
  const emotion: TtsEmotion = TTS_EMOTIONS.some(item => item.id === input.emotion)
    ? input.emotion! : DEFAULT_TTS_CONFIG.emotion;
  const identifier = (value: unknown, fallback: string) => {
    const result = bounded(value, fallback, 160);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(result))
      throw new TtsError("百炼模型或音色 ID 格式不正确。");
    return result;
  };
  const styleBindings: NonNullable<TtsConfig["styleBindings"]> = [];
  if (Array.isArray(input.styleBindings)) for (const raw of input.styleBindings.slice(0, MAX_TTS_STYLE_BINDINGS)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const characterId = bounded(raw.characterId, "", 160), modelPath = bounded(raw.modelPath, "", 2000);
    if (!characterId || !modelPath) continue;
    // I-070 step 2: the character's own Drama 3 voice id and acting style ride along only when present (an unusable id is dropped).
    const ownFishVoice = typeof raw.fishVoiceId === "string" && (raw.fishVoiceId === "" || FISH_VOICE_ID.test(raw.fishVoiceId)) ? raw.fishVoiceId : undefined;
    const removed = typeof raw.fishVoiceRemoved === "string" && FISH_VOICE_ID.test(raw.fishVoiceRemoved) ? raw.fishVoiceRemoved : ""; // 2026-12-22: kept for 「撤回」
    const ownActing = typeof raw.fishActingStyle === "string" ? cleanFishActingStyle(raw.fishActingStyle) : "";
    styleBindings.push({
      characterId, modelPath,
      voice: identifier(raw.voice, DEFAULT_TTS_CONFIG.voice),
      instruction: bounded(raw.instruction, "", 1000),
      emotion: TTS_EMOTIONS.some(item => item.id === raw.emotion) ? raw.emotion : "custom",
      rate: typeof raw.rate === "number" && Number.isFinite(raw.rate) ? Math.min(2, Math.max(0.5, raw.rate)) : 1,
      ...(raw.provider === "instrument" || raw.provider === "system" || raw.provider === "bailian" || raw.provider === "fish" ? { provider: raw.provider } : {}),
      ...(ownFishVoice === undefined ? {} : { fishVoiceId: ownFishVoice }),
      ...(removed ? { fishVoiceRemoved: removed } : {}),
      ...(ownActing ? { fishActingStyle: ownActing } : {}),
    });
  }
  const fishVoiceId = bounded(input.fishVoiceId, "", 200);
  if (fishVoiceId && !FISH_VOICE_ID.test(fishVoiceId)) throw new TtsError("Drama 3 的声音编号只能是字母、数字、- 和 _，最多 128 个字符。");
  const fishActingStyle = cleanFishActingStyle(input.fishActingStyle);
  return {
    // I-070: a paid voice is only ever the user's own pick. I-288: the system voice only when it is chosen; anything unknown is the free
    // instrument voice (the default since 2026-12-11).
    provider: input.provider === "bailian" || input.provider === "fish" || input.provider === "system" ? input.provider : "instrument",
    apiHost,
    region: bounded(input.region, "", 80),
    model: identifier(input.model, DEFAULT_TTS_CONFIG.model),
    voice: identifier(input.voice, DEFAULT_TTS_CONFIG.voice),
    instruction: bounded(input.instruction, DEFAULT_TTS_CONFIG.instruction, 1000),
    emotion,
    rate: typeof input.rate === "number" && Number.isFinite(input.rate)
      ? Math.min(2, Math.max(0.5, input.rate)) : 1,
    apiKey: bounded(input.apiKey, "", 2000),
    introduced: input.introduced === true,
    ...(input.instrumentIntroduced === true ? { instrumentIntroduced: true } : {}),
    styleBindings,
    // An absent field means "not sent", never "clear": it resolves to the saved key (resolveTtsKey). Only an explicit
    // empty string (the 「清除已存 Key」 button) clears it.
    fishApiKey: input.fishApiKey === undefined ? KEY_SENTINEL : bounded(input.fishApiKey, "", 2000),
    fishVoiceId,
    fishMonthlyCapUsd: validFishMonthlyCap(input.fishMonthlyCapUsd),
    ...(fishActingStyle ? { fishActingStyle } : {}),
    ...(input.paidKeyFilled === true ? { paidKeyFilled: true } : {}), // last: where resolveTtsKey adds it
  };
}
const FISH_VOICE_ID = /^[A-Za-z0-9_-]{1,128}$/u;

/**
 * A redacted key can be reused only with the same explicit API Host and region. The Drama 3 key has one fixed endpoint, so
 * its redacted (or absent) value always keeps the saved key: an empty password box never wipes it.
 */
export function resolveTtsKey(next: TtsConfig, previous?: TtsConfig): TtsConfig {
  const fishApiKey = next.fishApiKey === KEY_SENTINEL || next.fishApiKey === undefined ? previous?.fishApiKey ?? "" : next.fishApiKey;
  const withFish = fishApiKey === KEY_SENTINEL ? { ...next, fishApiKey: "" } : { ...next, fishApiKey };
  const resolved = next.apiKey !== KEY_SENTINEL ? withFish : { ...withFish, apiKey: next.apiHost === previous?.apiHost && next.region === previous.region ? previous.apiKey : "" };
  // 2026-12-30: that a paid key was ever there outlives the key (who never had one is told about it once, in plain words). Noted only when the
  // last key goes: while there is one the key itself says so, and no other save (nor the undo of one) may leave a mark behind.
  const keyed = (tts?: TtsConfig) => !!(tts?.apiKey || tts?.fishApiKey);
  return previous?.paidKeyFilled || (keyed(previous) && !keyed(resolved)) ? { ...resolved, paidKeyFilled: true } : resolved;
}

export function ttsInstruction(config: Pick<TtsConfig, "instruction" | "emotion">): string {
  if (config.emotion === "custom") return config.instruction;
  return TTS_EMOTIONS.find(item => item.id === config.emotion)?.instruction ?? config.instruction;
}

interface TtsDependencies {
  fetch?: typeof fetch;
  /** Monotonic milliseconds, injected only by tests. */
  now?: () => number;
  timeoutMs?: number;
}

/** Native HTTP SSE adapter. It never follows returned audio URLs, writes audio, or exposes a key. */
export async function synthesizeBailianSpeech(
  value: TtsConfig,
  text: string,
  signal: AbortSignal,
  emit: (event: TtsStreamEvent) => void | Promise<void>,
  dependencies: TtsDependencies = {},
): Promise<TtsSynthesisResult> {
  const config = validateTtsConfig(value);
  if (config.provider !== "bailian") throw new TtsError("当前未选择百炼情感语音。");
  if (!config.apiHost) throw new TtsError("请先填写同地域百炼控制台提供的真实 API Host。");
  if (!config.apiKey || config.apiKey === KEY_SENTINEL) throw new TtsError("请先填写该地域的百炼 API Key。", "auth");
  if (typeof text !== "string" || !text.trim() || text.length > TTS_TEXT_LIMIT)
    throw new TtsError(`语音文字须为 1–${TTS_TEXT_LIMIT} 个字符。`);
  signal.throwIfAborted();
  const now = dependencies.now ?? (() => performance.now());
  const started = now();
  const timeout = AbortSignal.timeout(dependencies.timeoutMs ?? 120000);
  const combined = AbortSignal.any([signal, timeout]);
  const failTransport = (): Error => {
    signal.throwIfAborted();
    return timeout.aborted ? new TtsError("百炼语音响应超时，请稍后重试。", "timeout")
      : new TtsError("无法连接百炼语音，请检查 API Host、地域、网络和代理设置。", "network");
  };
  let response: Response;
  try {
    response = await (dependencies.fetch ?? fetch)(config.apiHost + BAILIAN_TTS_PATH, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "X-DashScope-SSE": "enable" },
      body: JSON.stringify({ model: config.model, input: { text: text.trim(), voice: config.voice, format: "pcm", sample_rate: 24000, ...(ttsInstruction(config) ? { instruction: ttsInstruction(config) } : {}), rate: config.rate } }),
      redirect: "error",
      signal: combined,
    });
  } catch { throw failTransport(); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new TtsError(`百炼语音返回 HTTP ${response.status}，请核对同地域 API Key、Host、模型与音色权限。`, httpFailure(response.status));
  }
  if (!response.headers.get("content-type")?.toLowerCase().includes("text/event-stream") || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new TtsError("百炼语音没有返回 SSE 音频流，请核对原生 SpeechSynthesizer API Host。", "service");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", dataLines: string[] = [], dataChars = 0;
  let audioBytes = 0, firstAudioMs: number | null = null, stopped = false;
  let requestId: string | undefined;
  const processData = async (data: string) => {
    combined.throwIfAborted();
    if (data === "[DONE]") { stopped = true; return; }
    let event: Record<string, unknown>;
    try { event = JSON.parse(data); }
    catch { throw new TtsError("百炼语音返回了无效 SSE 数据。", "service"); }
    if (!event || typeof event !== "object" || Array.isArray(event)) throw new TtsError("百炼语音事件格式不正确。", "service");
    if (typeof event.code === "string" && event.code && event.code !== "200") {
      // Only a refused key or permission is worded as one: the control window goes by these words (src/voice/refused-key-line.ts).
      const kind = bailianCodeFailure(event.code);
      throw new TtsError(kind === "auth" ? "百炼语音拒绝了请求，请检查地域、Key、模型和音色权限。"
        : "百炼语音这次没接受请求，请稍后再试；一直这样就核对余额、模型和音色。", kind);
    }
    if (typeof event.request_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(event.request_id)) requestId = event.request_id;
    const output = event.output as { audio?: { data?: unknown }; finish_reason?: unknown } | undefined;
    const dataValue = output?.audio?.data;
    if (dataValue !== undefined && dataValue !== null && dataValue !== "") {
      if (typeof dataValue !== "string" || dataValue.length > MAX_EVENT_CHARS
        || dataValue.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(dataValue))
        throw new TtsError("百炼语音返回了无效音频数据。", "service");
      const bytes = Buffer.from(dataValue, "base64");
      if (bytes.toString("base64") !== dataValue) throw new TtsError("百炼语音返回了无效音频数据。", "service");
      if (bytes.length) {
        if (audioBytes === 0 && bytes.length >= 4 && bytes.subarray(0, 4).toString("ascii") === "RIFF")
          throw new TtsError("百炼语音返回了 WAV，而当前请求需要原始 PCM。", "service");
        audioBytes += bytes.length;
        if (audioBytes > MAX_AUDIO_BYTES) throw new TtsError("百炼语音流超过本机播放大小限制。", "service");
        const first = firstAudioMs === null;
        if (first) firstAudioMs = Math.max(0, now() - started);
        await emit({ type: "audio", data: dataValue, format: "pcm_s16le", sampleRate: 24000, channels: 1, ...(first ? { firstAudioMs: firstAudioMs! } : {}) });
        combined.throwIfAborted();
      }
    }
    if (output?.finish_reason === "stop") stopped = true;
    else if (typeof output?.finish_reason === "string" && !["", "null"].includes(output.finish_reason))
      throw new TtsError("百炼语音未正常完成，请重试或缩短文字。", "service");
  };
  const line = async (value: string) => {
    if (value.endsWith("\r")) value = value.slice(0, -1);
    if (!value) {
      if (dataLines.length) await processData(dataLines.join("\n"));
      dataLines = []; dataChars = 0;
    } else if (value.startsWith("data:")) {
      const data = value.slice(5).replace(/^ /, "");
      dataChars += data.length;
      if (dataChars > MAX_EVENT_CHARS) throw new TtsError("百炼语音事件过大。", "service");
      dataLines.push(data);
    }
  };
  try {
    while (!stopped) {
      let value: ReadableStreamReadResult<Uint8Array>;
      try { value = await reader.read(); }
      catch { throw failTransport(); }
      combined.throwIfAborted();
      if (value.done) {
        buffer += decoder.decode();
        if (buffer) await line(buffer);
        await line("");
        break;
      }
      buffer += decoder.decode(value.value, { stream: true });
      if (buffer.length > MAX_EVENT_CHARS * 2) throw new TtsError("百炼语音事件过大。", "service");
      let end: number;
      while (!stopped && (end = buffer.indexOf("\n")) !== -1) {
        await line(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      }
    }
    combined.throwIfAborted();
    if (!stopped) throw new TtsError("百炼语音连接提前结束，请重试。", "network");
    if (firstAudioMs === null || audioBytes < 2 || audioBytes % 2)
      throw new TtsError("百炼语音未返回完整的 16-bit PCM 音频，请核对模型与音色。", "service");
    const result: TtsSynthesisResult = { firstAudioMs, audioBytes, ...(requestId ? { requestId } : {}) };
    await emit({ type: "done", ...result });
    return result;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}


// --- I-070 Drama 3 (Fish Audio) ----------------------------------------------------------------------------------------

/** The one fixed endpoint; the key is never sent anywhere else and redirects are refused. */
export const FISH_TTS_URL = "https://api.fish.audio/v1/tts";
/** Without this exact header Fish quietly answers with a different model (measured 2026-11-10). */
export const FISH_TTS_MODEL = "drama-3";

export interface FishSpeechOptions {
  /** The reply's frozen mood (shared/voice/fish-voice.ts); absent = a natural everyday direction. */
  mood?: unknown;
  /**
   * The request is about to leave, with the UTF-8 bytes it would bill: counted now (electron/voice/fish-billing.ts). It leaves once the
   * count is written; what certainly was not charged is taken back, everything else stays.
   */
  charge?(bytes: number): FishCharge | null;
}

/** Plain words for every way a Drama 3 request can fail; only these reach a window. */
function fishHttpError(status: number): TtsError {
  if (status === 401 || status === 403)
    return new TtsError("Drama 3 的 API Key 不对或已经失效，请到 fish.audio 的「API 密钥」页重新复制，填进朗读设置。", "auth");
  if (status === 402) return new TtsError("Fish Audio 的余额不够了，请到 fish.audio 的「API 账单」页充值。", "quota");
  if (status === 429) return new TtsError("Drama 3 同时收到的请求太多，请稍后再试。", "quota");
  if (status === 400 || status === 404 || status === 422)
    return new TtsError(`Drama 3 没接受这次请求（HTTP ${status}），请核对声音编号。`, httpFailure(status));
  return new TtsError(`Drama 3 暂时出错了（HTTP ${status}），请稍后再试。`, httpFailure(status), status >= 500 ? "http-5xx" : "http-4xx");
}

/**
 * Native HTTP adapter for Drama 3, the same shape as synthesizeBailianSpeech: one sentence per request, raw 16-bit mono PCM
 * at 24 kHz streamed while it is generated (`latency: balanced`, first sound ~0.1 s), cancellable, first-audio time and byte
 * count measured. The acting direction is added here, in the request only (never shown, never in history). It never follows a
 * redirect, writes audio or exposes the key.
 */
export async function synthesizeFishSpeech(
  value: TtsConfig,
  text: string,
  signal: AbortSignal,
  emit: (event: TtsStreamEvent) => void | Promise<void>,
  options: FishSpeechOptions = {},
  dependencies: TtsDependencies = {},
): Promise<TtsSynthesisResult> {
  const config = validateTtsConfig(value);
  if (config.provider !== "fish") throw new TtsError("当前没有选择 Drama 3 语音。");
  if (!config.fishApiKey || config.fishApiKey === KEY_SENTINEL) throw new TtsError("请先在朗读设置里填 Drama 3（Fish Audio）的 API Key。", "auth");
  if (typeof text !== "string" || !text.trim() || text.length > TTS_TEXT_LIMIT)
    throw new TtsError(`语音文字须为 1–${TTS_TEXT_LIMIT} 个字符。`);
  // A label, a zero-width space or a line break pasted with the key: no header can carry it, so fetch would fail before sending anything and
  // the sentence would be counted (and tried again) as if its answer had been lost. Refused here as a wrong key, before any money is counted.
  if (!/^[\x20-\x7e]+$/u.test(config.fishApiKey)) throw fishHttpError(401);
  signal.throwIfAborted();
  const spoken = fishRequestText(options.mood, text, config.fishActingStyle);
  const charge = options.charge?.(utf8Bytes(spoken));
  if (charge) {
    await charge.written;
    if (signal.aborted) { charge.refund(); signal.throwIfAborted(); }
    if (charge.unkept()) { charge.refund(); throw new TtsError(`${FISH_UNREADABLE_NOTICE}。`, "quota"); }
  }
  const now = dependencies.now ?? (() => performance.now());
  const started = now();
  const timeout = AbortSignal.timeout(dependencies.timeoutMs ?? 120000);
  const combined = AbortSignal.any([signal, timeout]);
  const failTransport = (): Error => {
    signal.throwIfAborted();
    return timeout.aborted ? new TtsError("Drama 3 响应超时，请稍后再试。", "timeout", "timeout")
      : new TtsError("连不上 Fish Audio，请检查网络和代理设置。", "network", "network");
  };
  let response: Response;
  const departure = watchedSend();
  try {
    response = await departure.send(() => (dependencies.fetch ?? fetch)(FISH_TTS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.fishApiKey}`, "Content-Type": "application/json", model: FISH_TTS_MODEL },
      body: JSON.stringify({
        text: spoken,
        ...(config.fishVoiceId ? { reference_id: config.fishVoiceId } : {}),
        format: "pcm", sample_rate: 24000, latency: "balanced", temperature: 0.6, top_p: 0.7,
        prosody: { speed: config.rate },
      }),
      redirect: "error",
      signal: combined,
    }));
  } catch (error) {
    // Stopped, timed out or cut off after sending, or nobody can say: it stays. Certainly not out of this computer: taken back.
    if (neverSent(error) || departure.neverLeft()) charge?.refund(); else charge?.settle();
    throw failTransport();
  }
  // Before anything else waits: a refusal is taken back, every other answer keeps the count (a stop from here on is still charged).
  if (refusedUnbilled(response.status)) charge?.refund(); else charge?.settle();
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw fishHttpError(response.status);
  }
  const type = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!response.body || type.includes("json") || type.startsWith("text/")) {
    await response.body?.cancel().catch(() => {});
    throw new TtsError("Drama 3 没有返回音频流，请稍后再试。", "service", "no-audio");
  }

  const reader = response.body.getReader();
  let audioBytes = 0, firstAudioMs: number | null = null;
  // 16-bit samples can be split across network chunks: an odd byte waits for the next chunk.
  let carry: Uint8Array | null = null;
  try {
    for (;;) {
      let value: ReadableStreamReadResult<Uint8Array>;
      try { value = await reader.read(); }
      catch { throw failTransport(); }
      combined.throwIfAborted();
      if (value.done) break;
      let bytes: Uint8Array = value.value;
      if (!bytes?.length) continue;
      if (carry) { const joined = new Uint8Array(carry.length + bytes.length); joined.set(carry); joined.set(bytes, carry.length); bytes = joined; carry = null; }
      if (audioBytes === 0 && bytes.length >= 4 && Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "RIFF")
        throw new TtsError("Drama 3 返回了 WAV，而这里需要原始 PCM。", "service");
      const even = bytes.length - (bytes.length % 2);
      if (even < bytes.length) carry = bytes.slice(even);
      if (!even) continue;
      audioBytes += even;
      if (audioBytes > MAX_AUDIO_BYTES) throw new TtsError("Drama 3 的音频超过了本机播放大小限制。", "service");
      const first = firstAudioMs === null;
      if (first) firstAudioMs = Math.max(0, now() - started);
      await emit({ type: "audio", data: Buffer.from(bytes.buffer, bytes.byteOffset, even).toString("base64"), format: "pcm_s16le",
        sampleRate: 24000, channels: 1, ...(first ? { firstAudioMs: firstAudioMs! } : {}) });
      combined.throwIfAborted();
    }
    combined.throwIfAborted();
    // A lone trailing byte is half a sample: everything before it has played, so it is dropped rather than failing the sentence.
    if (firstAudioMs === null || audioBytes < 2)
      throw new TtsError("Drama 3 没有返回音频，请核对声音编号后再试。", "service", "no-audio");
    const result: TtsSynthesisResult = { firstAudioMs, audioBytes };
    await emit({ type: "done", ...result });
    return result;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** The spending limit as configured (for callers outside validation). */
export const fishMonthlyCapOf = (config: Pick<TtsConfig, "fishMonthlyCapUsd">): number => validFishMonthlyCap(config.fishMonthlyCapUsd);
