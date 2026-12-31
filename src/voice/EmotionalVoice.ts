import { currentUiLanguage, uiText, uiTemplate } from '../foundation/ui-language';
import { planNoticeText } from "../../shared/voice/plan-notice";
import { attachUnsavedSign, type UnsavedSign } from '../foundation/unsaved-sign';
import { DEFAULT_TTS_CONFIG, TTS_EMOTIONS, ttsProviderReady, type TtsConfig, type TtsProvider, type TtsStreamEvent } from "../../shared/voice/tts";
import { SharedAudioOutput, defaultAudioTimers, type AudioOutputLease, type AudioOutputTimers, type OutputInterruption } from "./audio-output";
import { formatSpeechStages, playbackStatusLine, ramp, type EmotionalVoicePlaybackState } from "./playback-state";
export { formatSpeechStages, type EmotionalVoicePlaybackState };
import { MAX_OUTPUT_LAG_S, outputClock, outputStamp } from "./playback-clock";
export { MAX_OUTPUT_LAG_S };
import { LEVEL_STEP_MS, type VoicePlaybackEvent, type VoicePlaybackLevels, type VoicePlaybackMark } from "./playback-marks";
export { LEVEL_STEP_MS, type VoicePlaybackEvent, type VoicePlaybackLevels, type VoicePlaybackMark };
import { rmsLevels } from "./speech-face/timing";
import type { ReadyVowels } from "./face-timeline";
import { LoudnessFollower } from "./loudness/follower";
import type { StreamingVoiceOptions } from "./player-options";
import { StandingClock } from "./standing-clock";
import { auditionOrder } from "./audition-order";
import { waitOutReply, type ReplyBusyPort } from "./audition-wait-reply";
import { auditionButtonLabel } from "./audition-label";
import { emotionalVoiceIssue } from "./voice-setup-issue";
import { ownVoiceHint } from "./voice-setup-issue";
import { wantedProvider } from "../../shared/voice/character-voice-resolver";
import type { CharacterVoice } from "../../shared/foundation/character-voice";
import { attachBoundVoiceNote } from "../foundation/bound-voice-note";
import type { BoundVoiceReading } from "../../shared/foundation/bound-voice-reading";
import {
  DEFAULT_FISH_MONTHLY_CAP_USD, FISH_ACTING_STYLE_MAX, FISH_MONTHLY_CAP_MAX_USD, FISH_NO_MONTHLY_CAP, cleanFishActingStyle, fishBudgetExhausted, fishViewIsPast, formatUsd, validFishMonthlyCap,
  type FishBudgetView,
} from "../../shared/voice/fish-voice";

/** Device starts at or above this are shown in the status line as the likely delay. */
export const SLOW_DEVICE_START_MS = 300;
/** Bounded jitter buffer: the first PCM chunk starts this far after the audio clock. */
export const PLAYBACK_START_LEAD_S = 0.1;
/** After a mid-stream underrun, resume with a shorter lead. */
const PLAYBACK_RESUME_LEAD_S = 0.03;
/** Poll interval while waiting for the audio clock to reach a scheduled sample. */
const AUDIBLE_POLL_MS = 40;
/** B06 feed pause: gain fade before the scheduled PCM is stopped (and after it restarts), so the cut never clicks. */
export const PAUSE_FADE_S = 0.04;

import { EMOTIONAL_VOICE_INTRO, FISH_ACTING_HINT, FISH_CAP_HINT, FISH_VOICE_INTRO } from "./emotional-voice-text";
export { EMOTIONAL_VOICE_INTRO, FISH_ACTING_HINT, FISH_VOICE_INTRO };
export const EMOTIONAL_VOICE_PREVIEW = "你好，我会在这里陪你，先把手边的事情慢慢做好。";
export const BAILIAN_VOICE_CHOICES = [
  { id: "longanlingxin_v3.1", label: "龙安灵心 · 默认" },
  { id: "longanhuan_v3.1", label: "龙安欢" },
  { id: "longanfengyue_v3.1", label: "龙安风悦" },
  { id: "xunanchuan_v3.1", label: "许南川" },
] as const;

export { ownVoiceHint, emotionalVoiceIssue } from "./voice-setup-issue";


function canonicalHost(value: string): string {
  try { const host = new URL(value.trim()); return host.origin; } catch { return value.trim(); }
}

interface EmotionalVoiceOptions {
  getConfig(): TtsConfig;
  /** Her own card's voice, even when its provider equals the default (ownProvider hides that case); none: she follows the default. */
  getOwnCardVoice?(): CharacterVoice | undefined;
  /** The voice that will really speak once this draft is saved (same resolution as playback); the audition label names it. */
  getAuditionProvider?(draft: TtsConfig): TtsProvider;
  /** The Drama 3 voice id her model binding supplies while her card names none (shared/voice/bound-voice-in-use.ts); none when her own id reads. */
  getBoundVoice?(): BoundVoiceReading | undefined;
  onChange(config: TtsConfig): Promise<void>;
  onPreview(text: string): Promise<void>;
  onCharacterPreview?(text: string): Promise<void>;
  onStop(): void | Promise<void>;
  /** T-1679: whether a reply is being read, so an audition that waited for its save lets a reply that began meanwhile finish first. */
  replyBusy?: ReplyBusyPort;
  onError(message: string): void;
  onFirstUse?(message: string): void;
  /** Whether the voice reading her now still has to be connected; absent: yes. */
  needsSetup?(): boolean;
  getContextLabel?(): string;
  getContextKey?(): string;
  onOpenConsole?(): void | Promise<void>;
  onOpenGuide?(): void | Promise<void>;
  /** I-162 step 2: takes the user to 「她的声音」 on the character page. */
  onOpenHerVoice?(): void | Promise<void>;
  /** I-070 Drama 3: this month's spending as the host last reported it (null until known). */
  getFishBudget?(): FishBudgetView | null;
  /** The two fixed fish.audio pages: API keys, API billing. */
  onOpenFishKeys?(): void | Promise<void>;
  onOpenFishBilling?(): void | Promise<void>;
}
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] => {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  if (className) result.className = className;
  return result;
};

