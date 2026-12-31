// The status line of voice input (moved from MediaInput.ts, 2026-12-26, docs/claude/2026-12-25-night-splitsenses.md): which of
// shared/voice's sentences is shown, and how long one that was just said (nothing heard) stays over the routine refreshes.
import { t } from '../../shared/foundation/ui-language';
import type { VoiceUiKey } from '../../shared/voice';

export class VoiceStatusLine {
  private hold: { key: VoiceUiKey; until: number } | null = null;
  private text = '';
  private key: VoiceUiKey | '' = '';

  constructor(private readonly shown: (text: string) => void) {}

  /** Say this and keep it for a while. */
  keep(key: VoiceUiKey): void {
    this.hold = { key, until: performance.now() + 8000 };
    this.report(key);
  }
  /** Nothing is kept any more (voice input stops). */
  release(): void { this.hold = null; }
  /** The same line again, in the language of now. */
  refresh(): void { this.report(this.key); }

  report(key: VoiceUiKey | ''): void {
    // The routine "listening" refresh of every audio chunk must not wipe a sentence that was just said (it would last 85 ms).
    if (this.hold && key !== this.hold.key) {
      if (performance.now() >= this.hold.until || key === '') this.hold = null;
      else if (key === 'voice.capture.listening' || key === 'voice.capture.quiet' || key === 'voice.capture.queued' || key === 'voice.capture.holdT' || key === 'voice.capture.holding' || key === 'voice.capture.reading') return;
      else this.hold = null;
    }
    this.key = key;
    const text = key ? t(key) : '';
    if (text === this.text) return;
    this.text = text;
    this.shown(text);
  }
}
