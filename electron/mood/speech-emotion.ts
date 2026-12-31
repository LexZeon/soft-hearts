import { MOOD_CONTEXTS, MOOD_LABEL_IDS, type MoodContext, type MoodLabel } from '../../shared/foundation/mood';
import type { FatiguePhase } from '../../shared/mood/fatigue';
import { isChatGestureIntent, type ChatGestureIntent } from '../../shared/actions';
import { TTS_EMOTIONS, type TtsConfig } from '../../shared/voice';
import { ttsInstruction, TtsError } from '../voice';
import { SPEECH_PERSONA_LIMIT } from '../voice';
import { isSpeechWorry, speechToneFor, type SpeechTone, type SpeechWorry } from '../../shared/voice';
import { isFishMood, type FishMood } from '../../shared/voice';
import { carryCare, type CareHost } from './recent-care';
import { BegunReadings } from './begun-readings';

/** Only validated host semantics; no reply text, instructions, paths or credentials. */
export interface SpeechMood { context: MoodContext; primary: MoodLabel; gesture?: ChatGestureIntent; /** I-313: you are in danger, or just out of it (recent-care.ts carryCare). */ worry?: SpeechWorry }
export type SpeechEmotion = 'calm' | 'happy' | 'comfort' | 'sad' | 'firm' | 'focused' | 'worried' | 'urgent';
export const SPEECH_EMOTION_INSTRUCTIONS: Readonly<Record<SpeechEmotion, string>> = Object.freeze({
  calm: '平静自然，语调稳定放松，表达清楚。',
  happy: '开心和欣喜，自然带笑，语调有起伏。',
  comfort: '关心、支持或安慰，语气柔和，认真共情。',
  sad: '低落与失落，语气克制柔软。',
  firm: '认真坚定，有分寸地表达不满和边界。',
  focused: '专注、清楚、利落地解释，耐心并有重点。',
  worried: '很担心对方，声音放轻放低、稍慢，一句一句说得真，不是客服安慰人。',
  urgent: '真的急了，因为在乎对方：语速稍快、声音收紧，短句清楚有力，不哭不喊不责怪。',
});

const contexts: readonly string[] = MOOD_CONTEXTS;
const labels: readonly string[] = MOOD_LABEL_IDS;
function validatedMood(value: SpeechMood): SpeechMood {
  if (!value || typeof value !== 'object' || !contexts.includes(value.context) || !labels.includes(value.primary)
    || (value.gesture !== undefined && !isChatGestureIntent(value.gesture))) throw new TtsError('本轮语音情绪无效。');
  return { context: value.context, primary: value.primary, gesture: value.gesture ?? 'none', ...(isSpeechWorry(value.worry) ? { worry: value.worry } : {}) };
}

export function selectSpeechEmotion(value: SpeechMood): SpeechEmotion {
  const mood = validatedMood(value);
  if (mood.worry) return mood.worry === 'eased' ? 'comfort' : mood.worry;
  // Current conversational meaning takes precedence over a lingering positive state.
  if (mood.context === 'concern' || mood.context === 'support') return 'comfort';
  if (mood.context === 'offense') return 'firm';
  if (mood.context === 'disappointment') return 'sad';
  if (mood.context === 'positive' || mood.gesture === 'upbeat') return 'happy';
  if (mood.primary === 'concerned') return 'comfort';
  if (['sad', 'disappointed', 'longing'].includes(mood.primary)) return 'sad';
  if (mood.primary === 'upset') return 'firm';
  if (['happy', 'excited', 'relieved'].includes(mood.primary)) return 'happy';
  if (mood.gesture === 'consider' || mood.gesture === 'explain' || mood.primary === 'tense-expectation') return 'focused';
  return 'calm';
}

/** Officially verified for this native HTTP model; never switch a user's paid model. */
export const supportsTurnSpeechEmotion = (model: string) => model === 'qwen-audio-3.1-tts-flash';

export const TURN_SPEECH_INSTRUCTION_LIMIT = 1000;

