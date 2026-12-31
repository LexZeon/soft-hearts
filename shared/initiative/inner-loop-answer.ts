/**
 * The answer of one inner-loop call, and what of it may be used: the actions there are, the rules for a line she says out loud
 * (visible length, one line, no protocol markers) and the strict reading of the JSON. Pure; re-exported by ./inner-loop, where the
 * question itself is written.
 */
import { isHerLifeActivity, type HerLifeActivity, type HerLifeSwitchOffer } from '../stage';
import { spokenLineMax } from '../foundation/spoken-line';

/**
 * 'switch' (她自己的生活, "换件事做"): only on a motion opportunity, only from the host's current offer.
 * 'invite' (G1 猜拳, "邀请玩猜拳"): a speech opportunity's line that also opens the game's two buttons; only when the
 * host offered it (electron/initiative/rps/host.ts inviteEligible). Same quota, same single call.
 */
export type InnerLoopAction = 'none' | 'motion' | 'look' | 'speak' | 'switch' | 'invite';
export type InnerLoopCueKind = 'motion' | 'speech';
export const INNER_LOOP_ACTIONS: readonly InnerLoopAction[] = ['none', 'motion', 'look', 'speak', 'switch', 'invite'];
export interface InnerLoopDecision { action: InnerLoopAction; text?: string; activity?: HerLifeActivity }
/** 松绑: one line of up to about 30 visible characters (was 20). */
export const INNER_LOOP_TEXT_MAX = 30;

const graphemeSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
/** User-visible characters (grapheme clusters), so an emoji or a combined mark counts once. */
export function visibleLength(text: string): number {
  if (!graphemeSegmenter) return Array.from(text).length;
  let count = 0;
  for (const _ of graphemeSegmenter.segment(text)) count++;
  return count;
}

// Line breaks, controls, bidi/zero-width format characters, markup/JSON/protocol brackets, code fences,
// role prefixes and echoed field names: a speak line is shown as plain dialogue only.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/u;
const PROTOCOL = /[<>{}\[\]【】`\\|]|^(?:用户|角色|系统|助手|旁白|user|assistant|system|human)\s*[:：]|\b(?:action|text)\s*["']?\s*[:：=]/iu;

/** A speak line after trimming: 1–INNER_LOOP_TEXT_MAX visible characters, one line, no protocol markers. */
export function innerLoopLine(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 400) return null;
  const text = value.trim();
  const length = visibleLength(text);
  if (length < 1 || length > spokenLineMax(text, INNER_LOOP_TEXT_MAX) || CONTROL.test(text) || PROTOCOL.test(text)) return null;
  return text;
}

/**
 * Strict decision: exactly {"action": ...} plus an optional string "text" (meaningful only for speak), or
 * {"action":"switch","activity": one of the offer's choices} when the host offered "换件事做".
 * One surrounding ```json fence is tolerated like AmbientComments. Anything else is null = do nothing.
 * `allowSpeak` false (I-020 #10: the opening choice picked "邀你玩猜拳"): an ordinary speak line is not one of the options.
 */
export function parseInnerLoopDecision(raw: unknown, allowSpeech: boolean, offer?: HerLifeSwitchOffer | null, allowInvite = false, allowSpeak = true): InnerLoopDecision | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  const source = raw.trim().replace(/^```(?:json)?\s*/u, '').replace(/\s*```$/u, '');
  let data: unknown;
  try { data = JSON.parse(source); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const keys = Object.keys(record);
  const action = record.action;
  if (action === 'switch') {
    if (!offer || keys.length !== 2 || !keys.includes('activity') || !isHerLifeActivity(record.activity) || !offer.choices.includes(record.activity)) return null;
    return { action: 'switch', activity: record.activity };
  }
  if (!keys.includes('action') || keys.some(key => key !== 'action' && key !== 'text')) return null;
  if ('text' in record && typeof record.text !== 'string') return null;
  if (action === 'none' || action === 'motion' || action === 'look') return { action };
  if (action === 'invite') {
    if (!allowInvite || !allowSpeech) return null;
    const line = innerLoopLine(record.text);
    return line ? { action: 'invite', text: line } : null;
  }
  if (action !== 'speak' || !allowSpeech || !allowSpeak) return null;
  const text = innerLoopLine(record.text);
  return text ? { action: 'speak', text } : null;
}
