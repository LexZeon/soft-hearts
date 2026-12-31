// What the voice panel says is missing for a provider (moved out of EmotionalVoice.ts, which is size-pinned). Pure.
import { uiText } from '../foundation/ui-language';
import { ttsProviderReady, type TtsConfig } from '../../shared/voice/tts';

/**
 * I-091: the note next to 「这个角色的朗读声音」. Empty when she follows the global voice or her own choice can speak; otherwise
 * it says what is missing and who reads meanwhile: her instrument when that is what stands in (`provider`, the voice playback resolved;
 * the same line as 「她的声音」, src/cards/CharacterVoiceControls.ts), else the global voice.
 */
export function ownVoiceHint(config: Pick<TtsConfig, "ownProvider" | "apiKey" | "apiHost" | "fishApiKey"> & Partial<Pick<TtsConfig, "provider">>): string {
  const own = config.ownProvider;
  if (!own || ttsProviderReady(config, own)) return "";
  if (config.provider === "instrument") return own === "fish" ? uiText("Drama 3 的 Key 还没有填：先用她自己的乐器声读（你可以在「Drama 3 语音」里填）。") : uiText("百炼的连接和 Key 还没有填：先用她自己的乐器声读（你可以在「百炼语音」里填）。");
  return own === "fish" ? uiText("还没有填 Drama 3 的 Key，先用全局的朗读声音。") : uiText("还没有填百炼的连接和 Key，先用全局的朗读声音。");
}

/** A blank host stays blank; the renderer never guesses an API region or endpoint. */
export function emotionalVoiceIssue(config: TtsConfig): string | null {
  const provider = config.ownProvider ?? config.provider;
  if (provider === "system" || provider === "instrument") return null; // I-288: her instrument voice needs nothing filled in
  if (provider === "fish") {
    if (!config.fishApiKey?.trim()) return uiText("请填写 Drama 3（Fish Audio）的 API Key；密钥由本机后端加密保存。");
    if (config.fishVoiceId && !/^[A-Za-z0-9_-]{1,128}$/u.test(config.fishVoiceId)) return uiText("声音编号只能是字母、数字、- 和 _。");
    return null;
  }
  if (!config.apiHost.trim()) return uiText("请填写百炼控制台提供的真实 HTTPS API Host。");
  try {
    const host = new URL(config.apiHost.trim());
    if (host.protocol !== "https:" || host.username || host.password || !["/", "/api/v1/services/audio/tts/SpeechSynthesizer"].includes(host.pathname) || host.search || host.hash)
      return uiText("API Host 只填写 HTTPS 主机地址，不带接口路径、凭据或查询参数。");
  } catch { return uiText("API Host 格式不正确，请从百炼控制台复制。"); }
  if (!config.region.trim()) return uiText("请注明该 Host 与 API Key 所属的同一地域。");
  if (!config.apiKey?.trim()) return uiText("请填写该地域的 API Key；密钥由本机后端加密保存。");
  if (!config.model.trim() || !config.voice.trim()) return uiText("请填写模型与音色 ID。");
  return null;
}

/**
 * Whether 「语音需要连接服务…」 has anything to say: only when the voice that would read her now is a cloud one that cannot.
 * Her instrument and the system voice need nothing, and a cloud voice that is filled in is already connected.
 */
export function needsVoiceSetup(speaking: TtsConfig): boolean {
  const provider = speaking.provider;
  return (provider === "bailian" || provider === "fish") && !ttsProviderReady(speaking, provider);
}
