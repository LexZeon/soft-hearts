// Foundation (docs/claude/2026-11-15-overhaul-plan.md section 8, docs/claude/2026-11-16-overhaul-foundation.md): the settings vocabulary (AppSettings and what it is made of), moved out of shared/contracts.ts,
// which re-exports it. ProactiveTalk and the crisis regions moved here from their parts for the same reason (those files re-export them).
// Types and fixed data only; it imports no part, so every part, the contract (shared/contracts.ts) and the wiring may use it.

import type { TtsConfig } from './tts-config';
import type { InstrumentPlayChoice } from './instrument-voice';
import type { InstrumentVoiceMigration } from './instrument-migration';
import type { CardVoiceChoices } from './card-voice-choice';

/** 设置里「她主动找你说话」的三档；缺省、认不出的值都当作 'normal'。 (shared/behaviors/inner-rhythm/knobs.ts reads it) */
export type ProactiveTalk = 'less' | 'normal' | 'more';
/** The three steps and the reading of a stored value (moved here from shared/behaviors/inner-rhythm/knobs.ts, which re-exports them; wiring rewrite step 1). */
export const PROACTIVE_TALK_VALUES: readonly ProactiveTalk[] = Object.freeze(['less', 'normal', 'more'] as const);
export function proactiveTalk(value: unknown): ProactiveTalk { return value === 'less' || value === 'more' ? value : 'normal'; }

/** I-117 the regions the safety card knows (shared/safety/crisis-lines.ts has the lines and the guess). */
export const CRISIS_REGIONS = ['US', 'CA', 'CN', 'TW', 'HK', 'other'] as const;
export type CrisisRegion = typeof CRISIS_REGIONS[number];
/** The setting 「所在地区（求助信息用）」: 'auto' guesses from the system time zone (and the locale when the zone says nothing). */
export const CRISIS_REGION_PREFERENCES = ['auto', ...CRISIS_REGIONS] as const;
export type CrisisRegionPreference = typeof CRISIS_REGION_PREFERENCES[number];

/** I-264 「外观」: the interface's theme; 'system' (the default) follows Windows. Anything else reads as 'system'. */
export const APPEARANCE_PREFERENCES = ['system', 'light', 'dark'] as const;
export type AppearancePreference = typeof APPEARANCE_PREFERENCES[number];
export function appearancePreference(value: unknown): AppearancePreference { return value === 'light' || value === 'dark' ? value : 'system'; }

/** I-269 「待着时头动得多少」: how much her head moves while nothing holds it; 'off' = as before it was added. */
export const HEAD_RHYTHM_LEVELS = ['off', 'low', 'mid', 'high'] as const;
export type HeadRhythmLevel = typeof HEAD_RHYTHM_LEVELS[number];
/** One of the four, or null (not chosen, or anything that is not one of them). */
export function headRhythmLevel(value: unknown): HeadRhythmLevel | null {
  return typeof value === 'string' && (HEAD_RHYTHM_LEVELS as readonly string[]).includes(value) ? value as HeadRhythmLevel : null;
}

/**
 * Claude-only edition. Settings saved with the retired
 * "openai" / "ollama" kinds, or the Codex edition's "codex", load as "claude"
 * (electron/settings/validation.ts validateProvider); their old encrypted key is never decrypted.
 */