/** Explicit save and preview keep draft secrets confined to the password field until submission. */
export class EmotionalVoiceControls {
  private readonly provider = node("select");
  // I-162 step 2: her own voice moved to the character page (「她的声音」); here only the note about it and the button that goes there.
  private readonly ownHint = node("p", "", "hint");
  private readonly herVoice = node("button", uiText("去她的声音设置"), "subtle");
  private readonly host = node("input");
  private readonly region = node("input");
  private readonly model = node("input");
  private readonly voice = node("input");
  private readonly key = node("input");
  private readonly emotion = node("select");
  private readonly instruction = node("textarea");
  private readonly rate = node("input");
  private readonly rateValue = node("output");
  private readonly previewText = node("textarea");
  private readonly intro = node("div", "", "emotional-voice-intro");
  private readonly cloud = node("div", "", "emotional-voice-cloud");
  private readonly status = node("p", uiText("尚未试听 · 首音延迟未实测"), "emotional-voice-status");
  private readonly contextLabel = node("p", "", "emotional-voice-context");
  private readonly save = node("button", uiText("保存语音配置"), "subtle");
  private readonly preview = node("button", uiText("试听"), "primary");
  private readonly panelPreview = node('button', uiText('仅试听面板风格'), 'subtle');
  private readonly stop = node("button", uiText("停止试听"), "subtle");
  private readonly clearKey = node("button", uiText("清除已存 Key"), "subtle");
  // I-070 Drama 3 (Fish Audio): its own key, fixed voice and monthly limit; the rate slider is shared.
  private readonly fish = node("div", "", "emotional-voice-cloud emotional-voice-fish");
  private readonly fishKey = node("input");
  private readonly fishVoice = node("input");
  private boundNote!: ReturnType<typeof attachBoundVoiceNote>;
  private readonly fishActing = node("textarea");
  private readonly fishCap = node("input");
  private readonly fishUsage = node("p", "", "hint");
  private readonly clearFishKey = node("button", uiText("清除已存 Key"), "subtle");
  /** The one rate slider, shown under Bailian's or Drama 3's fields. */
  private readonly speed = node("div", "", "emotional-voice-speed");
  private busy = false;
  private disposed = false;
  private previewGeneration = 0;
  private dirty = false;
  private sign: UnsavedSign | null = null; // the unsaved sign at the changed rows and a pointer to 「保存语音配置」
  private readonly touched = new Set<HTMLElement>();
  private contextKey = "";
  private customInstruction = DEFAULT_TTS_CONFIG.instruction;
  private playback: EmotionalVoicePlaybackState = { phase: "idle" };

  constructor(private readonly container: HTMLElement, private readonly options: EmotionalVoiceOptions) {
    this.render();
    this.refresh();
    if (!options.getConfig().introduced && (options.needsSetup?.() ?? true)) options.onFirstUse?.(uiText(EMOTIONAL_VOICE_INTRO));
  }

  refresh(): void {
    if (this.disposed) return;
    const config = this.options.getConfig();
    const contextKey = this.options.getContextKey?.() ?? this.options.getContextLabel?.() ?? "";
    if (contextKey !== this.contextKey) { this.contextKey = contextKey; this.setDirty(false); }
    this.contextLabel.textContent = this.options.getContextLabel?.() ?? uiText("当前角色 / 当前模型的语音风格");
    this.intro.hidden = config.introduced === true;
    if (this.dirty) { this.applyAvailability(); return; }
    this.provider.value = config.provider;
    this.host.value = config.apiHost;
    this.region.value = config.region;
    this.model.value = config.model;
    this.voice.value = config.voice;
    this.emotion.value = config.emotion;
    this.customInstruction = config.instruction;
    this.instruction.value = config.emotion === "custom" ? config.instruction
      : TTS_EMOTIONS.find(item => item.id === config.emotion)?.instruction ?? config.instruction;
    this.rate.value = String(config.rate);
    this.key.value = "";
    this.key.placeholder = config.apiKey ? uiText("已加密保存；留空保留，下面可清除") : uiText("填写此地域的 API Key");
    this.fishKey.value = "";
    this.fishKey.placeholder = config.fishApiKey ? uiText("已加密保存；留空保留，下面可清除") : uiText("从 fish.audio 的「API 密钥」页复制");
    this.fishVoice.value = config.fishVoiceId ?? ""; this.boundNote?.update();
    this.fishActing.value = config.fishActingStyle ?? "";
    this.fishCap.value = String(validFishMonthlyCap(config.fishMonthlyCapUsd));
    this.intro.hidden = config.introduced === true;
    this.refreshBudget();
    this.applyAvailability();
  }

  /** The "this month" line under Drama 3: spent so far, the limit, and whether she has switched to the system voice. */
  refreshBudget(): void {
    if (this.disposed) return;
    this.boundNote?.update(); // T-1907: the bound-voice note says what the usage, month and limit say
    const view = this.options.getFishBudget?.() ?? null;
    const cap = validFishMonthlyCap(this.fishCap.value === "" ? this.options.getConfig().fishMonthlyCapUsd : Number(this.fishCap.value));
    const capText = cap === FISH_NO_MONTHLY_CAP ? uiText("不设") : formatUsd(cap * 1_000_000);
    if (!view) { this.fishUsage.textContent = uiTemplate`本月用量还没读到 · 每月上限 ${capText}`; return; }
    this.preview.textContent = auditionButtonLabel(this.auditionProvider());
    const spent = fishViewIsPast(view, new Date()) ? { ...view, bytes: 0, spentMicroUsd: 0 } : view;
    const line = uiTemplate`本月约花了 ${formatUsd(spent.spentMicroUsd)}（${spent.bytes} 字节）· 每月上限 ${capText}`;
    const stopped = fishBudgetExhausted(view, cap, new Date());
    const why = view.unreadable ? uiText(stopped ? "花费记录读写不了，设了上限，先用她自己的乐器声" : "花费记录读写不了，这里的数可能不全")
      : stopped ? uiText("已到上限，本月先用她自己的乐器声") : "";
    this.fishUsage.textContent = why ? `${line} · ${why}` : line;
  }

  setPlaybackState(state: EmotionalVoicePlaybackState): void {
    if (this.disposed) return;
    this.playback = { ...state };
    this.status.dataset.phase = state.phase;
    // Only measured values: the old "browser estimate" was computed when a buffer
    // was scheduled and could not see a stalled or slow-starting output device.
    this.status.textContent = playbackStatusLine(state, SLOW_DEVICE_START_MS);
    this.applyAvailability();
  }

  dispose(): void { this.previewGeneration++; this.disposed = true; this.sign?.dispose(); this.container.replaceChildren(); }

  private setDirty(value: boolean, input?: HTMLElement): void {
    this.dirty = value;
    if (!value) this.touched.clear(); else if (input?.parentElement) this.touched.add(input.parentElement);
    this.sign?.update(value, [...this.touched]);
    // DeepSeek c604 finding 8: the label is resolved from the form as the save will apply it, so any edit (a key, a voice id, a host) can change it.
    if (value) this.preview.textContent = auditionButtonLabel(this.auditionProvider());
  }

