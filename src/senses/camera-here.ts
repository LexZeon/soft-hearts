// Whether this window holds the camera (moved out of MediaInput.ts, 2026-12-28, docs/claude/2026-12-28-call-when-locked.md): 「发图片」 on, this
// window its owner, and the screen not locked by the user. The stream itself is camera-share.ts.
import type { RuntimeState } from '../../shared/foundation/runtime-state';
import { CameraShare } from './camera-share';
import { endCameraSnapshot } from './capture';

export interface CameraHerePorts {
  readonly windowKind: 'controls' | 'pet'; // no-pet-ok: the window kind every owner field carries
  /** It stopped by itself, or could not be opened. */
  failed(error: unknown): void;
  /** What to say of the camera; '' once it is closed, whoever closed it: the line must not go on saying it is on. */
  status(text: string): void;
}

export class CameraHere {
  private wanted = false;
  private disposed = false;
  private revision = 0;
  /** I-036 「发图片」: the small frame kept ready at the host; stopped while the user said "别看" (`cameraHeld`). */
  private held = false;
  private readonly share: CameraShare;

  constructor(private readonly ports: CameraHerePorts) {
    this.share = new CameraShare({ active: revision => this.active(revision), glanceWanted: () => !this.disposed && this.wanted && !this.held,
      fail: (error, revision) => this.fail(error, revision), status: text => ports.status(text) });
  }

  private active(revision: number): boolean { return !this.disposed && this.wanted && revision === this.revision; }

  /** The host's switches as they are now. Only 「发图片」 opens the stream here (I-036); 「姿势识别」 owns the camera in its own hidden window and gives this window nothing. */
  apply(state: RuntimeState): Promise<void> | null {
    if (this.disposed) return null;
    if (state.locked === true) endCameraSnapshot(); // privacy: a snapshot under way lets the camera go too
    // Privacy: behind a screen the user locked the device itself is closed; unlocked, only what is still switched on opens again.
    const wanted = state.cameraSharing && state.cameraImages === true && state.cameraOwner === this.ports.windowKind && state.locked !== true;
    this.held = state.cameraHeld === true;
    let opening: Promise<void> | null = null;
    if (wanted !== this.wanted) {
      this.wanted = wanted;
      const revision = ++this.revision;
      this.share.stop();
      if (wanted) opening = this.share.start(revision); else this.ports.status('');
    }
    this.share.syncGlance();
    return opening;
  }

  /** I-190: another camera was chosen while 「发图片」 holds one here: the same switch, a fresh stream from the chosen camera (one still opening is dropped). */
  again(): void {
    if (!this.wanted || this.disposed) return;
    const revision = ++this.revision;
    this.share.stop();
    void window.desktop.publishCameraFrame(null)?.catch(() => {});
    void this.share.start(revision);
  }

  dispose(): void { this.disposed = true; this.wanted = false; this.revision++; this.share.stop(); }

  private fail(error: unknown, revision: number): void {
    if (!this.active(revision)) return;
    this.wanted = false; this.revision++; this.share.stop(); this.ports.status('');
    this.ports.failed(error);
  }
}
