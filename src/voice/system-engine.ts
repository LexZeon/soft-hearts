/**
 * The system voice has one queue and no way to take a single utterance out of it: speechSynthesis.cancel() empties it. So a short
 * sound (her "嗯…", "啊～") may only cancel when the queue can hold nothing but itself. Everything in this window that hands the
 * engine an utterance goes through here, so a sound can tell whether anything came after it.
 */
let lastHanded: SpeechSynthesisUtterance | null = null;

export function handToSystemEngine(utterance: SpeechSynthesisUtterance): void {
  lastHanded = utterance;
  speechSynthesis.speak(utterance);
}

/** cancel() empties the queue: nothing handed before it is there any more, so its owner does not clear the queue a second time. */
export function clearSystemEngine(): void {
  lastHanded = null;
  speechSynthesis.cancel();
}

/** Something is speaking or queued: a short sound never queues behind it. */
export function systemEngineBusy(): boolean {
  return speechSynthesis.speaking === true || speechSynthesis.pending === true;
}

/**
 * cancel() can take only `utterance`: nothing was handed after it, and nothing waits behind the front of the queue. The first
 * half matters because an utterance that was cancelled may report nothing back (Blink drops its queue), so its owner can still
 * believe it is there while hers is the one speaking.
 */
export function onlyInSystemEngine(utterance: SpeechSynthesisUtterance): boolean {
  return lastHanded === utterance && speechSynthesis.pending !== true;
}

/** Takes back an utterance the engine has not begun, if it is the only one there: nothing sounds, and nothing was handed after it. */
export function takeBackFromSystemEngine(utterance: SpeechSynthesisUtterance): boolean {
  if (lastHanded !== utterance || speechSynthesis.speaking === true) return false;
  clearSystemEngine();
  return true;
}
