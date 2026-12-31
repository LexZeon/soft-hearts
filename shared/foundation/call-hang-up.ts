/**
 * I-298:
 * how long a call may go with nobody speaking before it hangs up by itself. The setting `callHangUpMin` (AppSettings) holds minutes;
 * 0 (or absent, or anything not in the list below) is 永不 and is the default.
 *
 * The list of minutes is shown as a knob (shared/behaviors/voice-call/knobs.ts hangUp.choicesMin, which reads it from here), but it lives in
 * foundation like the proactive-talk choices do: the settings validator, the settings window and the agent channel's catalog all need it,
 * and they may not import the call's part (docs/claude/2026-11-16-wiring-steps-0-2.md). Platform-free.
 */

/** The stored value that means 永不 (never hang up because of silence). */
export const CALL_HANG_UP_NEVER = 0;

/** The minutes a user may pick besides 永不, smallest first. */
export const CALL_HANG_UP_CHOICES_MIN: readonly number[] = Object.freeze([2, 5, 15, 30]);

/** The values a saved setting may hold: 0 (永不) and the minutes above. */
export function callHangUpValues(): readonly number[] { return [CALL_HANG_UP_NEVER, ...CALL_HANG_UP_CHOICES_MIN]; }

/** A stored or typed value read as minutes: a known choice as it is, anything else (absent, text, 7, negative) as 永不. */
export function callHangUpMinutes(value: unknown): number {
  return typeof value === 'number' && callHangUpValues().includes(value) ? value : CALL_HANG_UP_NEVER;
}

/** Milliseconds of silence that hang the call up, or null for 永不. */
export function callHangUpMs(value: unknown): number | null {
  const minutes = callHangUpMinutes(value);
  return minutes === CALL_HANG_UP_NEVER ? null : minutes * 60_000;
}

/** The label of one choice, in Chinese (the settings window and the agent channel's catalog use these words). */
export function callHangUpLabel(minutes: number): string {
  return minutes === CALL_HANG_UP_NEVER ? '永不（默认）' : `${minutes} 分钟`;
}

/** The choices as the settings window and the catalog list them. */
export function callHangUpChoices(): readonly { value: number; label: string }[] {
  return callHangUpValues().map(value => ({ value, label: callHangUpLabel(value) }));
}
