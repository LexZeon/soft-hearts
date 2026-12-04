import type { MoodLabel } from '../foundation/mood';

/** Local system glyphs only. IDs never resolve a path, URL or model output. */
const SYSTEM_EMOJIS = [
  { id: 'smile', glyph: '😊', label: '微笑', hints: ['calm', 'content', 'happy'] },
  { id: 'laugh', glyph: '😆', label: '开心', hints: ['happy', 'excited'] },
  { id: 'sparkle', glyph: '🤩', label: '期待', hints: ['excited'] },
  { id: 'heart', glyph: '❤️', label: '爱心', hints: ['close', 'longing'] },
  { id: 'wave', glyph: '👋', label: '招手', hints: ['close', 'relieved'] },
  { id: 'thinking', glyph: '🤔', label: '思考', hints: ['calm', 'tense-expectation'] },
  { id: 'surprise', glyph: '😮', label: '惊讶', hints: ['tense-expectation', 'afraid'] },
  { id: 'concern', glyph: '😟', label: '担心', hints: ['concerned', 'afraid'] },
  { id: 'sad', glyph: '😢', label: '难过', hints: ['sad', 'disappointed'] },
  { id: 'upset', glyph: '😠', label: '生气', hints: ['upset'] },
  { id: 'relief', glyph: '😌', label: '安心', hints: ['relieved', 'content'] },
  // No current primary label proves sleepiness. Available for explicit preview,
  // but a calm mood alone must not become a sleep cue.
  { id: 'sleepy', glyph: '😴', label: '困倦', hints: [] },
] as const satisfies readonly { id: string; glyph: string; label: string; hints: readonly MoodLabel[] }[];

export type EmojiId = (typeof SYSTEM_EMOJIS)[number]['id'];
export interface EmojiEntry {
  readonly id: EmojiId;
  readonly glyph: string;
  readonly label: string;
  readonly hints: readonly string[];
}
export const EMOJI_CATALOG: readonly EmojiEntry[] = SYSTEM_EMOJIS;

/**
 * I-265: the standalone emoji she may send after a line, as the turn's mood book
 * asks about them (her own state tail, or the haiku that keeps it for her). None offered: no sentence, no field.
 */
export interface EmojiChoice { readonly id: EmojiId; readonly label: string }
/**
 * I-266 (the plan's text approved "做"): how often. `words` is the part of the sentence below that says it;
 * `quietMs`: how long after one before the next comes by itself.
 */
export const EMOJI_DENSITIES = Object.freeze([
  { id: 'rare', label: '很少', words: '绝大多数时候不写，十句里最多一句', quietMs: 60_000 },
  { id: 'sometimes', label: '偶尔', words: '多数时候不写', quietMs: 8_000 },
  { id: 'often', label: '常常', words: '合适就写，大约两句里一句', quietMs: 4_000 },
  { id: 'nearly-always', label: '几乎每句', words: '几乎每句都写一个', quietMs: 0 },
] as const);
export type EmojiDensity = (typeof EMOJI_DENSITIES)[number]['id'];
export const emojiDensity = (id: unknown) => EMOJI_DENSITIES.find(one => one.id === id);
/** How she may send them: how often, and only in a playful exchange or not (electron/brain/speak-only/playful.ts). */
export interface EmojiManner {
  readonly density: EmojiDensity; readonly playfulOnly: boolean;
  /** How many of her last lines came with one. Each line is written on its own, so without this fact "one in two" came out as every line (measured 2026-11-30). */
  readonly recent?: { readonly lines: number; readonly sent: number };
}
/** Fewer lines than this say nothing about how often. */
export const EMOJI_RECENT_MIN = 3;
export const PLAIN_EMOJI_MANNER: EmojiManner = Object.freeze({ density: 'sometimes', playfulOnly: false });

/**
 * The one sentence; `who` writes the book about her (她, the haiku) or is herself (你, her own tail). The seventh field, after `user`.
 * Only when playful: the haiku that keeps the book is told so here (it judges it); she is not, haiku is asked about her pick instead.
 */
