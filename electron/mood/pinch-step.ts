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
