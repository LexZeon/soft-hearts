/**
 * A call opens the microphone the way its own switch does (MediaRuntime.update), and says why when it stays closed.
 * It first waits until the recogniser's startup check has answered: right after the app starts nobody knows yet whether
 * the recogniser is installed, and a call pressed in that moment used to be told "it may not be installed" (2026-12-21).
 */
import type { MediaOwner, RuntimeState, VoiceRefusal } from '../../../shared/foundation/runtime-state';

export interface CallMicrophonePorts {
  readonly media: { readonly state: RuntimeState; update(value: unknown, owner: MediaOwner, resolveVoiceOwner?: (requested: MediaOwner) => MediaOwner): RuntimeState };
  readonly audioCapture: { selectChatOwner(requested: MediaOwner): MediaOwner } | null;
  readonly localAsr: { whenKnown(): Promise<void> } | null;
}

/** True when voice input is on for this window; else the recogniser's own reason, or false when none is known. */
export async function openCallMicrophone(ports: CallMicrophonePorts, owner: MediaOwner, changed: (previous: RuntimeState) => void, wanted: () => boolean = () => true): Promise<boolean | VoiceRefusal> {
  await ports.localAsr?.whenKnown();
  if (!wanted()) return false; // hung up while it waited: the microphone is not opened at all
  const previous = { ...ports.media.state };
  let next: RuntimeState;
  try { next = ports.media.update({ voiceInput: true }, owner, value => ports.audioCapture?.selectChatOwner(value) ?? value); }
  catch { return false; }
  try { changed(previous); }
  catch {
    // Privacy: a call that did not start leaves no microphone open. One that was on before it stays as it was.
    if (!previous.voiceInput && next.voiceInput) {
      const opened = { ...ports.media.state };
      ports.media.update({ voiceInput: false }, opened.voiceOwner ?? owner);
      try { changed(opened); } catch { /* the host's state is closed all the same */ }
    }
    return false;
  }
  return next.voiceInput === true || (next.voiceRefused ?? false);
}
