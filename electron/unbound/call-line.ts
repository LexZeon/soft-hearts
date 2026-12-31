/**
 * The call, as her full-screen page sees it (docs/claude/2026-12-30-fullscreen-call.md): where it stands, in the words both windows use
 * (shared/voice/voice-call.ts CallSays; null: none), and the one thing the page can ask: hang up. The page never starts a call here.
 * Electron-free so tests drive it.
 */
import { UNBOUND_EVENTS, UNBOUND_REQUESTS } from '../../shared/unbound/scene';
import { isCallSays, type CallSays } from '../../shared/voice';
import type { UnboundWindowLike } from './host-ports';

export interface CallLineHost {
  /** Sent to her shown window; nobody while she is not out. */
  send(channel: string, value: CallSays | null): void;
  /** This is the window she is shown in now. */
  isShown(win: UnboundWindowLike): boolean;
  /** The user pressed 「挂断」 beside her. */
  hangUp(): void;
}

export class UnboundCallLine {
  private says: CallSays | null = null;
  constructor(private readonly host: CallLineHost) {}
  /** Every change of the call, kept until she is out. */
  set(next: unknown): void {
    const says = isCallSays(next) ? next : null;
    if (says === this.says) return;
    this.says = says;
    this.host.send(UNBOUND_EVENTS.callLine, says);
  }
  /** She shows now: what changed while her page loaded was sent to nobody, so say where it stands again. */
  resend(): void { this.host.send(UNBOUND_EVENTS.callLine, this.says); }
  /** The page asks where it stands (on load), or, with `true`, to hang up; only a call that is there is hung up. */
  register(handle: (channel: string, operation: (win: UnboundWindowLike, ...args: unknown[]) => unknown) => void): void {
    handle(UNBOUND_REQUESTS.call, (win, hangUp) => {
      if (hangUp === true && this.says && this.host.isShown(win)) this.host.hangUp();
      return this.says;
    });
  }
}
