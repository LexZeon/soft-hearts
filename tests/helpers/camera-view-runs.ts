/** I-271: her page tells the real bridge that you brought the camera nearer; what her own life is asked for (null: she stays where she is). */
import { UnboundCameraBridge } from '../../electron/unbound/camera-view/bridge';
import { UnboundCameraStore, type CameraStoreDeps } from '../../electron/unbound/camera-view/store';
import { setEarlyOn } from '../../shared/foundation/early-features';
import { CAMERA_VIEW_KNOBS, NEUTRAL_SETUP, type LookedAnswer } from '../../shared/unbound/camera-view';

export type Win = { id: string };
type Ask = (win: Win, value?: unknown) => Promise<unknown>;

export function cameraHost(options: { mood?: unknown; steps?: boolean; store?: UnboundCameraStore; beside?: boolean; deps?: CameraStoreDeps } = {}) {
  const win: Win = { id: 'her window' }, state = { shown: win as Win | null, now: 0, mood: options.mood ?? null }, sent: unknown[] = [], steps: LookedAnswer[] = [];
  let due: { run: () => void; at: number } | null = null;
  const store = options.store ?? new UnboundCameraStore(() => 'profile', { read: async () => { throw new Error('none'); }, write: async () => {}, remove: async () => {}, ...options.deps });
  const bridge = new UnboundCameraBridge<Win>({ shown: () => state.shown, send: (_win, _channel, value) => { sent.push(value); }, store: () => store, beside: () => options.beside === true, mood: () => state.mood,
    step: answer => { steps.push(answer); return options.steps ?? true; }, clock: () => state.now,
    later: (run, ms) => { const mine = due = { run, at: state.now + ms }; return () => { if (due === mine) due = null; }; } });
  let ask: Ask | null = null;
  setEarlyOn(['camera-unbound']);
  bridge.register((_channel, operation) => { ask = operation as Ask; });
  return { win, state, sent, steps, store, bridge, ask: (value: unknown, from: Win = win) => ask!(from, value),
    /** Time goes by; what she meant to do by then she does. */
    wait: (ms: number) => { state.now += ms; if (due && due.at <= state.now) { const { run } = due; due = null; run(); } } };
}
export async function lookedNearer(mood: unknown): Promise<LookedAnswer | null> {
  const run = cameraHost({ mood });
  try { await run.ask({ type: 'set', setup: { ...NEUTRAL_SETUP, zoom: 2, refSize: 0.5 }, nearer: true }); run.wait(BEAT_MS); return run.steps[0] ?? null; } finally { setEarlyOn([]); }
}
export const BEAT_MS = CAMERA_VIEW_KNOBS.answerAfterS * 1000;
export const GAP_MS = CAMERA_VIEW_KNOBS.answerGapMinutes * 60_000;
