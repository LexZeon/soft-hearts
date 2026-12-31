/**
 * I-256 捏脸力度: the host's side of "the held pull crossed a step" (src/mood/pinch-steps.ts, shared/behaviors/touch-response/strength.ts):
 * the input is read strictly (only these fields; the step is 1 or 2, nothing else), and a step is taken once per pinch, only upward, only
 * while that pinch is held (not accepted yet) and her expressions are on. A repeat, a late one, another session's or one with her
 * expressions off is quietly ignored, never an error (an error would be shown to the user). No mood, no reward.
 */
export interface PinchStepSession { id: string; mode: string; accepted: boolean; stepped?: number }

const KEYS = ['token', 'sessionId', 'type', 'id', 'step'];
const ID = /^[a-zA-Z0-9_-]{1,100}$/;

/** The step of a `cheek-step` input (throws on any other shape or value). */
export function readPinchStep(value: Record<string, unknown>): 1 | 2 {
  if (Object.keys(value).length !== KEYS.length || Object.keys(value).some(key => !KEYS.includes(key)) || typeof value.id !== 'string' || !ID.test(value.id)) throw new Error('捏脸输入字段不正确。');
  if (value.step !== 1 && value.step !== 2) throw new Error('捏脸力度台阶不正确。');
  return value.step;
}

/** Whether this step is new for the held pinch (and records it). */
export function takePinchStep(s: PinchStepSession | null, sessionId: string, step: 1 | 2, expressions: boolean): boolean {
  if (!s || s.id !== sessionId || s.mode !== 'cheek' || s.accepted || !expressions || (s.stepped ?? 0) >= step) return false;
  s.stepped = step;
  return true;
}

/**
 * A pinch's own inputs, its phase and its one report at the release: only these fields, and its `part` is her hair or not there (her cheek;
 * I-291). Throws on anything else; gives the part.
 */
export function readPinchPart(value: Record<string, unknown>): 'hair' | undefined {
  const keys = ['token', 'sessionId', 'type', ...(value.type === 'cheek' ? ['id', 'activeMs'] : ['phase'])];
  const may = [...keys, 'part', value.type === 'cheek' ? 'strength' : 'press'];
  if (keys.some(key => !Object.hasOwn(value, key)) || Object.keys(value).some(key => !may.includes(key)) || value.press !== undefined && !(typeof value.press === 'string' && ID.test(value.press)) || Object.hasOwn(value, 'part') && value.part !== 'hair')
    throw new Error('捏脸输入字段不正确。');
  return value.part === 'hair' ? 'hair' : undefined;
}
/** What the mood's record calls it (shared/mood/journal-entries.ts). */
export const pinchReason = (part: 'hair' | undefined): string => part ? '有效捏头发' : '有效捏脸';