export type ProviderKind = "claude";
export interface ProviderConfig {
  kind: ProviderKind;
  /** Unused by Claude Code; kept only because it is part of the stored chat-memory scope. */
  baseUrl: string;
  /**
   * Her chat model (I-222): "" = Opus (every profile saved before 0.2.0 has ""); "follow-default" = Claude Code's own default; else a Claude
   * Code alias or id. What reaches `claude --model` is decided in one place: shared/brain/claude-model.ts chatModelArgument.
   */
  model: string;
  /**
   * The model name her memory is filed under (I-222, shared/foundation/memory-connection.ts): pinned at the first start after 0.2.0 to what
   * `model` was then, and never changed by choosing a chat model. Host-owned: a window's or the channel's value is ignored
   * (electron/settings/memory-pin.ts). Absent only on a provider made before the pin existed (its memory then follows `model`).
   */
  memoryModel?: string;
}
export interface VoiceInputConfig {
  baseUrl: string; model: string; language: string; apiKey?: string;
  /**
   * 识别方式: 'local' = the app's own recognizer on this computer (default, electron/senses/asr/);
   * 'compatible' = the OpenAI-compatible transcription address above. A saved setting without it is migrated in
   * electron/settings/validation.ts: still the default address → 'local'; an address the user changed → 'compatible'.
   */
  engine?: VoiceInputEngine;
}
export type VoiceInputEngine = 'local' | 'compatible';
export interface CameraConfig {
  yaw: number;
  pitch: number;
  distance: number;
  targetY: number;
  targetX: number;
  targetZ?: number;
  fov: number;
}
// What a window saw of the model and motion when it loaded settings; saveSettings sends it back so a stale clear is not applied
// (moved here from shared/settings/desktop-api.ts 2026-11-17: the settings part and the actions part's motion layers both use it).
export interface AssetSaveBaseline {
  model: string | null;
  motion: string | null;
  motionLayers?: { gesture: string | null; expression: string | null };
}

