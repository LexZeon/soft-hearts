/**
 * The entry question's buttons and what an answer means (electron/unbound/entry-wiring.ts shows it as the host's own message box).
 * Entering Unbound may open the camera, the microphone and the screen, so only an explicit click on the confirm button is a yes:
 * the cancel button, Escape, Return (the default is cancel), a closed dialog and any value the system could hand back otherwise are a
 * no. Pulled out of the wiring on 2026-12-03 (found while checking the Mac version: the mapping sat inline next to Electron's dialog
 * with no test, so turning it into "not the cancel button" would have failed nothing). Pure: no Electron here.
 */
export const ENTRY_CANCEL = 0;
export const ENTRY_CONFIRM = 1;

/** The part of the message box options that decides the answer: cancel first, and both the default and Escape are cancel. */
export function entryButtons(page: { cancel: string; confirm: string }): { buttons: string[]; defaultId: number; cancelId: number } {
  return { buttons: [page.cancel, page.confirm], defaultId: ENTRY_CANCEL, cancelId: ENTRY_CANCEL };
}

/** `remember` (「以后直接进，不再问」) only counts with a yes. */
export function entryAnswer(result: { response?: unknown; checkboxChecked?: unknown } | null | undefined): { confirmed: boolean; remember: boolean } {
  const confirmed = result?.response === ENTRY_CONFIRM;
  return { confirmed, remember: confirmed && result?.checkboxChecked === true };
}