  private render(): void {
    const section = node("section", "", "settings-section emotional-voice");
    section.setAttribute("aria-label", uiText("语音输出方案"));
    section.append(node("h3", uiText("语音输出方案")));
    section.append(node('p', uiText('支持的百炼模型会结合当前角色性格与心情。「保存并试听」走同一条后端风格链；仅试听面板风格可单独比较常态设置。系统语音不支持角色或情绪指令。'), 'muted'));
    const introText = node("p", uiText(EMOTIONAL_VOICE_INTRO));
    const configure = node("button", uiText("查看百炼配置"), "subtle");
    const dismiss = node("button", uiText("先用当前方案"), "subtle");
    configure.type = dismiss.type = "button";
    configure.onclick = () => { this.setDirty(true, this.provider); this.provider.value = "bailian"; this.applyAvailability(); this.host.focus(); };
    dismiss.onclick = () => void this.commit({ ...this.options.getConfig(), introduced: true });
    this.intro.id = "tts-introduction";
    this.intro.append(introText, configure, dismiss);
    section.append(this.intro);
    this.provider.id = "tts-provider";
    for (const [value, label] of [["instrument", uiText("她自己的乐器声（免费）")], ["system", uiText("系统语音 · 原方案")], ["bailian", uiText("阿里百炼 · 情感更丰富（需 API Key）")],
      ["fish", uiText("Drama 3（Fish Audio，付费）")]]) {
      const option = node("option", label); option.value = value; this.provider.append(option);
    }
    this.provider.onchange = () => { this.setDirty(true, this.provider); this.applyAvailability(); };
    section.append(this.field(uiText("新角色的默认声音"), this.provider),
      node("p", uiText("这里选的是新建角色（和还没有自己声音的角色）用的声音服务商；已有角色各用自己卡上的声音，改这里不会让她们的声音变。每个角色自己的声音在「角色」页的「她的声音」里设。"), "hint"), this.ownHint);
    this.herVoice.id = "tts-her-voice"; this.herVoice.type = "button"; this.herVoice.hidden = !this.options.onOpenHerVoice;
    this.herVoice.onclick = () => { void Promise.resolve().then(() => this.options.onOpenHerVoice?.()).catch(error => this.options.onError(String(error))); };
    section.append(this.herVoice);
    const inputs = [[this.host, "tts-api-host", uiText("API Host（从同地域控制台复制）")],
      [this.region, "tts-region", uiText("地域（与 Key 和 Host 相同）")],
      [this.model, "tts-model", uiText("模型 ID")], [this.voice, "tts-voice", uiText("音色 ID")],
      [this.key, "tts-api-key", "API Key"]] as const;
    for (const [input, id, label] of inputs) {
      input.id = id; input.type = input === this.key ? "password" : "text";
      input.autocomplete = "off"; input.spellcheck = false; input.maxLength = input === this.key ? 2000 : 2000;
      input.oninput = () => { this.setDirty(true, input); };
      this.cloud.append(this.field(label, input));
    }
    this.host.placeholder = uiText("只填控制台真实 HTTPS 主机，不填写接口路径");
    this.region.placeholder = uiText("例如 cn-beijing / ap-southeast-1");
    const voiceOptions = node("datalist"); voiceOptions.id = "tts-voice-options";
    for (const choice of BAILIAN_VOICE_CHOICES) {
      const option = node("option", uiText(choice.label)); option.value = choice.id; voiceOptions.append(option);
    }
    this.voice.setAttribute("list", voiceOptions.id);
    this.cloud.append(voiceOptions, node("p", uiText("内置音色候选适用北京 / 新加坡；其它音色需以所选地域控制台为准。"), "hint"));
    const links = node("div", "", "emotional-voice-actions");
    for (const [id, label, open] of [["tts-open-console", uiText("百炼控制台"), this.options.onOpenConsole], ["tts-open-guide", uiText("查看开通说明"), this.options.onOpenGuide]] as const) {
      const button = node("button", label, "subtle"); button.id = id; button.type = "button"; button.disabled = !open;
      button.onclick = () => { if (open) void Promise.resolve().then(() => open()).catch(error => this.options.onError(String(error))); };
      links.append(button);
    }
    this.cloud.append(links, node("p", uiText("Host、地域与 Key 属于本机连接；下面的音色、情绪和指令属于当前角色与模型。"), "hint"), this.contextLabel);
    this.clearKey.id = "tts-clear-key"; this.clearKey.type = "button";
    this.clearKey.onclick = () => void this.commit({ ...this.options.getConfig(), apiKey: "" });
    this.cloud.append(this.clearKey);
    this.emotion.id = "tts-emotion";
    for (const item of TTS_EMOTIONS) { const option = node("option", uiText(item.label)); option.value = item.id; this.emotion.append(option); }
    this.emotion.onchange = () => {
      this.setDirty(true, this.emotion);
      this.instruction.value = this.emotion.value === "custom" ? this.customInstruction
        : TTS_EMOTIONS.find(item => item.id === this.emotion.value)?.instruction ?? "";
      this.applyAvailability();
    };
    this.instruction.id = "tts-instruction"; this.instruction.rows = 3; this.instruction.maxLength = 1000;
    this.instruction.placeholder = uiText("自然清晰；可为当前角色设置专属表达风格。");
    this.instruction.oninput = () => { this.setDirty(true, this.instruction); if (this.emotion.value === "custom") this.customInstruction = this.instruction.value; };
    this.cloud.append(this.field(uiText("情绪"), this.emotion), this.field(uiText("情感与表达指令"), this.instruction));
    this.rate.id = "tts-rate"; this.rate.type = "range"; this.rate.min = "0.5"; this.rate.max = "2"; this.rate.step = "0.05";
    this.rate.oninput = () => { this.setDirty(true, this.rate); this.rateValue.value = `${Number(this.rate.value).toFixed(2)}×`; };
    const speed = this.field(uiText("语速"), this.rate); speed.append(this.rateValue);
    this.cloud.append(node("p", uiText("选择预设情绪会使用对应表达指令；自定义可编辑。语速独立控制。密钥只由本机后端加密保存。"), "hint"));
    section.append(this.cloud);
    this.renderFish();
    this.speed.append(speed);
    section.append(this.fish, this.speed);
    this.previewText.id = "tts-preview-text"; this.previewText.rows = 2; this.previewText.maxLength = 300; this.previewText.value = uiText(EMOTIONAL_VOICE_PREVIEW);
    section.append(this.field(uiText("试听文字"), this.previewText));
    const actions = node("div", "", "emotional-voice-actions");
    this.save.id = "tts-save"; this.preview.id = "tts-preview"; this.stop.id = "tts-stop";
    for (const button of [this.save, this.preview, this.stop]) button.type = "button";
    this.save.onclick = () => void this.commit(this.formConfig());
    this.preview.onclick = () => void this.previewCurrent(true);
    this.panelPreview.id = 'tts-preview-panel'; this.panelPreview.type = 'button';
    this.panelPreview.onclick = () => void this.previewCurrent(false);
    this.stop.onclick = () => {
      const generation = ++this.previewGeneration;
      void Promise.resolve().then(() => this.options.onStop()).catch(error => { if (!this.disposed && generation === this.previewGeneration) this.options.onError(String(error)); });
      this.setPlaybackState({ phase: "idle", message: uiText("已停止") });
    };
    actions.append(this.save, this.preview, this.panelPreview, this.stop); section.append(actions);
    this.sign = attachUnsavedSign({ saveButton: this.save, page: "语音" });
    this.status.id = "tts-playback-status"; this.status.setAttribute("role", "status");
    section.append(this.status, node("p", uiText("百炼试听及朗读会把当前文字发送给配置的百炼服务；系统语音保留可选。首音数据在实际请求后显示，不等同扬声器声学测量。"), "hint"));
    this.container.replaceChildren(section);
  }

