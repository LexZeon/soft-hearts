/**
 * I-271: the user's full-screen camera, the host's side for one character on stage (docs/claude/2026-12-23-camera-unbound.md). Her page asks what
 * is kept and says what the user set; it is kept once for everyone and the other pages hear it. A click in the small panel goes to the page of
 * the one whose box it is. When the user brought the camera clearly nearer, her mood may have her take a step (answer.ts), by her own walk:
 * the camera itself is never written by anything of hers.
 */
import { CAMERA_VIEW_EVENT, CAMERA_VIEW_KNOBS, CAMERA_VIEW_REQUEST, answerToLook, cameraViewOn, parseCameraAsk, type CameraKept, type CameraTell, type LookedAnswer } from '../../../shared/unbound/camera-view';
import { CAMERA_CLICKS } from '../../../shared/unbound/camera-view/messages';
import { herMoodNow, type HerMoodSource } from '../../../shared/mood';
import type { UnboundCameraStore } from './store';

export interface CameraBridgeHost<W> {
  shown(): W | null;
  send(win: W, channel: string, value: unknown): void;
  store(): UnboundCameraStore | null;
  /** She comes out beside someone already there: the camera is theirs too, so it is not fitted to her. */
  beside?(): boolean;
  /** Her mood now, against her own baseline (the one her own life reads; herMoodNow checks it). */
  mood(): unknown;
  /** Her own step (shared/unbound/life/host.ts looked); false: not now. */
  step(answer: LookedAnswer): boolean;
  clock(): number;
  /** Runs once after a while; the answer calls it off. */
  later(run: () => void, ms: number): () => void;
}
/** She was in the middle of some small thing of hers (a shift of weight, a glance): asked again a moment later, a few times. */
const ASK_AGAIN = { times: 6, ms: 1000 };
type Handle<W> = (channel: string, operation: (win: W, ...args: unknown[]) => unknown) => void;

export class UnboundCameraBridge<W> {
  private answeredAt = -Infinity;
  private stop: (() => void) | null = null;
  private notYet: (() => void) | null = null;
  constructor(private readonly host: CameraBridgeHost<W>) {}

  readonly channel = CAMERA_VIEW_REQUEST;
  register(handle: Handle<W>): void {
    if (!cameraViewOn()) return;
    handle(CAMERA_VIEW_REQUEST, async (win, value) => {
      const ask = parseCameraAsk(value), store = this.host.store();
      if (!ask || !store) return null;
      if (ask.type === 'get') { this.listen(store); const kept: CameraKept = await store.load(); return this.host.beside?.() ? kept : { ...kept, fit: true }; }
      if (this.host.shown() !== win) return null; // only the page she is seen in is the user's hand
      store.set(ask.setup, this);
      this.notYet?.(); this.notYet = null; // moved again: what she would have done was for the picture before
      // First the camera comes to rest, then she notices: her step is seen as hers, not as more of the camera.
      if (ask.nearer) this.soon(win, CAMERA_VIEW_KNOBS.answerAfterS * 1000, ASK_AGAIN.times);
      return null;
    });
  }
  /** A click in the small panel ('half', 'full', 'low', 'reset', 'edit'); false: she is not out, or an unknown word. */
  click(what: unknown): boolean {
    const win = this.host.shown();
    if (!cameraViewOn() || !win || !CAMERA_CLICKS.includes(what as never)) return false;
    this.host.send(win, CAMERA_VIEW_EVENT, { type: 'do', what } as CameraTell);
    return true;
  }
  dispose(): void { this.stop?.(); this.stop = null; this.notYet?.(); this.notYet = null; }

  private listen(store: UnboundCameraStore): void {
    this.stop ??= store.subscribe((setup, from) => { const win = this.host.shown(); if (from !== this && win) this.host.send(win, CAMERA_VIEW_EVENT, { type: 'setup', setup } satisfies CameraTell); });
  }
  private soon(win: W, ms: number, again: number): void {
    this.notYet = this.host.later(() => { this.notYet = null; if (this.host.shown() === win && !this.looked() && again > 0) this.soon(win, ASK_AGAIN.ms, again - 1); }, ms);
  }
  /** False: she would, but not at this moment. */
  private looked(): boolean {
    const now = this.host.clock();
    if (now - this.answeredAt < CAMERA_VIEW_KNOBS.answerGapMinutes * 60_000) return true;
    const answer = answerToLook(herMoodNow(this.host.mood() as HerMoodSource | null));
    if (!answer) return true;
    if (!this.host.step(answer)) return false;
    this.answeredAt = now; return true;
  }
}
/** The one the host of her window holds (electron/unbound/host.ts): what it reads of the host, in one place. */
export function hostCamera<W>(shown: () => W | null, send: (win: W, channel: string, value: unknown) => void, ports: () => { cameraStore?: UnboundCameraStore; cameraBeside?: true; life?: { gazeMood?(): unknown } },
  life: () => { looked(answer: LookedAnswer): boolean } | null | undefined): UnboundCameraBridge<W> {
  return new UnboundCameraBridge<W>({ shown, send, store: () => ports().cameraStore ?? null, beside: () => ports().cameraBeside === true, mood: () => ports().life?.gazeMood?.() ?? null, step: answer => life()?.looked(answer) ?? false, clock: () => Date.now(),
    later: (run, ms) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); } });
}
