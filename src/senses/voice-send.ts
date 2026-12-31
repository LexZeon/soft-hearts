// The sentences cut from the microphone, handed to recognition one at a time and in order (moved from MediaInput.ts, 2026-12-26,
// docs/claude/2026-12-25-night-splitsenses.md). At most three clips wait; a marker without sound (finish-speaking) keeps its place among
// them. One that belongs to a capture that is over, or that the call has moved on from, is dropped without ending anything.
import { t } from '../../shared/foundation/ui-language';
import type { OnWaySaid, VoiceCaptureBinding } from '../../shared/voice';

export interface VoiceSendHost {
  /** This revision's voice input is still on in this window. */
  active(revision: number): boolean;
  /** The binding is the open capture's (voice-bindings.ts). */
  owns(binding: VoiceCaptureBinding): boolean;
  current(): VoiceCaptureBinding | null;
  /** The call has moved on from this capture. */
  isLeft(binding: VoiceCaptureBinding): boolean;
  /** A clip is about to go to recognition. */
  handedIn(): void;
  fail(error: unknown): void;
}

export class VoiceSend {
  private captureSeq = 0;
  private pcmQueue: Array<{ wav: ArrayBuffer | null; revision: number; binding: VoiceCaptureBinding; onWay?: OnWaySaid }> = [];
  private finishing = false;
  private sendingPcm = false;
  private drainPromise: Promise<void> = Promise.resolve();

  constructor(private readonly host: VoiceSendHost) {}

  /** A finish-speaking marker waits to be answered. */
  get finishQueued(): boolean { return this.finishing; }
  /** No room for another clip. */
  get full(): boolean { return this.pcmQueue.filter(value => value.wav !== null).length >= 3; }
  push(wav: ArrayBuffer, revision: number, binding: VoiceCaptureBinding, onWay?: OnWaySaid): void { this.pcmQueue.push({ wav, revision, binding, ...(onWay ? { onWay } : {}) }); }
  pushFinish(revision: number, binding: VoiceCaptureBinding): void { this.finishing = true; this.pcmQueue.push({ wav: null, revision, binding }); }
  /** Another capture: its clips are numbered from the start. */
  newCapture(): void { this.captureSeq = 0; }
  /** Voice input stops here: nothing waiting is sent. */
  clear(): void { this.pcmQueue = []; this.finishing = false; }

  drain(): Promise<void> {
    if (this.sendingPcm) return this.drainPromise;
    this.sendingPcm = true;
    this.drainPromise = (async () => {
      let continueNewScope = false;
      try {
        while (this.pcmQueue.length) {
          const item = this.pcmQueue[0];
          if (!this.host.active(item.revision) || !this.host.owns(item.binding)) { this.pcmQueue.shift(); continue; }
          if (item.wav === null) {
            const accepted = await window.desktop.signalVoiceCapture(item.binding.captureSessionId, 'finish-speaking');
            if (!this.host.active(item.revision) || !this.host.owns(item.binding)) {
              continueNewScope = this.host.current() !== null && this.host.current() !== item.binding; return;
            }
            if (!accepted && !this.host.isLeft(item.binding)) throw Error(t('voice.capture.finishFailed'));
            this.finishing = false; this.pcmQueue.shift(); continue;
          }
          this.host.handedIn();
          const receipt = await window.desktop.submitVoicePcm({ captureSessionId: item.binding.captureSessionId,
            captureSeq: this.captureSeq + 1, wav: item.wav, ...(item.onWay ? { onWay: item.onWay } : {}) }).catch(error => { if (this.host.isLeft(item.binding)) return null; throw error; });
          if (!this.host.active(item.revision) || !this.host.owns(item.binding)) {
            continueNewScope = this.host.current() !== null && this.host.current() !== item.binding; return;
          }
          if (!receipt || this.host.isLeft(item.binding)) { this.pcmQueue.shift(); continue; } // I-298: numbered and answered for by nobody
          if (receipt.state === 'rejected') throw Error(t('voice.capture.rejected', { reason: receipt.reason }));
          this.captureSeq++; this.pcmQueue.shift();
        }
      } finally {
        this.sendingPcm = false;
        if (continueNewScope && this.pcmQueue.length && this.host.current())
          queueMicrotask(() => { void this.drain().catch(error => this.host.fail(error)); });
      }
    })();
    return this.drainPromise;
  }
}