export function emojiFieldSentence(choices: readonly EmojiChoice[], who: '她' | '你', manner: EmojiManner = PLAIN_EMOJI_MANNER): string {
  if (!choices.length) return '';
  const often = (emojiDensity(manner.density) ?? EMOJI_DENSITIES[1]).words, playful = manner.playfulOnly && who === '她' ? '；只有这一来一回是在玩闹（互相逗、开玩笑、斗嘴、撒娇耍赖）时才写' : '';
  const recent = manner.recent && manner.recent.lines >= EMOJI_RECENT_MIN ? `（${who}最近${manner.recent.lines}句里发了${manner.recent.sent}个）` : '';
  return `第七字段emoji：${who}说完这句，像真人聊天时会顺手发一个表情，就写一个最合适的；${often}${recent}${playful}。只能从这里选：${choices.map(one => `${one.id}(${one.label})`).join('/')}。`;
}
/** What was written in that field: one of the offered ones, else none. */
export function pickedEmoji(value: unknown, choices: readonly EmojiChoice[]): EmojiId | null {
  return choices.find(one => one.id === value)?.id ?? null;
}

/**
 * Why one did not come (closed words; docs/claude/2026-12-01-emoji-not-shown.md). The settings page's preview says them, the experience journal
 * writes them: switched off or not ticked; she is not on screen (in neither mode); too soon after the last one; the character, the model or the
 * conversation changed; the moment was over before it was sent; taken back before it showed (a new message, the settings saved); another one
 * came first; nothing of the screen was left for it (shared/stage/emoji-place.ts); its own window could not be made, was not loaded in time,
 * did not draw in time; anything else.
 */
export const EMOJI_MISSES = ['off', 'hidden', 'quiet', 'context', 'late', 'taken-back', 'replaced', 'no-place', 'window', 'page', 'paint', 'missed'] as const;
export type EmojiMiss = (typeof EMOJI_MISSES)[number];
/** What a preview answers: it showed, or why not. */
export type EmojiPreviewResult = 'shown' | EmojiMiss;
/** How it came on screen: drawn while still hidden, only once its window was opened empty, or only after its window was made again. */
export const EMOJI_WAYS = ['ready', 'opened', 'rebuilt'] as const;
export type EmojiWay = (typeof EMOJI_WAYS)[number];

export interface EmojiSettings {
  version: 2;
  enabled: boolean;
  source: 'system';
  selected: EmojiId[];
  /** I-266: how often she sends one. */
  density: EmojiDensity;
  /** I-266: only in a playful exchange (haiku judges it). */
  playfulOnly: boolean;
}

export function getEmoji(id: unknown): EmojiEntry | undefined {
  return typeof id === 'string' ? EMOJI_CATALOG.find(entry => entry.id === id) : undefined;
}

/** Consumers edit a readEmojiSettings/structuredClone copy, never this default. */
/** On, and only in a playful exchange. */
export const DEFAULT_EMOJI_SETTINGS: EmojiSettings = {
  version: 2,
  enabled: true,
  source: 'system',
  selected: EMOJI_CATALOG.map(entry => entry.id),
  density: 'sometimes',
  playfulOnly: true,
};
Object.freeze(DEFAULT_EMOJI_SETTINGS.selected);
Object.freeze(DEFAULT_EMOJI_SETTINGS);
for (const entry of EMOJI_CATALOG) { Object.freeze(entry.hints); Object.freeze(entry); }
Object.freeze(EMOJI_CATALOG);

const KEYS = { 1: ['version', 'enabled', 'source', 'selected'], 2: ['version', 'enabled', 'source', 'selected', 'density', 'playfulOnly'] } as const;
/** A complete strict setting; invalid persisted or IPC data is never repaired. A version-1 file (until 2026-11-30) keeps its choices, with the defaults of what it did not have yet. */
export function readEmojiSettings(value: unknown): EmojiSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new Error('表情符号设置必须是完整对象。');
  const record = value as Record<string, unknown>;
  const keys = Reflect.ownKeys(record), known: readonly string[] | undefined = record.version === 1 ? KEYS[1] : record.version === 2 ? KEYS[2] : undefined;
  if (!known || keys.length !== known.length || keys.some(key => typeof key !== 'string' || !known.includes(key))
    || !known.every(key => Object.hasOwn(record, key))
    || typeof record.enabled !== 'boolean' || record.source !== 'system'
    || (record.version === 2 && (!emojiDensity(record.density) || typeof record.playfulOnly !== 'boolean'))
    || !Array.isArray(record.selected) || record.selected.length < 1 || record.selected.length > EMOJI_CATALOG.length
    || Reflect.ownKeys(record.selected).length !== record.selected.length + 1
    || [...record.selected].some(id => !getEmoji(id)) || new Set(record.selected).size !== record.selected.length)
    throw new Error('表情符号设置包含不支持或不完整的内容。');
  const { density, playfulOnly } = record.version === 2 ? record as unknown as EmojiManner : DEFAULT_EMOJI_SETTINGS;
  return { version: 2, enabled: record.enabled, source: 'system', selected: [...record.selected] as EmojiId[], density, playfulOnly };
}