/** A host snapshot only; no renderer text, numeric fatigue state or persistence. */
export interface SpeechFatigueFeeling { readonly phase: FatiguePhase }
export const SPEECH_FATIGUE_FEELING_LIMIT = 120;
const FATIGUE_FEELINGS: Readonly<Record<FatiguePhase, string>> = Object.freeze({
  awake: '',
  'light-drowsy': '有一点困意，语气稍慢、放松，吐字清楚，保持原有性格和当轮情绪。',
  drowsy: '明显困倦，语气柔和、稍慢，停顿自然且表达清楚；保留角色性格和当轮情绪，不反复喊困。',
  'falling-asleep': '接近入睡，声音更轻、更慢，句意仍清楚完整；保留角色口吻和当前感受，不改变正文或省略回答。',
  asleep: '受到招呼时带着睡意轻声回应，缓慢而清楚；不声称已醒透，不制造打鼾或呻吟，不省略正文。',
  'micro-awake': '刚被轻轻唤醒，短暂迷糊、语气轻柔，吐字仍清楚；保留角色性格与当轮情绪，不声称疲倦已清空。',
});
function fatigueFeelingText(fatigue: Readonly<SpeechFatigueFeeling> | undefined): string {
  if (fatigue === undefined) return '';
  if (!fatigue || typeof fatigue !== 'object' || Array.isArray(fatigue)
    || Reflect.ownKeys(fatigue).length !== 1 || !Object.hasOwn(fatigue, 'phase'))
    throw new TtsError('本轮疲倦语气无效。');
  const phase = fatigue.phase;
  if (typeof phase !== 'string' || !Object.hasOwn(FATIGUE_FEELINGS, phase)) throw new TtsError('本轮疲倦语气无效。');
  const text = FATIGUE_FEELINGS[phase];
  if (text.length > SPEECH_FATIGUE_FEELING_LIMIT) throw new TtsError('本轮疲倦语气无效。');
  return text;
}

/** I-070 Drama 3: the same frozen snapshot as Bailian's emotion, plus "sleepy" when she is drowsy or falling asleep. */
export function fishMoodFor(mood: SpeechMood, fatigue?: Readonly<SpeechFatigueFeeling>): FishMood {
  const phase = mood.worry ? undefined : fatigue?.phase;
  if (phase === 'drowsy' || phase === 'falling-asleep' || phase === 'asleep') return 'sleepy';
  return selectSpeechEmotion(mood);
}

export function composeSpeechConfig(config: TtsConfig, mood: SpeechMood, persona = '', fatigue?: Readonly<SpeechFatigueFeeling>): TtsConfig {
  const feeling = mood.worry ? '' : fatigueFeelingText(fatigue); // nobody sounds sleepy then
  // Drama 3 acts the mood through a bracketed direction (never stored); only a Drama 3 config carries it.
  const fish = config.provider === 'fish' ? { speechMood: fishMoodFor(mood, fatigue) } : {};
  if (!supportsTurnSpeechEmotion(config.model)) return { ...config, ...fish };
  const current = SPEECH_EMOTION_INSTRUCTIONS[selectSpeechEmotion(mood)];
  const reference = persona.trim().slice(0, SPEECH_PERSONA_LIMIT);
  const parts = [
    ...(reference ? [`角色口吻参考：\n${reference}`] : []),
    `本轮语气：${current}`,
    ...(feeling ? [`当前困倦感受：${feeling}`] : []),
    '按此角色口吻表达当前感受，心情不覆盖人格；只朗读正文。',
  ];
  // Leave room for persona and the current feeling before the optional static
  // preference. Never rely on validateTtsConfig silently truncating the result.
  const prefix = '面板常态声音习惯：';
  const room = Math.max(0, TURN_SPEECH_INSTRUCTION_LIMIT - parts.join('\n').length - prefix.length - 1);
  const preference = ttsInstruction(config).trim(), preferenceLimit = Math.min(180, room);
  const boundary = [...preference.slice(0, preferenceLimit).matchAll(/[。！？.!?；;\n]/gu)].at(-1)?.index;
  const base = preference.length <= preferenceLimit ? preference : boundary === undefined ? '' : preference.slice(0, boundary + 1).trim();
  if (base) parts.splice(reference ? 1 : 0, 0, `${prefix}${base}`);
  return { ...config, emotion: 'custom', instruction: parts.join('\n'), ...fish };
}