  /** I-070: Drama 3's own fields. Off unless the user picks it above; the key field never shows a saved key. */
  private renderFish(): void {
    this.fish.id = "tts-fish";
    this.fish.append(node("p", uiText(FISH_VOICE_INTRO), "hint"));
    this.fishKey.id = "tts-fish-key"; this.fishKey.type = "password"; this.fishKey.maxLength = 2000;
    this.fishVoice.id = "tts-fish-voice"; this.fishVoice.type = "text"; this.fishVoice.maxLength = 128;
    this.boundNote = attachBoundVoiceNote(this.fishVoice, () => this.options.getBoundVoice?.(), uiText("可以不填：不填就不用 Drama 3，先用别的声音读"));
    this.fishActing.id = "tts-fish-acting"; this.fishActing.rows = 3; this.fishActing.maxLength = FISH_ACTING_STYLE_MAX;
    this.fishActing.placeholder = uiText("可以不填：不填就只按心情演");
    this.fishCap.id = "tts-fish-cap"; this.fishCap.type = "number"; this.fishCap.step = "1";
    this.fishCap.min = "0"; this.fishCap.max = String(FISH_MONTHLY_CAP_MAX_USD); // 0 = no limit (the default since 11-24)
    this.fishCap.value = String(DEFAULT_FISH_MONTHLY_CAP_USD);
    for (const input of [this.fishKey, this.fishVoice, this.fishActing, this.fishCap]) {
      input.autocomplete = "off"; input.spellcheck = false;
      input.oninput = () => { this.setDirty(true, input); if (input === this.fishCap) this.refreshBudget(); };
    }
    this.fish.append(this.field("API Key", this.fishKey), this.field(uiText("声音编号（这个角色）"), this.fishVoice), this.boundNote.root,
      this.field(uiText("表演提示（这个角色）"), this.fishActing), node("p", uiText(FISH_ACTING_HINT), "hint"),
      this.field(uiText("每月上限（美元，0 = 不设上限）"), this.fishCap));
    this.fishUsage.id = "tts-fish-usage";
    this.fish.append(this.fishUsage, node("p", uiText(FISH_CAP_HINT), "hint"));
    const links = node("div", "", "emotional-voice-actions");
    for (const [id, label, open] of [["tts-fish-open-keys", uiText("打开「API 密钥」页"), this.options.onOpenFishKeys],
      ["tts-fish-open-billing", uiText("打开「API 账单」页"), this.options.onOpenFishBilling]] as const) {
      const button = node("button", label, "subtle"); button.id = id; button.type = "button"; button.disabled = !open;
      button.onclick = () => { if (open) void Promise.resolve().then(() => open()).catch(error => this.options.onError(String(error))); };
      links.append(button);
    }
    this.clearFishKey.id = "tts-fish-clear-key"; this.clearFishKey.type = "button";
    this.clearFishKey.onclick = () => void this.commit({ ...this.options.getConfig(), fishApiKey: "" });
    this.fish.append(links, this.clearFishKey);
  }

  private field(label: string, input: HTMLElement): HTMLLabelElement {
    const result = node("label", "", "emotional-voice-field"); result.append(node("span", label), input); return result;
  }

  private formConfig(): TtsConfig {
    const current = this.options.getConfig();
    const sameEndpoint = canonicalHost(this.host.value) === canonicalHost(current.apiHost) && this.region.value.trim() === current.region;
    // I-288 batch 2: anything not a known choice reads as the default, her instrument voice (never silently the system voice).
    const provider = this.provider.value === "bailian" || this.provider.value === "fish" || this.provider.value === "system" ? this.provider.value : "instrument";
    return { ...current, provider, apiHost: this.host.value.trim(),
      region: this.region.value.trim(), model: this.model.value.trim(), voice: this.voice.value.trim(),
      emotion: this.emotion.value as TtsConfig["emotion"], instruction: this.customInstruction,
      rate: Number(this.rate.value), apiKey: this.key.value.trim() || (sameEndpoint ? current.apiKey : ""), introduced: true,
      // An empty box keeps the saved Drama 3 key (it travels redacted); only 「清除已存 Key」 clears it.
      fishApiKey: this.fishKey.value.trim() || current.fishApiKey || "", fishVoiceId: this.fishVoice.value.trim(),
      fishActingStyle: cleanFishActingStyle(this.fishActing.value),
      fishMonthlyCapUsd: validFishMonthlyCap(Number(this.fishCap.value)), ownProvider: this.ownChoice() };
  }

  private async commit(config: TtsConfig, preservePreview = false): Promise<boolean> {
    if (this.disposed || this.busy) return false;
    if (!preservePreview) this.previewGeneration++;
    this.busy = true; this.applyAvailability();
    try {
      await this.options.onStop();
      await this.options.onChange(config);
      this.setDirty(false);
      this.key.value = "";
      this.fishKey.value = "";
      this.refresh();
      return !this.disposed;
    } catch (error) { if (!this.disposed) this.options.onError(String(error)); return false; }
    finally { this.busy = false; if (!this.disposed) this.applyAvailability(); }
  }

  private async previewCurrent(character = true): Promise<void> {
    if (this.disposed || this.busy) return;
    const generation = ++this.previewGeneration, ticket = auditionOrder.take(); // T-1600: the latest audition press wins
    const config = this.formConfig(), issue = this.setupIssue(config);
    if (issue) { this.setPlaybackState({ phase: "error", message: issue }); return; }
    const text = this.previewText.value.trim();
    if (!text) { this.setPlaybackState({ phase: "error", message: uiText("请先填写一段试听文字。") }); return; }
    if (!(await this.commit(config, true)) || generation !== this.previewGeneration) return;
    if (!auditionOrder.latest(ticket)) return; // another audition button was pressed while the save ran: it already sounds, and this older press must not cut it
    this.setPlaybackState({ phase: "loading" });
    // T-1679: a reply that began during the save is not the press's to stop; read it out, then audition (stop or a newer press ends the wait).
    try { if (!await waitOutReply(this.options.replyBusy, () => !this.disposed && generation === this.previewGeneration && auditionOrder.latest(ticket))) return; } catch (error) { this.options.onError(String(error)); return; }
    try { await (character && this.options.onCharacterPreview ? this.options.onCharacterPreview(text) : this.options.onPreview(text)); }
    catch (error) { if (!this.disposed && generation === this.previewGeneration) { this.setPlaybackState({ phase: "error", message: String(error) }); this.options.onError(String(error)); } }
  }

  /** The label's voice (T-1635, T-1638): her card's own voice even when it equals the default; without that port, what the panel was given. */
  private ownCardVoice(): Pick<CharacterVoice, 'provider' | 'voiceId'> | undefined {
    if (this.options.getOwnCardVoice) return this.options.getOwnCardVoice();
    const own = this.ownChoice();
    return own && { provider: own, voiceId: '' };
  }

