/**
 * When her voice wakes this window's output, and what for (moved out of ../VoiceOutput.ts on 2026-12-23). The waking itself is ./wake.ts.
 * Read-aloud off or volume 0: nothing.
 */
import type { SharedAudioOutput } from '../audio-output';
import { warmOnSend } from './warm-at-start';

interface Voice { enabled: boolean; volume: number }
export interface SpeechWakePorts {
  audio: Pick<SharedAudioOutput, 'prewarm' | 'warm' | 'wake'>;
  /** The settings as they are now. */
  voice(): Voice;
  provider(): string | null;
  /** A preview is on or waits for the output: the user pressed for it, whatever the read-aloud switch says. */
  previewing(): boolean;
}

export class SpeechWake {
  constructor(private readonly ports: SpeechWakePorts) {}

  /** A chat is sent: a cloud voice resumes its context, the system voice builds one if it has none (no request, no sound). */
  sent(): void {
    const { audio } = this.ports;
    try { // 2026-12-09 (AKIMBO4 F20): the system voice builds its context here when startup left it none (./warm-at-start.ts)
      const step = warmOnSend(this.ports.voice(), this.ports.provider());
      if (step === 'prewarm') audio.prewarm(); else if (step === 'warm') audio.warm();
    } catch { /* Config errors surface on speak. */ }
    this.speaks();
  }

  /** I-150: she is about to speak, in this voice (a preview brings its own). */
  speaks(voice: Voice = this.ports.voice()): void {
    if (voice.enabled && voice.volume > 0) this.ports.audio.wake(true, this.holds);
  }

  /** The output is up, maybe half a minute later: reading aloud is still on, or the preview still waits. */
  private readonly holds = (): boolean => {
    if (this.ports.previewing()) return true;
    const voice = this.ports.voice(); return voice.enabled && voice.volume > 0;
  };
}
