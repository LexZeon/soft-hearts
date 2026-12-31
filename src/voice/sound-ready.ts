/**
 * 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): wait for Windows' sound service without stopping the window.
 *
 * After the sound devices have been idle, the first thing that touches the service waits for it to come up (10 to 20 s on the user's machine).
 * Asked through `new AudioContext()` that wait is spent ON the window's thread: she freezes for 10 s, also in the middle of a call. Asked through
 * an inaudible media element it is spent in the background (./media-wake.ts, measured: the window never stops). So whoever is about to build a
 * graph asks here first, and builds when this resolves.
 *
 * The element is still playing when the waiter builds (a graph built while it plays is what ./media-wake.ts measured) and stops about a second later:
 * nothing is kept awake (an open audio stream keeps Windows from sleeping). No microphone is opened.
 * It plays on the system default output, the one every new context opens on; the user's 「听」 list is not touched.
 */
import { defaultAudioTimers } from './audio-output';
import { createInaudibleElement, inaudibleSupported, MediaWake } from './media-wake';

let shared: MediaWake | null = null;
let waiting: Promise<void> | null = null;

/** How long the element goes on after the answer: the waiters build in the same turn. */
const STOP_AFTER_MS = 1_000;

/** Whether the system's speaker is awake (src/senses/speaker-wait.ts): an element of its own on it, stopped by the caller at any time. No context, no microphone. */
export function askSpeaker(): { awake: Promise<boolean>; stop(): void } {
  const media = new MediaWake({ supported: inaudibleSupported, create: createInaudibleElement, now: () => performance.now(), timers: defaultAudioTimers });
  return { awake: media.hold(), stop: () => media.release() };
}

/** Resolves when the sound service answers (on a warm machine in about 0.2 s), or after the element's limit. Never rejects. */
export function soundServiceReady(media: MediaWake = shared ??= new MediaWake({ supported: inaudibleSupported, create: createInaudibleElement, now: () => performance.now(),
  timers: defaultAudioTimers }), timers = defaultAudioTimers): Promise<void> {
  return waiting ??= (media.wakeForBuild()?.then(device => { timers.set(() => { device.release(); }, STOP_AFTER_MS); }) ?? Promise.resolve()).finally(() => { waiting = null; });
}