  /**
   * The voice the lower button will really play. When the press stops for setup (emotionalVoiceIssue) nothing plays, so the label keeps naming the
   * voice she wants; otherwise it is what playback resolves after the save, fallbacks included (DeepSeek c603 finding 1).
   */
  private auditionProvider(): TtsProvider {
    const wanted = wantedProvider(this.ownCardVoice(), this.provider.value as TtsProvider);
    if (!this.options.getAuditionProvider) return wanted;
    const draft = this.formConfig();
    return this.setupIssue(draft) ? wanted : this.options.getAuditionProvider(draft);
  }

  /**
   * What the press must have filled in: the check runs for the voice she really wants, the same one the label and playback resolve (her card's own
   * choice, else the default). Before, it ran on the draft default when her card equalled the saved default, so the first press passed, saved, and
   * played a fallback, and the second press asked for the key (Codex T-1651 group 31, T-1662). The save still gets the form as it is.
   */
  private setupIssue(config: TtsConfig): string | null {
    return emotionalVoiceIssue({ ...config, ownProvider: wantedProvider(this.ownCardVoice(), config.provider) });
  }

  private ownChoice(): TtsProvider | undefined {
    const own = this.options.getConfig().ownProvider; // her own provider when it is not the default one (shared/voice/character-voice-resolver.ts)
    return own === "instrument" || own === "system" || own === "bailian" || own === "fish" ? own : undefined;
  }

  private applyAvailability(): void {
    // The fields shown are those of the provider this character will really be read with: her own choice, else the global one.
    // I-162 step 2: both the default for new characters (the choice above) and hers can need their fields (a key is filled here for either).
    const shown = [this.ownChoice() ?? this.options.getConfig().provider, this.provider.value];
    const bailian = shown.includes("bailian"), fish = shown.includes("fish"), cloud = bailian || fish;
    const saved = this.options.getConfig();
    this.ownHint.textContent = ownVoiceHint({ provider: saved.provider, ownProvider: this.ownChoice(), apiKey: this.key.value.trim() || saved.apiKey,
      apiHost: this.host.value, fishApiKey: this.fishKey.value.trim() || saved.fishApiKey }) || planNoticeText(saved.voicePlan, currentUiLanguage()); // I-162: why another voice speaks
    this.cloud.hidden = !bailian;
    this.fish.hidden = !fish;
    this.speed.hidden = !cloud;
    this.provider.disabled = this.busy;
    for (const input of [this.host, this.region, this.model, this.voice, this.key, this.emotion]) input.disabled = this.busy || !bailian;
    this.rate.disabled = this.busy || !cloud;
    for (const input of [this.fishKey, this.fishVoice, this.fishActing, this.fishCap]) input.disabled = this.busy || !fish;
    this.clearFishKey.disabled = this.busy || !fish || !this.options.getConfig().fishApiKey;
    this.instruction.disabled = this.busy || !bailian || this.emotion.value !== "custom";
    this.rateValue.value = `${Number(this.rate.value || 1).toFixed(2)}×`;
    this.save.disabled = this.busy; this.preview.disabled = this.busy;
    this.preview.textContent = auditionButtonLabel(this.auditionProvider()); // T-1613/T-1615: saves first, plays the voice it names
    this.panelPreview.hidden = !bailian; this.panelPreview.disabled = this.busy;
    this.clearKey.disabled = this.busy || !bailian || !this.options.getConfig().apiKey;
    this.stop.disabled = this.playback.phase !== "loading" && this.playback.phase !== "playing";
  }
}

const playerTimers: AudioOutputTimers = defaultAudioTimers;
/** Stop polling a clock that has not reached its target for this long; the mouth stays closed. */
const AUDIBLE_GIVE_UP_MS = 15_000;

/**
 * PCM16 mono chunks are scheduled in order as they arrive; cancellation
 * invalidates every late event. "Speaking" (lip-sync) follows the audio clock:
 * it turns on only when the output has actually reached a scheduled sample and
 * off whenever the queue runs dry, so a stalled device cannot move the mouth.
 */
export class StreamingVoicePlayer {
  private generation = 0;
  private id: string | null = null;
  private readonly output: SharedAudioOutput;
  private lease: AudioOutputLease | null = null;
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private volume = 1;
  /** 2026-12-14: her voice is brought to one loudness whatever the provider sent (src/voice/loudness/follower.ts). */
  private readonly leveler = new LoudnessFollower();
  private readonly sources = new Map<AudioBufferSourceNode, { tag: number; at: number; end: number; offset?: number }>(); // offset: where in its buffer it began (after a pause)
  /** B06: PCM taken off the output by pause(): `offset` already played, `rel` start after the silence point. */
  private held: { buffer: AudioBuffer; tag: number; offset: number; rel: number }[] = [];
  private paused = false;
  /** Context time at which the paused output reached silence; -1 when nothing was faded. */
  private pausedAt = -1;
  private fadedInAt = 0;
  /** 2026-12-21: the device under her voice failed and she waits for one; `paused`: a feed pause is in effect too (it alone decides whether she goes on then). */
  private waiting: { paused: boolean } | null = null;
  private pauseGate: { promise: Promise<void>; resolve(): void } | null = null;
  private readonly tagSources = new Map<number, number>();
  private marks: { tag: number; at: number }[] = [];
  private readonly markedTags = new Set<number>();
  private ready: Promise<void> = Promise.resolve();
  private nextAt = -1;
  private startedAt = 0;
  private firstAudioMs?: number;
  private firstPlaybackMs?: number;
  private playbackStartMs?: number;
  private playbackStartEstimated = false;
  private deviceStartMs?: number;
  private audible = false;
  private pendingStart: number | null = null;
  private watch: unknown = null;
  private readonly clock = new StandingClock();
  private watchTarget: { at: number; since: number } | null = null;
  private carry: number | null = null;
  private opening = "";
  private headerChecked = false;
  private totalBytes = 0;
  private done = false;
  private disposed = false;
  private queue: Promise<void> = Promise.resolve();
  private completion: Promise<void> = Promise.resolve();
  private resolveCompletion: (() => void) | null = null;
  private rejectCompletion: ((error: Error) => void) | null = null;
  constructor(private readonly options: StreamingVoiceOptions) {
    // An explicit factory means a private context (closed when idle); otherwise use the owner's warm one.
    this.output = options.createContext || !options.output
      ? new SharedAudioOutput({ createContext: options.createContext, now: options.now, idleMs: 0 }) : options.output;
  }

  /** Capture this promise after begin(); later sessions have their own completion. */
  get finished(): Promise<void> { return this.completion; }

