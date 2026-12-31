/**
 * The framing a model picked with 「载入」 is about to get (src/stage/load-framing.ts), applied in her window before her first frame of it
 * (2026-12-22, docs/claude/2026-12-22-load-framing-jump.md). window-stage.ts asks only while she is not on screen. What is taken here is
 * only shown, not saved: the control window's own camera lands on it (its preview may have been resized meanwhile; its numbers count).
 */
import { LOADED_MODEL_PRESET, normalizeCamera, type LoadFraming, type LoadFramingNote } from '../../stage';
import { sameFramingCamera } from '../../../shared/stage';
import type { CameraConfig } from '../../../shared/foundation/settings';
import type { WindowView } from './window-view';

/**
 * She would stand outside the picture (the camera was set for a far larger body): shown whole instead, and not saved. The camera in the
 * settings is the user's own and is there again for the next body; only their own hand changes it.
 */
export class WindowBodyFit {
  private fitted: { url: string; from: CameraConfig; shown: CameraConfig | null } | null = null;

  fit(view: WindowView, url: string, fov: number): void {
    const fitted = this.fitted = { url, from: structuredClone(view.config), shown: null as CameraConfig | null };
    view.frame('full', fov, undefined, false);
    fitted.shown = structuredClone(view.config);
  }
  /** A framing was asked for by name (「全身」, a chat command): that one is the user's. */
  forget(): void { this.fitted = null; }
  /** What the host is told her camera is: the saved one, which a framing command is checked against. */
  saved(camera: CameraConfig): CameraConfig {
    return this.fitted && (!this.fitted.shown || sameFramingCamera(camera, this.fitted.shown)) ? structuredClone(this.fitted.from) : camera;
  }

  /** A settings pass: true while it only repeats the camera she was out of, for the same body. */
  holds(camera: CameraConfig, url: string): boolean {
    if (this.fitted && (this.fitted.url !== url || !sameFramingCamera(normalizeCamera(camera), this.fitted.from))) this.fitted = null;
    return !!this.fitted;
  }
}

export class WindowLoadFraming {
  private asked: (LoadFraming & { notFramed?: boolean }) | null = null;
  /** Taken and not decided yet: she is shown framed, the saved camera is still `from`. */
  private ahead: LoadFraming | null = null;

  /** `shown`: the model on screen now ('' for none); a note about it has nothing to frame (the same file picked again). */
  expect(note: LoadFramingNote, view: WindowView, shown: string): void {
    if (!('notFramed' in note)) { if (note.url !== shown) this.asked = note; return; }
    if (this.ahead?.url === note.url) { this.ahead = null; view.save(); }
    else if (this.asked?.url === note.url) this.asked.notFramed = true;
  }

  /** Frames `url` as the control window is about to, while the camera is still the one it was picked under. true: framed. */
  take(view: WindowView, url: string): boolean {
    const asked = this.asked;
    if (!asked || asked.url !== url) return false;
    this.asked = null;
    if (view.differs(asked.from)) return false; // the control window's camera is here already, or one was set since
    view.frame(LOADED_MODEL_PRESET, asked.from.fov, asked.aspect);
    if (asked.notFramed) view.save(); else this.ahead = asked;
    return true;
  }

  /** A settings pass: true while it only repeats the camera from before the pick, which must not undo the framing taken. */
  holds(camera: CameraConfig, url: string): boolean {
    if (this.ahead && (this.ahead.url !== url || !sameFramingCamera(camera, this.ahead.from))) this.ahead = null;
    return !!this.ahead;
  }
}
