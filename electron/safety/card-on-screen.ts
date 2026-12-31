/**
 * I-117, 2026-12-26 (docs/claude/2026-12-26-read-1-safety.md): is the help card really where the user can see it? Before, she was told "it has been
 * shown to the user" as soon as the windows had been sent it, also while she was out in full screen (the companion window hidden, the control
 * window behind the film or the game) and with both windows in the tray. Pure: the app's windows come in as plain facts.
 */
export interface CardPlace {
  /**
   * 'main': a window that stays on top (the companion window). 'coverable': one that others can be in front of (the control window, the
   * companion window when not on top): it counts only while the user is in it. 'help': the card's own window on top of everything
   * (electron/unbound/help-card-window.ts).
   */
  readonly kind: 'main' | 'coverable' | 'help';
  readonly visible: boolean;
  readonly minimized: boolean;
  readonly focused: boolean;
}
/** `out`: she is out in full screen (or on her way), so even a window on top counts only when the user is in it. */
export const cardCanBeSeen = (place: CardPlace | null, out: boolean): boolean =>
  place !== null && place.visible && !place.minimized && (place.kind === 'help' || place.focused || (place.kind === 'main' && !out));
/** The card gets its own window on top: she is out in full screen, or neither ordinary window can be seen. */
export const helpWindowWanted = (open: boolean, out: boolean, main: readonly CardPlace[]): boolean =>
  open && (out || !main.some(place => cardCanBeSeen(place, false)));