  /**
   * Starts (or reuses) the audio device. Callers may dispatch synthesis before
   * this settles: early PCM is queued and scheduled as soon as the device runs.
   * `origin` is the speech request's start time on the same clock as `now`.
   */
  begin(id: string, volume = 1, origin?: number): Promise<void> {
    this.stop();
    if (this.disposed) return Promise.reject(new Error(uiText("语音播放器已关闭。")));
    const generation = this.generation;
    this.completion = new Promise<void>((resolve, reject) => { this.resolveCompletion = resolve; this.rejectCompletion = reject; });
    // A transport error may arrive before the owner starts awaiting completion.
    void this.completion.catch(() => {});
    this.id = id; this.startedAt = Number.isFinite(origin) ? origin! : this.now();
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    this.options.onState?.({ phase: "loading" });
    this.ready = this.output.acquire().then(lease => {
      if (generation !== this.generation || this.id !== id || this.disposed) { lease.release(); return; }
      this.deviceStartMs = lease.startMs;
      this.options.onMark?.({ tag: -1, kind: "device", atMs: Math.max(0, this.now() - this.startedAt), waitMs: lease.startMs });
      this.adopt(lease);
      this.leveler.beginReading(); this.leveler.setReach(lease.limited ? undefined : 1); // a reading starts: the last ones are its starting point; past full scale only where the limiter is
      this.nextAt = -1;
    }).catch(error => { this.fail(error, generation); throw error; });
    void this.ready.catch(() => {});
    return this.ready;
  }

  private adopt(lease: AudioOutputLease): void {
    this.lease = lease; this.context = lease.context;
    const gain = this.gain = lease.context.createGain();
    gain.gain.value = this.volume; gain.connect(lease.destination ?? lease.context.destination); // I-177 batch 2: through the duck stage
    lease.interrupted = how => { if (this.lease === lease) this.interrupted(how); };
  }

  /**
   * 2026-12-21: the device under her voice failed (audio-output.ts). What has not sounded is kept and her mouth waits with it, as in a feed pause;
   * then it goes on where it stood: on the same context, or, when that one is lost, on a new one.
   */
  private interrupted(how: OutputInterruption): void {
    if (!this.waiting) { const paused = this.paused; this.options.onInterrupted?.(true, this.hold()); this.waiting = { paused }; }
    if (how === "back") this.goOn();
    if (how === "lost") this.changeContext();
  }

  private goOn(): void {
    const paused = this.waiting?.paused; this.waiting = null;
    if (!paused) this.options.onInterrupted?.(false, this.resume() ?? undefined);
  }

  private changeContext(): void {
    const generation = this.generation, id = this.id, from = this.pausedAt;
    for (const source of [...this.sources.keys()]) (source.onended as (() => void) | null)?.(); // the few ms under the fade: that clock never ends them
    if (id === null || this.id !== id) return; // that was all of it
    const old = this.lease;
    this.gain?.disconnect(); this.gain = null; this.context = null; this.lease = null; old?.release();
    this.ready = this.output.acquire().then(lease => {
      if (generation !== this.generation || this.id !== id || this.disposed) { lease.release(); return; }
      this.adopt(lease);
      if (from >= 0) { // the same places on the new clock
        const by = lease.context.currentTime - from;
        for (const mark of this.marks) mark.at += by;
        if (this.nextAt >= 0) this.nextAt += by;
        this.pausedAt = from + by;
      }
      this.goOn();
    }).catch(error => { this.fail(error, generation); throw error; });
    void this.ready.catch(() => {});
  }

  /** `tag` groups PCM of one reply segment for audible/drained marks. */
  accept(event: VoicePlaybackEvent, tag = 0): Promise<void> {
    return this.enqueue(event.id, async generation => {
      if (event.type === "error") throw new Error(event.message);
      if (this.done) throw new Error(uiText("音频完成后又收到数据，请重试。"));
      if (event.type === "done") {
        if (this.opening) { const raw = this.opening; this.opening = ""; this.headerChecked = true; this.schedule(raw, generation, tag); }
        if (this.carry !== null) throw new Error(uiText("语音 PCM 末尾字节不完整。"));
        this.done = true;
        this.firstAudioMs ??= event.firstAudioMs;
        if (!this.totalBytes) throw new Error(uiText("语音服务没有返回可播放音频。"));
        this.publish(this.live ? "playing" : "idle");
        if (!this.live) this.finish();
        return;
      }
      if (event.format !== "pcm_s16le" || event.sampleRate !== 24000 || event.channels !== 1) throw new Error(uiText("不支持的语音音频格式。需要 24kHz 单声道 PCM16。"));
      if (event.data.length > 2_000_000 || event.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(event.data)) throw new Error(uiText("语音音频片段格式不正确或过大。"));
      let raw = atob(event.data);
      if (!raw.length) return;
      this.totalBytes += raw.length;
      if (this.totalBytes > 16_000_000) throw new Error(uiText("语音流超过本机播放上限，请缩短文字。"));
      this.firstAudioMs ??= event.firstAudioMs;
      if (!this.headerChecked) {
        this.opening += raw;
        if (this.opening.length < 4) return;
        raw = this.opening; this.opening = ""; this.headerChecked = true;
        if (raw.startsWith("RIFF")) throw new Error(uiText("收到 WAV 文件头，而当前请求需要原始 PCM 音频。"));
      }
      this.schedule(raw, generation, tag);
    });
  }

  /**
   * I-288: ready-made sound (her instrument voice) in the cloud PCM's queue, pause gate, lease and mouth path; the caller gives
   * the rate and ends the sound with a "done" event through accept(). Mono, -1..1. `vowels`: its score.
   */
  acceptSamples(id: string, samples: Float32Array, sampleRate: number, tag = 0, firstAudioMs?: number, vowels?: ReadyVowels): Promise<void> {
    return this.enqueue(id, async generation => {
      if (this.done) throw new Error(uiText("音频完成后又收到数据，请重试。"));
      if (!(sampleRate >= 8000 && sampleRate <= 192000) || samples.length > 8_000_000) throw new Error(uiText("语音音频片段格式不正确或过大。"));
      if (!samples.length) return;
      this.totalBytes += samples.length * 2;
      this.firstAudioMs ??= firstAudioMs;
      this.play(samples, sampleRate, generation, tag, vowels);
    });
  }

  /** Runs `work` once the device is ready and any feed pause has lifted, unless this sound was cancelled meanwhile; a failure ends the sound. */
  private enqueue(id: string, work: (generation: number) => Promise<void>): Promise<void> {
    const generation = this.generation;
    const ready = this.ready;
    if (this.disposed || id !== this.id) return Promise.resolve();
    const pending = this.queue.then(async () => {
      await ready;
      // B06: while paused nothing new is scheduled (and a reply's "done" waits too).
      while (this.pauseGate && generation === this.generation) await this.pauseGate.promise;
      if (generation !== this.generation || id !== this.id) return;
      await work(generation);
    });
    this.queue = pending.catch(error => this.fail(error, generation));
    return this.queue;
  }

  private schedule(raw: string, generation: number, tag: number): void {
    const bytes = new Uint8Array(raw.length + (this.carry === null ? 0 : 1));
    let offset = 0;
    if (this.carry !== null) bytes[offset++] = this.carry;
    for (let index = 0; index < raw.length; index++) bytes[offset + index] = raw.charCodeAt(index);
    this.carry = bytes.length % 2 ? bytes[bytes.length - 1] : null;
    const frames = Math.floor(bytes.length / 2);
    if (!frames) return;
    const decoded = new Float32Array(frames);
    const view = new DataView(bytes.buffer, bytes.byteOffset, frames * 2);
    for (let index = 0; index < frames; index++) decoded[index] = view.getInt16(index * 2, true) / 32768;
    this.play(decoded, 24000, generation, tag);
  }

