/**
 * Which capture the microphone's sound is for when a call moves to another character (I-298; the host's side:
 * electron/voice/voice-handover.ts). The microphone stays as it is; the host names the next capture (`next` of its 'revoked' event). The
 * sentence the user is saying then began for the one who was there, so it is still handed to her capture (the host gives it back as a
 * draft); the next sentence is for the new one. Pure; the window's MediaInput asks it.
 *
 * Whose a sentence is, is decided by its first sound, and whose that is, by when it was made: the voice detector's answer about it, and the
 * sound itself in a window busy with her new model, may come only after the move (docs/claude/2026-12-27-call-seams.md).
 */
import type { VoiceCaptureBinding } from '../../shared/voice';

export class VoiceBindings {
  /** The left capture the sentence going on belongs to. */
  private sentence: VoiceCaptureBinding | null = null;
  private readonly left = new Set<VoiceCaptureBinding>();
  /** The captures left, in order, each with when this window moved on from it. */
  private past: { capture: VoiceCaptureBinding; until: number }[] = [];
  /**
   * From a move until the first sentence for the new character was handed in: she may greet the user while they are talking, and what
   * they are saying is not dropped for it (MediaInput.setSpeaking).
   */
  arriving = false;
  /** Moves by the epoch left: one may arrive before this window knows the capture it is about. */
  private readonly moves = new Map<string, VoiceCaptureBinding>();

  /** The capture that was open at a moment (not known: just now). A sentence goes by its first sound (./speech-onset.ts), not by the end of a block. */
  openAt(current: VoiceCaptureBinding | null, moment?: number): VoiceCaptureBinding | null { return (moment === undefined ? undefined : this.past.find(one => moment < one.until)?.capture) ?? current; }
  /** The capture a sound belongs to that came in for `open`: the one its sentence began in. */
  of(open: VoiceCaptureBinding | null): VoiceCaptureBinding | null { return this.sentence ?? open; }
  /** A sentence is going on after a sound of `capture`: all of it is that one's, also what comes in after a move. */
  began(capture: VoiceCaptureBinding): void { if (this.left.has(capture)) this.sentence ??= capture; }
  isLeft(binding: VoiceCaptureBinding): boolean { return this.left.has(binding); }
  owns(binding: VoiceCaptureBinding | null, current: VoiceCaptureBinding | null): boolean { return !!binding && (binding === current || this.left.has(binding)); }

  /** The call moved from the capture `epoch` to `next` (at `at`); `speaking`: a sentence is going on; `afresh`: nobody changed (a typed line), so that sentence goes on for `next`. The window's capture from now on, or null when this is not about it. */
  move(epoch: string, current: VoiceCaptureBinding | null, next: VoiceCaptureBinding, speaking: boolean, at = -Infinity, afresh = false): VoiceCaptureBinding | null {
    this.moves.set(epoch, next);
    if (this.moves.size > 8) this.moves.delete(this.moves.keys().next().value!);
    if (!current || current.epoch !== epoch) return null;
    this.left.add(current); this.arriving ||= !afresh; this.past = [...this.past.slice(-7), { capture: current, until: at }];
    if (speaking && !afresh) this.sentence ??= current; // two quick switches: it began before the first
    return next;
  }
  /** A capture the host just opened: the call may have moved on while its answer was on the way. */
  opened(binding: VoiceCaptureBinding): VoiceCaptureBinding {
    let now = binding;
    for (let i = 0; i < 8 && this.moves.has(now.epoch); i++) now = this.moves.get(now.epoch)!;
    return now;
  }
  /** The sentence going on ended (or was dropped). */
  finished(): void { this.sentence = null; }
  clear(): void { this.arriving = false; this.sentence = null; this.left.clear(); this.past = []; this.moves.clear(); }
}