/** 2026-12-28: the sentences not made yet follow the mood her face shows; false: the voice keeps what it was frozen with (嘴硬一拍). */
export const VOICE_FOLLOWS_FACE = true;
/** The mood as her face reads it: a kind word's `positive` context leaves the label to speak (she looks close, she sounds close, not merry). */
const toneFace = (mood: SpeechMood): SpeechMood => mood.context === 'positive' && mood.primary !== 'calm' ? { ...mood, context: 'neutral' } : mood;
const faceKey = (mood: Pick<SpeechMood, 'context' | 'primary' | 'worry'>): string => `${mood.context}|${mood.primary}|${mood.worry ?? ''}`;

/** A reading's tone, and what it is without her wish in it (I-312); without `plain` there is none in it. */
type LeaningTone = SpeechTone & { readonly plain?: SpeechTone };
/** The system voice's rate/pitch direction of a reading: the one place it is taken from the mood and how sleepy she is. */
function toneOf(mood: SpeechMood, fatigue: Readonly<SpeechFatigueFeeling> | undefined, lean?: SpeechTone): LeaningTone {
  const own = ownToneOf(mood, fatigue), by = lean ?? (mood as { lean?: SpeechTone }).lean; // I-312 (recent-care.ts carryCare)
  return by ? { plain: own, rate: Math.max(-1, Math.min(1, own.rate + by.rate)), pitch: Math.max(-1, Math.min(1, own.pitch + by.pitch)) } : own;
}
function ownToneOf(mood: SpeechMood, fatigue: Readonly<SpeechFatigueFeeling> | undefined): SpeechTone {
  try { return speechToneFor(mood, fatigueFeelingText(fatigue) ? fatigue!.phase : undefined); }
  catch { return speechToneFor(mood); }
}

/**
 * A line or reply read whole (her own lines, a greeting, a comment on what plays, a spoken or typed reply at its end): the same kept
 * care, sleepiness and tone a streamed turn is frozen with. The reply must have been begun.
 */
export function completeReading(styles: ReplySpeechStyles, host: CareHost, input: {
  owner: number; replyId: string; scope: string; characterId: string; mood: SpeechMood; config: TtsConfig; persona: string;
  fatigue?: Readonly<SpeechFatigueFeeling>;
}): boolean {
  const mood = carryCare(host, input.characterId, input.mood);
  return styles.complete(input.owner, input.replyId, input.scope, mood, composeSpeechConfig(input.config, mood, input.persona, input.fatigue), toneOf(mood, input.fatigue));
}

/**
 * R02: the voice of a streamed Claude turn, frozen when the turn is accepted:
 * persona as the base tone plus the companion's current mood (calm/neutral if
 * that snapshot is not a valid speech mood). Never throws into the chat path.
 */