  /** Schedules decoded mono samples at `sampleRate` (cloud PCM is 24 kHz; her instrument voice brings its own). */
  private play(decoded: Float32Array, sampleRate: number, generation: number, tag: number, vowels?: ReadyVowels): void {
    const context = this.context!;
    const buffer = context.createBuffer(1, decoded.length, sampleRate), samples = buffer.getChannelData(0);
    samples.set(this.leveler.apply(decoded, sampleRate)); // 2026-12-14: brought to her target loudness; the face below reads the sound as it arrived
    const source = context.createBufferSource(); source.buffer = buffer; source.connect(this.gain!);
    // A small bounded lead for the first chunk (and after an underrun) absorbs
    // network jitter; later chunks continue exactly where the previous one ends.
    const lead = this.nextAt < 0 ? PLAYBACK_START_LEAD_S : PLAYBACK_RESUME_LEAD_S;
    // I-150: on a cold output her first sound waits until the wake tone has had its lead (src/voice/output-wake/wake.ts).
    const unheld = Math.max(this.nextAt, context.currentTime + lead);
    const at = this.nextAt < 0 ? Math.max(unheld, this.output.wakeReadyAt(context)) : unheld;
    const held = at > unheld ? Math.round((at - unheld) * 1000) : 0;
    this.nextAt = at + buffer.duration;
    this.track(source, { tag, at, end: at + buffer.duration }, generation);
    this.tagSources.set(tag, (this.tagSources.get(tag) ?? 0) + 1);
    if (!this.markedTags.has(tag)) {
      this.markedTags.add(tag); this.marks.push({ tag, at });
      const stamp = outputStamp(context);
      this.options.onMark?.({ tag, kind: "scheduled", atMs: Math.max(0, this.now() - this.startedAt), leadMs: (at - context.currentTime) * 1000,
        ...(held > 0 ? { wakeHoldMs: held } : {}),
        ...(stamp ? { clockLagMs: (context.currentTime - stamp.contextTime) * 1000 } : {}),
        ...(Number.isFinite(context.baseLatency) ? { baseLatencyMs: context.baseLatency * 1000 } : {}),
        ...(Number.isFinite(context.outputLatency) ? { outputLatencyMs: context.outputLatency * 1000 } : {}) });
    }
    if (!this.audible && this.pendingStart === null) this.pendingStart = at; // the mouth opens at her (held) sound, never during the wake tone
    source.start(at);
    // I-073 part 3: the face accents land on this chunk's loud points (src/voice/speech-face/timing.ts); a few numbers, no audio.
    if (this.options.onLevels) this.options.onLevels({ tag, aheadMs: this.aheadMs(context, at) - this.clock.lag(this.now()), stepMs: LEVEL_STEP_MS, levels: rmsLevels(decoded, sampleRate * LEVEL_STEP_MS / 1000), sampleRate, pcm: decoded, vowels });
    if (this.firstPlaybackMs === undefined) this.firstPlaybackMs = Math.max(0, this.now() - this.startedAt + this.aheadMs(context, at));
    this.publish("playing");
    this.arm(generation);
  }

  private track(source: AudioBufferSourceNode, entry: { tag: number; at: number; end: number; offset?: number }, generation: number): void {
    source.onended = () => {
      const known = this.sources.get(source);
      source.disconnect(); this.sources.delete(source);
      if (generation !== this.generation || !known) return;
      // An ended buffer proves the clock passed it even if no poll observed it.
      this.observe(generation, known.end);
      const left = (this.tagSources.get(known.tag) ?? 1) - 1;
      this.tagSources.set(known.tag, left);
      if (left <= 0) this.options.onMark?.({ tag: known.tag, kind: "drained", atMs: Math.max(0, this.now() - this.startedAt) });
      if (this.done && !this.live) this.finish();
      else if (!this.live) this.silence();
    };
    this.sources.set(source, entry);
  }

  /** How far from now (ms, output latency included) context time `at` is heard. */
  private aheadMs(context: AudioContext, at: number): number { return (at - context.currentTime + (context.baseLatency || 0) + (context.outputLatency || 0)) * 1000; }

  /** The reading volume crossed zero mid-reply (./muted-reading.ts): from what is scheduled next on; what is queued keeps its own. */
  volumeNext(volume: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    const context = this.context, gain = this.gain;
    if (!context || !gain) return;
    // Nothing waits to sound: at once, in place of a fade-in resume() still has planned for the old volume. Else after both.
    const now = context.currentTime;
    if (this.nextAt <= now) ramp(gain.gain, now, [[this.volume, now]], this.volume);
    else gain.gain.setValueAtTime(this.volume, Math.max(this.nextAt, this.fadedInAt));
  }
  get queuedSeconds(): number { return this.context ? this.nextAt - this.context.currentTime : 0; }
  /** Scheduled or held PCM that has not played yet. */
  private get live(): number { return this.sources.size + this.held.length; }

  /**
   * B06 feed pause. The gain fades to silence over PAUSE_FADE_S; every source
   * still sounding after that point is stopped exactly there and kept (buffer
   * plus the offset already played), arriving PCM waits, and the mouth closes.
   * The output device keeps running, so resume() never waits for it.
   * Returns how far from now (ms) the cut is heard, undefined when nothing was cut (src/voice/face-timeline/: her mouth's data follows).
   */
  pause(): number | undefined {
    if (this.waiting) { this.waiting.paused = true; return; }
    return this.hold();
  }

  private hold(): number | undefined {
    if (this.paused || this.disposed) return;
    this.paused = true;
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    this.pauseGate = { promise, resolve };
    const context = this.context, gain = this.gain, generation = this.generation;
    if (context && gain) {
      this.observe(generation);
      const now = context.currentTime, end = now + PAUSE_FADE_S;
      ramp(gain.gain, now, [[gain.gain.value, now], [0, end]], 0);
      this.pausedAt = end;
      for (const [source, entry] of [...this.sources]) {
        if (entry.end <= end) continue; // plays out under the fade and ends normally
        this.sources.delete(source);
        source.onended = () => source.disconnect();
        try { source.stop(end); } catch { /* Never started. */ }
        if (source.buffer) this.held.push({ buffer: source.buffer, tag: entry.tag, offset: (entry.offset ?? 0) + Math.max(0, end - entry.at), rel: Math.max(0, entry.at - end) });
      }
      this.held.sort((a, b) => a.rel - b.rel);
    }
    this.disarm();
    this.clock.reset(); // the pause takes her face's hold over: what comes after it is timed afresh
    this.pendingStart = null;
    if (this.audible) { this.audible = false; this.options.onSpeaking(false); }
    return context && gain ? this.aheadMs(context, this.pausedAt) : undefined;
  }

