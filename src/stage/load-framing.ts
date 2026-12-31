/**
 * 「载入」 in the control window (2026-12-22, docs/claude/2026-12-22-load-framing-jump.md): its preview loads the picked model and then
 * frames it, and that camera used to reach her window only after she had faded in there with the one before, so she jumped larger. The
 * control window says so as soon as the file is picked; her window frames that model the same way before her first frame of it. The
 * framing is still the control window's to decide and to save: her window saves nothing, unless the control window then says its preview
 * framed nothing (closed or minimized while it loaded). A same-origin channel between the two windows, as the other relays.
 */
import type { CameraConfig } from '../../shared/foundation/settings';

/** How a model picked with 「载入」 is framed: the preview does it, and her window does the same ahead of it. */
export const LOADED_MODEL_PRESET = 'portrait';

export interface LoadFraming {
  /** The picked model (settings.model.url). */
  url: string;
  /** Width to height of the control window's preview, which the framing is computed for. */
  aspect: number;
  /** The camera it was picked under: any other camera in her window means the framing landed, or one was set since. */
  from: CameraConfig;
}
/** The control window's preview framed nothing after all: her window saves what it took. */
export interface LoadNotFramed { url: string; notFramed: true }
export type LoadFramingNote = LoadFraming | LoadNotFramed;

const CHANNEL = 'soft-hearts-load-framing-v1';
const open = (): BroadcastChannel | null => { try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null; } catch { return null; } };
function post(note: LoadFramingNote): void {
  const channel = open();
  if (!channel) return; // she is framed when the camera arrives, as before
  channel.postMessage(note);
  channel.close(); // what was posted is still delivered
}

export function readLoadFraming(value: unknown): LoadFramingNote | null {
  const note = value as (Partial<LoadFraming> & { notFramed?: unknown }) | null, from = note?.from;
  if (!note || typeof note.url !== 'string' || !note.url) return null;
  if (note.notFramed === true) return { url: note.url, notFramed: true };
  if (!Number.isFinite(note.aspect) || !(note.aspect! > 0) || !from) return null;
  if (![from.yaw, from.pitch, from.distance, from.targetX, from.targetY, from.fov].every(Number.isFinite)) return null;
  return { url: note.url, aspect: note.aspect!, from };
}

let picks = 0;
/**
 * The control window, once the file is picked. `preview`: the element its stage draws in (measured as the stage measures itself). Call
 * what comes back with what framing the preview gave: nothing (and no later pick) means her window keeps the framing it took.
 */
export function announceLoadFraming(url: string, preview: { clientWidth: number; clientHeight: number }, from: CameraConfig): (framed: unknown) => void {
  const pick = ++picks;
  post({ url, aspect: Math.max(1, preview.clientWidth) / Math.max(1, preview.clientHeight), from });
  return framed => { if (!framed && pick === picks) post({ url, notFramed: true }); };
}

/** Her window. Returns how to stop listening. */
export function followLoadFraming(apply: (note: LoadFramingNote) => void): () => void {
  const channel = open();
  if (channel) channel.onmessage = event => { const note = readLoadFraming(event.data); if (note) apply(note); };
  return () => channel?.close();
}
