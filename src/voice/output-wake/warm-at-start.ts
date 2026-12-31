/**
 * Whether a window builds its audio context at startup, while her model loads (src/wiring/voice-wiring.ts `warmAudioOutput`).
 *
 * 2026-11-05: building an AudioContext could block the window for seconds, so it is built once, early, and only where it is
 * needed. A cloud voice plays on it. 2026-12-09 (I-286 step 5, user "行"): the free system voice needs it too. The system
 * voice opens its own stream, but the inaudible wake tone (./wake.ts, I-150) and the typing wake play on this window's
 * context. A window without one never woke the sleeping sound device, so after it slept her first sentence in the
 * system voice started 8-24 s late on the user's machine. The build is cheap since 2026-12-01 (../media-wake.ts plays an
 * inaudible element first: ~50 ms instead of 13 s).
 *
 * Read-aloud off: nothing to play, nothing built. The system voice at volume 0: the wake is never asked for
 * (VoiceOutput.wake), so nothing is built for it either.
 */
import { isPlayerTtsProvider } from '../../../shared/voice';

export function warmsAtStart(voice: { enabled: boolean; volume: number }, provider: string | null): boolean {
  if (!voice.enabled || !provider) return false;
  if (isPlayerTtsProvider(provider)) return true; // I-288 batch 2: her instrument voice plays on the same player as a cloud voice
  return provider === 'system' && voice.volume > 0;
}

/**
 * What a send does to this window's output before she answers (VoiceOutput.prewarm).
 *
 * 2026-12-09 (DeepSeek AKIMBO4 F20): the startup choice above is made once, from the settings of that moment. When read-aloud
 * was turned on, or the system voice raised from volume 0, only after startup, the window had no context. Nothing on the
 * system voice's path built one (the wake never builds, ../audio-output.ts), so the 8-24 s delay stayed for the whole
 * session. Now a send builds it then, before her reply, wherever startup would have.
 *
 * - A cloud voice (and since I-288 batch 2 her instrument voice, on the same player) resumes its context (`prewarm`), as it has since 2026-11-05.
 * - Building twice is a no-op (`warm` keeps the context it has).
 * - The same answer as startup: read-aloud off gives nothing here too (AKIMBO5 F30). The send never reached this with
 *   read-aloud off anyway (src/wiring/voice-wiring.ts asks `settings.voice.enabled` first), so nothing a user hears changed.
 *   The two choices no longer disagree when read on their own.
 *
 * Still late: her first line on her own after such a change, with no send before it.
 */
export function warmOnSend(voice: { enabled: boolean; volume: number }, provider: string | null): 'prewarm' | 'warm' | null {
  if (!warmsAtStart(voice, provider)) return null;
  return provider && isPlayerTtsProvider(provider) ? 'prewarm' : 'warm';
}