  /** Continue exactly where pause() stopped: held PCM restarts from its offset, after a short lead, fading in. Returns when (ms from now) the cut point is heard again; null: not yet, her device is away (`onInterrupted` tells). */
  resume(): number | undefined | null {
    if (this.waiting) { this.waiting.paused = false; return null; }
    if (!this.paused) return;
    let back: number | undefined;
    this.paused = false;
    const gate = this.pauseGate; this.pauseGate = null;
    const context = this.context, gain = this.gain, generation = this.generation;
    if (context && gain && this.pausedAt >= 0) {
      const now = context.currentTime, base = Math.max(this.pausedAt, now + PLAYBACK_RESUME_LEAD_S), delta = base - this.pausedAt;
      ramp(gain.gain, now, [[0, now], [0, base], [this.volume, this.fadedInAt = base + PAUSE_FADE_S]], this.volume);
      for (const item of this.held) {
        const source = context.createBufferSource(); source.buffer = item.buffer; source.connect(gain);
        const at = base + item.rel;
        this.track(source, { tag: item.tag, at, end: at + item.buffer.duration - item.offset, offset: item.offset }, generation);
        source.start(at, item.offset);
      }
      if (this.held.length) this.pendingStart = base + this.held[0].rel;
      this.held = [];
      for (const mark of this.marks) if (mark.at > this.pausedAt) mark.at += delta;
      if (this.nextAt > this.pausedAt) this.nextAt += delta;
      back = this.aheadMs(context, base);
      this.pausedAt = -1;
      this.arm(generation);
    }
    gate?.resolve();
    return back;
  }

  private observe(generation: number, passed = -Infinity): void {
    const context = this.context;
    if (generation !== this.generation || !context) return;
    // c642 21: before her first sound, a clock that stands holds her mouth's and face's data until it goes. Looked at here, before any mark
    // is booked as heard: a clock that went past the first one between two looks must still let that data go.
    if (this.playbackStartMs === undefined) this.clock.look(context.currentTime, this.now(), time => this.aheadMs(context, time), (stopped, ms) => this.options.onInterrupted?.(stopped, ms));
    const measured = outputClock(context, this.now());
    const contextTime = Math.max(measured.contextTime, passed);
    const at = (time: number) => Math.max(0, measured.performanceTime - (measured.contextTime - time) * 1000 - this.startedAt);
    while (this.marks.length && this.marks[0].at <= contextTime) {
      const mark = this.marks.shift()!;
      const atMs = Math.min(at(mark.at), Math.max(0, this.now() - this.startedAt));
      if (this.playbackStartMs === undefined) {
        this.playbackStartMs = atMs;
        // Inferred rather than read off the device clock: no usable timestamp, or the mark lies past it.
        this.playbackStartEstimated = measured.estimated || mark.at > measured.contextTime;
      }
      this.options.onMark?.({ tag: mark.tag, kind: "audible", atMs });
    }
    if (!this.audible && this.pendingStart !== null && this.pendingStart <= contextTime && this.sources.size) {
      this.audible = true; this.pendingStart = null;
      this.options.onSpeaking(true);
      this.publish("playing");
    }
  }

  /** Re-check exactly when the next scheduled sample should reach the output. */
  private arm(generation: number): void {
    if (this.watch !== null || this.paused || generation !== this.generation || !this.context) return;
    this.observe(generation);
    const targets = [...(this.marks.length ? [this.marks[0].at] : []), ...(!this.audible && this.pendingStart !== null ? [this.pendingStart] : [])];
    if (!targets.length) { this.watchTarget = null; return; }
    const target = Math.min(...targets);
    if (this.watchTarget?.at !== target) this.watchTarget = { at: target, since: this.now() };
    // A clock that never reaches its sample (stalled device) stops being polled.
    else if (this.now() - this.watchTarget.since > AUDIBLE_GIVE_UP_MS && !this.clock.standing) return; // standing: looked at until it goes or the reading ends
    const { contextTime } = outputClock(this.context, this.now());
    const wait = Math.max(5, Math.min(250, (Math.min(...targets) - contextTime) * 1000 + 2));
    const timers = this.options.timers ?? playerTimers;
    this.watch = timers.set(() => { this.watch = null; if (generation === this.generation) this.arm(generation); },
      Number.isFinite(wait) ? wait : AUDIBLE_POLL_MS);
  }

  private disarm(): void {
    if (this.watch !== null) { (this.options.timers ?? playerTimers).clear(this.watch); this.watch = null; }
    this.watchTarget = null;
  }

  /** The queue ran dry before more PCM (next segment) arrived: close the mouth. */
  private silence(): void {
    this.pendingStart = null;
    if (!this.audible) return;
    this.audible = false;
    this.options.onSpeaking(false);
  }

  stop(): void {
    this.resolveCompletion?.(); this.resolveCompletion = this.rejectCompletion = null;
    this.generation++; this.id = null; this.done = false;
    this.carry = null; this.opening = ""; this.headerChecked = false; this.totalBytes = 0;
    this.firstAudioMs = undefined; this.firstPlaybackMs = undefined; this.playbackStartMs = undefined; this.playbackStartEstimated = false; this.deviceStartMs = undefined;
    this.queue = Promise.resolve();
    this.disarm();
    for (const source of this.sources.keys()) { source.onended = null; try { source.stop(); } catch { /* Already ended. */ } source.disconnect(); }
    // A stop during a feed pause drops the held PCM for good: nothing of this playback can come back.
    this.paused = false; this.pausedAt = -1; this.waiting = null;
    const gate = this.pauseGate; this.pauseGate = null; gate?.resolve();
    this.reset();
    this.options.onSpeaking(false);
  }
  dispose(): void { if (this.disposed) return; this.stop(); this.disposed = true; }
  private now(): number { return this.options.now?.() ?? performance.now(); }
  private publish(phase: EmotionalVoicePlaybackState["phase"]): void {
    this.options.onState?.({ phase, firstAudioMs: this.firstAudioMs, firstPlaybackMs: this.firstPlaybackMs,
      ...(this.playbackStartMs === undefined ? {} : { playbackStartMs: this.playbackStartMs, ...(this.playbackStartEstimated ? { playbackStartEstimated: true } : {}) }),
      ...(this.deviceStartMs === undefined ? {} : { deviceStartMs: this.deviceStartMs }) });
  }
  private reset(): void {
    this.sources.clear(); this.held = []; this.tagSources.clear(); this.marks = []; this.markedTags.clear(); this.clock.reset();
    this.audible = false; this.pendingStart = null; this.nextAt = -1;
    this.gain?.disconnect(); this.gain = null; this.context = null;
    const lease = this.lease; this.lease = null; lease?.release();
  }
  private finish(): void {
    this.resolveCompletion?.(); this.resolveCompletion = this.rejectCompletion = null;
    this.disarm();
    this.options.onSpeaking(false); this.publish("idle");
    this.id = null;
    this.reset();
  }
  private fail(error: unknown, generation: number): void {
    if (generation !== this.generation || this.disposed) return;
    const message = error instanceof Error ? error.message : String(error);
    const reject = this.rejectCompletion; this.resolveCompletion = this.rejectCompletion = null;
    this.stop(); this.options.onState?.({ phase: "error", message }); this.options.onError?.(message);
    reject?.(new Error(message));
  }
}
