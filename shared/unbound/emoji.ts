/**
 * The standalone emoji in full screen. The
 * companion window shows it in a small window of its own beside her; in full screen there is no "beside her window", so her page draws it
 * beside her head. The same cue, the same settings, the same placing rule (shared/stage/emoji-place.ts). Closed catalogue ids and a checked picture only; the page answers with the token it was given and whether it showed.
 */
import { getEmoji, type EmojiId } from '../stage';

export const UNBOUND_EMOJI_EVENT = 'unbound:emoji';
/** (Its answer: UNBOUND_REQUESTS.emojiShown, shared/unbound/scene.ts.) */

export interface UnboundEmoji { token: string; catalogId: EmojiId; /** The character's own sticker for it, or null: the system glyph. */ png: string | null; /** How long it stays. */ ms: number }
export interface UnboundEmojiReport { token: string; shown: boolean }

const TOKEN = /^single-emoji-\d{1,12}$/;
const PNG_MAX = 22_369_646;
const MS_MAX = 5_000;

/** Strict: anything else is null (the page then shows nothing, the host sends nothing). */
export function parseUnboundEmoji(value: unknown): UnboundEmoji | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { token, catalogId, png, ms } = value as Record<string, unknown>;
  const entry = getEmoji(catalogId);
  if (!entry || typeof token !== 'string' || !TOKEN.test(token)) return null;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > MS_MAX) return null;
  if (png !== null && !(typeof png === 'string' && png.length <= PNG_MAX && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(png))) return null;
  return { token, catalogId: entry.id, png, ms };
}
export function parseUnboundEmojiReport(value: unknown): UnboundEmojiReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { token, shown } = value as Record<string, unknown>;
  return typeof token === 'string' && TOKEN.test(token) && typeof shown === 'boolean' ? { token, shown } : null;
}
