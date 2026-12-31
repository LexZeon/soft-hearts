/**
 * 2026-12-21: an audio graph that only listens (the microphone, the computer's sound) and never plays. A plain `new AudioContext()` opens the
 * system's output device although nothing is heard from it: on a sleeping device that froze the window for up to 13 s when a call began, and the
 * graph then hung on headphones coming and going. `sinkId: none` gives the graph a clock of its own and no device, so nothing that happens to the
 * outputs can reach what she hears. Same rate and the same chunks (measured with Chromium's fake microphone: 35 of 35 in 3 s, built in 1 ms instead of 21).
 *
 * 2026-12-22: even `sinkId: none` asks the sound service when it is built, and after an idle spell that froze her page for 10 s (measured). So it is
 * built only once the service answers (src/voice/sound-ready.ts). `ready`: a wait the caller started earlier, beside opening its device.
 */
import { soundServiceReady } from '../voice';

export async function listeningContext(ready: Promise<void> = soundServiceReady()): Promise<AudioContext> {
  await ready;
  try { return new AudioContext({ sinkId: { type: 'none' } } as AudioContextOptions); } catch { return new AudioContext(); } // an older shell: as before
}
