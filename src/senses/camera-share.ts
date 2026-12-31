// 「发图片」's camera in this window (moved from MediaInput.ts, 2026-12-26, docs/claude/2026-12-25-night-splitsenses.md): the stream from
// the chosen camera, one fresh frame for each request from the host, and the small frame kept ready (camera-glance-sampler.ts).
// MediaInput decides when: whether this window holds the camera (applyRuntime) and under which revision.
import { CAMERA_GONE } from '../../shared/foundation/camera-gone-text';
import { uiText } from '../foundation/ui-language';
import { GlanceSampler } from './camera-glance-sampler';
import { openCamera } from './camera-choice'; // I-190: the chosen camera
import { cameraJpeg, newSample } from './camera-frame';
import { stopStream, watchTracks } from './media-tracks';

export interface CameraShareHost {
  /** This revision's camera is still the one wanted here. */
  active(revision: number): boolean;
  /** The small frame may be kept ready now: the camera is wanted here and the user has not said "别看". */
  glanceWanted(): boolean;
  fail(error: unknown, revision: number): void;
  status(text: string): void;
}

export class CameraShare {
  private readonly glance = new GlanceSampler({ video: () => this.stream && this.video?.videoWidth ? this.video : null,
    publish: dataUrl => window.desktop.publishCameraFrame(dataUrl) });
  private stream: MediaStream | null = null;
  private releaseListeners: (() => void) | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private releaseSamples: (() => void) | null = null;
  private pending: { revision: number; id: string } | null = null;
  private readonly samples = new Set<string>();

  constructor(private readonly host: CameraShareHost) {}

  async start(revision: number): Promise<void> {
    try {
      const stream = await openCamera({ width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 } });
      if (!this.host.active(revision)) { stopStream(stream); return; }
      this.stream = stream;
      this.releaseListeners = watchTracks(stream, () => this.host.fail(new Error(uiText(CAMERA_GONE)), revision));
      const video = this.video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.srcObject = stream;
      await video.play();
      if (!this.host.active(revision)) return;
      // Each message/attention event asks for one fresh frame. There is no camera
      // polling timer or unsolicited frame on enable.
      this.releaseSamples = window.desktop.onCameraSample?.(id => void this.publishFrame(revision, id)) ?? null;
      this.host.status(uiText("摄像头共享已开启"));
      this.syncGlance();
    } catch (error) { this.host.fail(error, revision); }
  }

  private async publishFrame(revision: number, id: string): Promise<void> {
    const video = this.video;
    if (!this.host.active(revision) || !this.stream || !video?.videoWidth || !video.videoHeight
      || !newSample(this.samples, id)) return;
    if (this.pending) return;
    const pending = this.pending = { revision, id };
    try {
      let dataUrl = cameraJpeg(video, this.canvas ??= document.createElement("canvas"));
      if (!this.host.active(revision) || this.pending !== pending) return;
      const published = window.desktop.publishCameraSample(id, dataUrl);
      dataUrl = "";
      await published;
    } catch {
      // A cancelled/expired host request is not a camera device failure. Keep the
      // explicitly enabled stream available for the next user/attention event.
      if (this.host.active(revision) && this.pending === pending)
        this.host.status(uiText("此次摄像头画面未能提交，等待下一次消息。"));
    } finally {
      if (this.canvas) this.canvas.width = this.canvas.height = 1;
      if (this.pending === pending) this.pending = null;
    }
  }

  syncGlance(): void {
    this.glance.sync(this.host.glanceWanted() && !!this.stream && !!this.video);
  }

  stop(): void {
    this.glance.sync(false);
    this.releaseListeners?.(); this.releaseListeners = null;
    this.releaseSamples?.(); this.releaseSamples = null;
    this.pending = null;
    if (this.video) { this.video.pause(); this.video.srcObject = null; }
    if (this.canvas) this.canvas.width = this.canvas.height = 1;
    this.video = this.canvas = null;
    stopStream(this.stream); this.stream = null;
  }
}