export function freezeTurnSpeechStyle(styles: ReplySpeechStyles, input: {
  owner: number; replyId: string; scope: string; config: TtsConfig; persona: string;
  mood: { primary?: unknown; context?: unknown } | undefined; fatigue?: Readonly<SpeechFatigueFeeling>;
}): boolean {
  let mood: SpeechMood;
  try { mood = validatedMood({ primary: input.mood?.primary, context: input.mood?.context } as SpeechMood); }
  catch { mood = { context: 'neutral', primary: 'calm', gesture: 'none' }; }
  try {
    let style: TtsConfig;
    try { style = composeSpeechConfig(input.config, mood, input.persona, input.fatigue); }
    catch { style = composeSpeechConfig(input.config, mood, input.persona); }
    const tone = toneOf(mood, input.fatigue, (input.mood as { lean?: SpeechTone } | undefined)?.lean); // the same frozen snapshot (mood + fatigue)
    if (!styles.freeze(input.owner, input.replyId, input.scope, mood,
      { instruction: style.instruction, emotion: style.emotion, ...(style.speechMood ? { speechMood: style.speechMood } : {}) }, tone)) return false;
    // The same card, voice and sleepiness, read again only when her mood has moved (follow).
    styles.rereadable(input.replyId, faceKey(input.mood as SpeechMood), now => ({ style: composeSpeechConfig(input.config, now, input.persona, input.fatigue),
      tone: toneOf(toneFace(now), input.fatigue, (now as { lean?: SpeechTone }).lean) }));
    return true;
  } catch { return false; }
}

type SpeechStyle = Pick<TtsConfig, 'instruction' | 'emotion' | 'speechMood'>;
const validStyle = (style: SpeechStyle): boolean => typeof style.instruction === 'string' && style.instruction.length <= TURN_SPEECH_INSTRUCTION_LIMIT
  && !style.instruction.includes('\0') && TTS_EMOTIONS.some(item => item.id === style.emotion)
  && (style.speechMood === undefined || isFishMood(style.speechMood));
/** The frozen copy: instruction, emotion and (when known) Drama 3's mood; nothing else of a composed config. */
const frozenStyle = (style: SpeechStyle): SpeechStyle => Object.freeze({ instruction: style.instruction, emotion: style.emotion,
  ...(style.speechMood ? { speechMood: style.speechMood } : {}) });
interface ReplyStyle { live?(): boolean; owner: number; replyId: string; scopeKey: string; expiresAt: number; mood: SpeechMood | null; style: SpeechStyle | null;
  /** System voice rate/pitch direction, frozen with the mood (shared/voice/speech-mood-tone.ts). */
  tone?: SpeechTone; plain?: SpeechTone;
  /** R02: frozen when the turn was accepted, so speech can start while the reply still streams. */
  frozenEarly?: boolean; finalized?: boolean;
  /** A streamed turn only: its voice for another mood, and the mood it was last read with. */
  again?(mood: SpeechMood): { style: SpeechStyle; tone: LeaningTone }; read?: string }