export interface AssetRef {
  path: string;
  url: string;
  name: string;
}
export interface AppSettings {
  /** 2 since R29f (the default render rate moved to 60 fps; a version-1 file on the old default 30 moves once). */
  version: 1 | 2;
  model: AssetRef | null;
  motion: AssetRef | null;
  motionLayers?: { gesture: AssetRef | null; expression: AssetRef | null };
  camera: CameraConfig;
  provider: ProviderConfig;
  persona: string;
  pet: {
    visible: boolean;
    alwaysOnTop: boolean;
    clickThrough: boolean;
    followMouse: boolean;
    fps: number;
    breath: number;
    scale?: number;
    size?: { width: number; height: number };
  };
  /**
   * `moodInfluence`: 0–100 % (default 50) of the reply mood's small rate/pitch nudge on the system voice (R02).
   * `firstChunk` (I-029): where a streaming Claude reply's first read-aloud piece ends: 'sentence' (default, the first whole
   * sentence) or 'comma' (may end at a comma inside the first sentence; shared/voice/first-speech-chunk.ts). Both voices.
   * `instrumentStyle` (I-299): how her instrument voice plays; absent = letters (the default, shared/foundation/instrument-voice.ts).
   * `pauseTalk` (F7 停停说说, default off = absent): haiku decides, from her mood and character, where her bubbles after the first
   * pause and whether she stops to wait for the user (shared/behaviors/pause-talk/); the first sentence never waits.
   */
  voice: { enabled: boolean; voiceURI: string; rate: number; volume: number; moodInfluence?: number; firstChunk?: 'sentence' | 'comma'; pauseTalk?: boolean; instrumentStyle?: InstrumentPlayChoice };
  tts?: TtsConfig;
  voiceInput?: VoiceInputConfig;
  agent: { workingDirectory: string; model: string; writable: boolean };
  /** Inner loop (L1): she decides by herself at mood opportunities. Default on; host-owned intent (setInnerLoop). */
  innerLoop: boolean;
  /**
   * 她主动找你说话: 'less' | 'normal' (default, = today) | 'more'. Scales how often her own moments come
   * (shared/behaviors/inner-rhythm/); the card's speech caps are not touched. Absent in older files: 'normal'.
   */
  proactiveTalk?: ProactiveTalk;
  /**
   * I-298 通话多久没人说话就挂断: minutes, one of the choices in shared/foundation/call-hang-up.ts (VOICE_CALL_KNOBS.hangUp.choicesMin);
   * 0, absent or anything else is 永不 (the default: older files read as never).
   */
  callHangUpMin?: number;
  /** I-257 「停顿时先想」: in a call she begins to think at the user's first short pause and still speaks only when they have finished. Default off (it uses more of the Claude quota). */
  callEarlyThink?: boolean;
  /**
   * I-085 她自己看一眼: with 「发图片」 on, she may take a look at the user herself when her mood makes
   * her want to (electron/initiative/self-look/): one haiku call each, at most 4 an hour. Default on; it never turns a sense on. Absent: on.
   */
  selfLook?: boolean;
  /**
   * T-956 (12-19 answer "按推荐"): 她回头看你时，笑眼先松一点 — when she smiles with her eyes shut while looking aside and your pointer comes back,
   * her smiling eyes ease open a little first, head and chest a beat later (PERFORMANCE_KNOBS.reaction). Default off; absent: off. Applied at run time
   * by the small window's stage (src/unbound/window-mode/window-stage.ts applySettings -> setReactionStudyEnabled).
   */
  smileEyesOnReturn?: boolean;
  /**
   * I-292 (12-21 answer "按推荐"): 她站着时松一点 — her weight rests on one leg and every change of it has a reason (shared/behaviors/stance/).
   * Default on; absent: on. Applied at run time by the small window's stage (applySettings -> setStanceOn); off, she eases back to the old stand.
   */
  easyStand?: boolean;
  /** 「脚下的影子」: a small soft shadow under her feet while she stands or walks (src/unbound/ground-shadow/). Default off; absent: off. Takes effect at once. */
  groundShadow?: boolean;
  /** 「关掉屏幕共享就马上删截图」: screenshots of watching together go the moment sharing is off, or at a 「别看」. Default off; absent: off (they keep their half hour). */
  deleteShotsOnShareOff?: boolean;
  /**
   * I-304: 她会等你回答 — she may decide after a line to wait for the user's answer, and is told once when none came (electron/initiative/moments/
   * wait-answer.ts). Default off; absent: off. With it off nothing about it is in her prompt and nothing waits.
   */
  waitForAnswer?: boolean;
  /**
   * 体验记录 (E2, "保留体验记录（只存本机）"): default off; host-owned intent (setExperienceJournal), never a stale form field.
   * On: `<profile>/journal/<local date>.jsonl` (electron/memory/journal/writer.ts).
   */
  experienceJournal?: boolean;
  /**
   * I-117 「所在地区（求助信息用）」: which region's help line the safety card shows first. 'auto' (and absent in older files): guessed
   * from the system time zone (shared/safety/crisis-lines.ts guessCrisisRegion).
   */
  crisisRegion?: CrisisRegionPreference;
  /** I-264 「外观」: 'light' or 'dark'; absent (also in older files) = follow the system. The host sets nativeTheme from it (electron/wiring/theme-wiring.ts). */
  appearance?: AppearancePreference;
  /**
   * I-269 「待着时头动得多少」: in the file only once the user chose; absent: the channel's default (shared/foundation/channel-defaults.ts
   * headRhythmDefault). What the windows are handed always has it, worked out (electron/foundation/head-rhythm.ts).
   */
  headRhythm?: HeadRhythmLevel;
  /**
   * I-288 batch 2: the record of the one move from the system voice to her own instrument voice (shared/foundation/instrument-migration.ts):
   * what 「换回系统语音」 puts back. Host-owned: read from the file, carried by every save, never set by a window. Absent: the move has not run.
   */
  instrumentVoiceMigration?: InstrumentVoiceMigration;
  /**
   * Codex T-1773, T-1775: per card, the latest voice chosen for her in the settings, with the card as it was then (shared/foundation/card-voice-choice.ts).
   * Written by the same save as the choice, so it is there exactly when the choice was saved; her card takes it up (shared/voice/card-voice-owed.ts).
   * Host-owned like instrumentVoiceMigration. Absent: nothing chosen that a card has not dealt with.
   */
  cardVoiceChoices?: CardVoiceChoices;
}
