// The one question every reader of what is kept under 「允许记录」 asks: may it be read, shown or found back now? The switch is one for every
// character, so the answer is not about the shown one: off, nothing kept under it is read for anybody, in any window, or comes
// back from the bin. A profile store without the answer (tests): a valid diary ticket says it is on. Never throws; not known counts as off.
export interface RecordingSwitch { recordingAllowed?(): boolean; diaryTicket(): unknown }
export function recordingAllowed(profiles: RecordingSwitch | null | undefined): boolean {
  try { return !!profiles && (profiles.recordingAllowed ? profiles.recordingAllowed() : !!profiles.diaryTicket()); } catch { return false; }
}