/** At most one accepted reply, scoped to its original window and conversation. */
export class ReplySpeechStyles {
  private latest: ReplyStyle | null = null;
  /** 2026-12-23: a line begun beside the newest one (beginBeside). */
  private beside: ReplyStyle | null = null;
  /** Whose each reading is (I-209 stage voice, electron/voice/stage-voices.ts) and the gate it may carry; what is forgotten is refused. */
  private readonly begun = new BegunReadings();
  constructor(private readonly now = () => performance.now()) {}
  /** I-306: told of a reply's frozen tone, a neutral one too, so the window that reads it whole keeps none from an earlier reading of this id. */
  onTone?: (owner: number, replyId: string, tone: SpeechTone, now?: boolean) => void;
  /** Her mood now, as her face reads it (voice-follows-face.ts); unset: the voice stays as frozen. */
  face?: (replyId: string) => SpeechMood | null;
  followsFace: boolean = VOICE_FOLLOWS_FACE;
  rereadable(replyId: string, read: string, again: NonNullable<ReplyStyle['again']>): void {
    if (this.latest?.replyId === replyId) { this.latest.again = again; this.latest.read = read; }
  }
  /**
   * Her mood moved while this reply is read: every sentence not made yet takes the new one (a sound being made or heard is left alone,
   * and nothing is asked for twice). Only reads; nothing is waited for, so the first sound comes no later.
   */
  follow(replyId: string): void {
    const slot = this.latest;
    if (!this.followsFace || !slot?.again || slot.replyId !== replyId || this.now() >= slot.expiresAt) return;
    try {
      if (slot.live?.() === false) return;
      const mood = this.face?.(replyId);
      if (!mood || faceKey(mood) === slot.read) return;
      const next = slot.again(mood), { plain, ...tone } = next.tone, before = slot.tone;
      slot.read = faceKey(mood);
      if (validStyle(next.style)) slot.style = frozenStyle(next.style);
      slot.tone = Object.freeze(tone); slot.plain = plain;
      if (before?.rate !== tone.rate || before.pitch !== tone.pitch || before.say !== tone.say) this.onTone?.(slot.owner, replyId, slot.tone, true);
    } catch { /* it then sounds as it did */ }
  }
  /**
   * `characterId`: the reading is someone else's on the full-screen stage (her voice, her scope); left out: the desktop companion's.
   * `live`: asked at every sentence (a receipt that may not spend money, electron/voice/receipt-voice.ts). It stays with the reply id: the
   * reply begun again (read late, after a failure or another line took the place) is still asked.
   */
  begin(owner: number, replyId: string, scopeKey: string, characterId?: string, live?: () => boolean): void {
    const slot = this.slot(owner, replyId, scopeKey, characterId, live);
    const gate = this.begun.gateOf(replyId);
    this.latest = gate ? { ...slot, live: gate } : slot; this.beside = null;
  }
  /**
   * This reply may not be voiced now, whoever holds her voice since, and is not begun again: the `live` it was begun with says no, or
   * nobody knows any more what it was begun with (begun-readings.ts). `known` tells the two apart.
   */
  refused(replyId: string): boolean { return this.begun.refused(replyId); }
  known(replyId: string): boolean { return this.begun.known(replyId); }
  /** The ledger may read this reply late from here on (electron/voice/reading-ledger.ts): one that was never begun is not a forgotten one. */
  expected(replyId: string): void { this.begun.expected(replyId); }
  /**
   * Her card's greeting (electron/voice/greeting-voice.ts): it takes nobody's place. A line or a reply begun before it keeps its voice, so
   * whichever the window reads is read; a newer one ends it. `live`: asked at every sentence (read-aloud is still on).
   */
  beginBeside(owner: number, replyId: string, scopeKey: string, live: () => boolean): void { this.beside = { ...this.slot(owner, replyId, scopeKey, undefined, live), live }; }
  private slot(owner: number, replyId: string, scopeKey: string, characterId?: string, live?: () => boolean): ReplyStyle {
    if (!Number.isSafeInteger(owner) || owner <= 0 || !/^[A-Za-z0-9_-]{1,100}$/.test(replyId)
      || typeof scopeKey !== 'string' || !scopeKey || scopeKey.length > 8192) throw new TtsError('语音所属回合无效。');
    this.begun.note(replyId, typeof characterId === 'string' ? characterId : undefined, live);
    return { owner, replyId, scopeKey, mood: null, style: null, expiresAt: this.now() + 15 * 60_000 };
  }
  /** Whose reading `replyId` is when it is not the desktop companion's (null: hers, or not known). */
  ownerOf(replyId: string | undefined): string | null { return replyId ? this.begun.ownerOf(replyId) : null; }
  /**
   * R02: freeze this turn's voice (persona base tone + the mood current when the
   * turn was accepted) before the reply streams, so its first sentence can speak
   * at once. The completion is accepted once: with a valid style it replaces the
   * voice for the sentences not synthesized yet (the reply's own mood, R02 2026-11-03).
   */
  freeze(owner: number, replyId: string, scopeKey: string, mood: SpeechMood, style: SpeechStyle, tone?: LeaningTone): boolean {
    const slot = this.match(owner, replyId, scopeKey);
    if (!slot || slot.mood) return false;
    if (!this.complete(owner, replyId, scopeKey, mood, style, tone)) return false;
    slot.frozenEarly = true;
    return true;
  }
  complete(owner: number, replyId: string, scopeKey: string, mood: SpeechMood, style?: SpeechStyle, tone?: LeaningTone): boolean {
    const slot = this.match(owner, replyId, scopeKey);
    if (slot?.frozenEarly && !slot.finalized) {
      const ownMood = validatedMood(mood); slot.finalized = true;
      // R02: the early freeze used the mood from
      // before this turn; the reply's own appraisal arrives with its tail. Sentences not
      // synthesized yet speak in it (the first ones already spoke). The system voice tone
      // stays frozen (the renderer freezes it at the first sentence anyway).
      if (style && validStyle(style)) { slot.style = frozenStyle(style); slot.mood = Object.freeze(ownMood); }
      return true;
    }
    if (!slot || slot.mood) return false;
    const acceptedMood = validatedMood(mood);
    if (style && !validStyle(style)) throw new TtsError('本轮角色语音风格无效。');
    slot.style = style ? frozenStyle(style) : null;
    slot.mood = Object.freeze(acceptedMood);
    const { plain, ...whole } = tone ?? speechToneFor(acceptedMood) as LeaningTone;
    slot.tone = Object.freeze(whole); if (plain) slot.plain = plain;
    try { this.onTone?.(owner, replyId, slot.tone); } catch { /* the reading then sounds as usual */ }
    return true;
  }
  /**
   * I-312: the user is low, and what she wanted for herself is put away: whatever is being read goes on without it, from the next sentence not made yet
   * (`now` tells the window, which froze the tone with the first one).
   */
  withoutLean(): void {
    for (const slot of [this.latest, this.beside]) if (slot?.plain) {
      slot.tone = slot.plain; delete slot.plain;
      try { this.onTone?.(slot.owner, slot.replyId, slot.tone, true); } catch { /* it then sounds as it did */ }
    }
  }
  resolve(owner: number, replyId: string, scopeKey: string): SpeechMood {
    const slot = this.match(owner, replyId, scopeKey);
    if (!slot?.mood) throw new TtsError('这轮语音已结束或角色、模型、连接已切换。');
    return { ...slot.mood };
  }
  /** Final composed text only; no card, source text, credentials or live mood. */
  resolveStyle(owner: number, replyId: string, scopeKey: string): SpeechStyle {
    const slot = this.match(owner, replyId, scopeKey);
    if (!slot?.mood || !slot.style) {
      const ended = new TtsError('这轮角色语音已结束或尚未就绪。');
      ended.quiet = this.beside?.replyId === replyId && this.beside.live?.() === false; // her greeting may not be voiced any more: nothing is said about it
      throw ended;
    }
    return { ...slot.style };
  }
  /**
   * An approved segment of this exact reply carries its frozen system-voice
   * tone (numbers only). A neutral tone changes nothing and is left out, so
   * the segment stays the very object the host approved and broadcast.
   */
  withTone<T extends object>(owner: number, replyId: string, scopeKey: string, segment: T): T & { tone?: SpeechTone } {
    this.follow(replyId); // a sentence about to be handed out: by the mood of this moment
    const tone = this.match(owner, replyId, scopeKey)?.tone;
    return tone && (tone.rate || tone.pitch || tone.say) ? { ...segment, tone: { ...tone } } : segment;
  }
  clear(): void { this.latest = this.beside = null; }
  dropOwner(owner: number): void { if (this.latest?.owner === owner) this.latest = null; if (this.beside?.owner === owner) this.beside = null; }
  cancel(replyId: string): boolean {
    if (this.beside?.replyId === replyId) { this.beside = null; return true; }
    if (this.latest?.replyId !== replyId) return false;
    this.latest = null; return true;
  }
  private match(owner: number, replyId: string, scopeKey: string): ReplyStyle | null {
    if (this.latest && this.now() >= this.latest.expiresAt) this.latest = null;
    if (this.beside && this.now() >= this.beside.expiresAt) this.beside = null;
    const slot = this.beside?.replyId === replyId ? this.beside : this.latest;
    return slot && slot.owner === owner && slot.replyId === replyId && slot.scopeKey === scopeKey && slot.live?.() !== false ? slot : null;
  }
}
