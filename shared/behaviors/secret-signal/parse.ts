/**
 * Her unseen mark, read: `signal|when=tap2|do=hush-pinky|feel=tired|means=今天有点累|say=收到。过来。` and `signal|drop=1` (the listed number).
 * Everything is closed but her own two phrases, which are cleaned and cut; anything odd makes the mark nothing. Pure.
 */
import { SIGNAL_ACTS, SIGNAL_FEELS, SIGNAL_INPUTS, type SecretSignal, type SignalAct, type SignalFeel, type SignalInput, type SignalMarker } from './interface';
import { SECRET_SIGNAL_KNOBS as K } from './knobs';

/** Her own few words: no control characters, no brackets of any marker, cut (as her alarms' notes). */
const cleanWords = (text: unknown, max: number): string =>
  Array.from(String(text ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').replace(/[<>⟦⟧⟪⟫【】〖〗|]/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, max).join('').trim();

export const SIGNAL_MARK_WORD = 'signal';
const KEYS = new Set(['when', 'do', 'feel', 'means', 'say', 'drop']);
const has = <T extends string>(list: readonly T[], value: string | undefined): value is T => value !== undefined && (list as readonly string[]).includes(value);

export function parseSignalMarker(body: unknown): SignalMarker | null {
  if (typeof body !== 'string') return null;
  const parts = body.split('|').map(part => part.trim());
  if (parts.shift()?.toLowerCase() !== SIGNAL_MARK_WORD) return null;
  const fields = new Map<string, string>();
  for (const part of parts) {
    const eq = part.indexOf('='), key = part.slice(0, eq).trim().toLowerCase(), value = part.slice(eq + 1).trim();
    if (eq <= 0 || !KEYS.has(key) || fields.has(key) || !value) return null;
    fields.set(key, value);
  }
  const drop = fields.get('drop');
  if (drop !== undefined) return fields.size === 1 && /^[1-9]$/u.test(drop) ? { kind: 'drop', which: Number(drop) } : null;
  const input = fields.get('when')?.toLowerCase(), act = fields.get('do')?.toLowerCase() ?? 'hush-pinky', feel = fields.get('feel')?.toLowerCase() ?? 'other';
  const means = cleanWords(fields.get('means'), K.meansChars), say = cleanWords(fields.get('say'), K.sayChars);
  if (!has(SIGNAL_INPUTS, input) || !means || !say) return null;
  // A hand or a feeling she names in a word of her own is no reason to lose what you agreed on: the usual one stands in.
  return { kind: 'set', spec: { input, act: has(SIGNAL_ACTS, act) ? act : 'hush-pinky', feel: has(SIGNAL_FEELS, feel) ? feel : 'other', means, say } };
}

/** One kept signal, checked (a file is not trusted); null: left out. */
export function readSignal(value: unknown): SecretSignal | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>, count = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const means = cleanWords(v.means, K.meansChars), say = cleanWords(v.say, K.sayChars);
  if (typeof v.id !== 'string' || !/^[A-Za-z0-9-]{1,60}$/u.test(v.id) || !means || !say || !count(v.at)) return null;
  if (!has(SIGNAL_INPUTS, v.input as string) || !has(SIGNAL_ACTS, v.act as string) || !has(SIGNAL_FEELS, v.feel as string)) return null;
  return { id: v.id, input: v.input as SignalInput, act: v.act as SignalAct, feel: v.feel as SignalFeel, means, say, at: v.at, used: count(v.used) ? Math.floor(v.used) : 0, lastAt: count(v.lastAt) ? v.lastAt : 0 };
}
