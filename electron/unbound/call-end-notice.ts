/**
 * 2026-12-21 (docs/claude/2026-12-21-call-end-reason.md): out on the full screen her companion window is hidden, so a call that ends by
 * itself says why beside her (UnboundHost.notice, a few seconds, no focus, no click). It listens to every broadcast
 * (electron/wiring/shell-wiring.ts); the host does nothing when she is not out. Electron-free.
 */
import { callEndLine, type VoiceCallView } from '../../shared/voice';
import { t } from '../../shared/foundation/ui-language';

export class UnboundCallEnd {
  private wasOn = false;
  constructor(private readonly ports: { notice(text: string): void }) {}
  broadcast(channel: string, value: unknown): void {
    if (channel !== 'desk:voice-call' || !value || typeof value !== 'object') return;
    const view = value as Pick<VoiceCallView, 'on' | 'ended'>;
    const line = callEndLine(this.wasOn, view);
    this.wasOn = view.on === true;
    if (line) this.ports.notice(t(line));
  }
}
