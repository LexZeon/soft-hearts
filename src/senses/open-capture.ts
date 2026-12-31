// Opening a window's capture while her reply is still being written (moved from src/senses/MediaInput.ts on 2026-12-21, its 40 KB limit).
import { VOICE_OPEN_AFTER_REPLY, VOICE_OPEN_WAIT_MS, type VoiceCaptureBinding } from '../../shared/voice';

/**
 * Her reply is still being written (turning voice input on mid-chat stopped her and then itself):
 * the switch stays on, the status says she is finishing (`waiting`), and the capture opens as soon as the reply is done.
 */
export async function openCaptureAfterReply(wanted: () => boolean, waiting: () => void): Promise<VoiceCaptureBinding | null> {
  const started = performance.now();
  for (;;) {
    try { return await window.desktop.openVoiceCapture(); }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes(VOICE_OPEN_AFTER_REPLY) || performance.now() - started > VOICE_OPEN_WAIT_MS) throw error;
    }
    if (!wanted()) return null;
    waiting();
    await new Promise(resolve => setTimeout(resolve, 400));
    if (!wanted()) return null;
  }
}
