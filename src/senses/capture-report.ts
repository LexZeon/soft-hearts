/** One capture's numbers for the experience journal (moved from MediaInput.ts on 2026-12-27, its 40 KB limit): how it ended, and the report to the host. Numbers only. */
import { VoiceCaptureStats } from '../voice';

export class CaptureReport extends VoiceCaptureStats {
  /** How the capture open now ends when it is closed. */
  ends: 'stopped' | 'failed' = 'stopped';
  tell(end: 'stopped' | 'no-sound' | 'failed', threshold: number): void {
    const report = this.report(end, threshold);
    if (report) try { void window.desktop.noteJournalFact('voice-capture', report).catch(() => {}); } catch { /* journal only */ }
  }
}
