// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
/**
 * I-259 step 3 hides the whole interface and leaves only
 * her: the senses strip and its small "on" icons, the talk bar, the open panels, the hints, the tooltips, the toasts and the small lights.
 * Nothing that is on is stopped: sharing, listening, reading aloud and a call go on (I-028), only what is drawn goes. A click on her
 * brings it back (I-194: that click is only a way back, it is not a touch on her, so it is not passed on).
 *
 * The hiding is one rule in the stylesheet (window-controls.css, `body.ub-folded`) over the parts listed in FOLDED_PARTS; a test
 * fails for a part of the window's markup that is neither listed nor exempt, and for a listed part the stylesheet does not hide.
 */

/** The window's own interface, by selector. In the folded state none of them is drawn (`display: none`). */
export const FOLDED_PARTS: readonly string[] = Object.freeze([
  '#pet-toolbar', // the bar: the old toolbar, or the senses strip and what stayed beside it
  '#ub-sense-dots', // the small icons of the senses that are on
  '#ub-more-panel',
  '.pet-chat', // the talk bar, its hints and the call button
  '#pet-tooltip',
  '#pet-media-indicator',
  '#pet-edit-help',
  '#pet-camera-panel',
  '#user-profile-panel',
  '#notice-detail-panel',
  '#ambient-audio-controls',
  '#pet-voice-state',
  '#pet-status',
  '#toast',
  '.source-popup',
  '.face-check-light', // the small light while the camera recognises you (I-135)
  '.voice-call-dot', // the small green point of a call
  'aside.mood-companion', // the developer mood panel (only in developer mode)
  '.pet-sharing-options', // the screen-sharing options (step 4 moves them out of the toolbar, which used to hide them)
  '#pet-reply-reader', // the full-reply dialog (a slim panel in step 4; folding closes it first)
]);

/** Parts of the window's markup that are never drawn by themselves, so folding leaves them alone: why. */
export const FOLDED_EXEMPT: Readonly<Record<string, string>> = Object.freeze({
  stage: 'her',
  'pet-window-adjustment': 'only drawn in window adjustment mode, which closes by itself when the window loses focus; folding does not enter it',
  'pet-answer': 'her bubble text holder, hidden; the bubble itself is the native window (I-165)',
  messages: 'hidden in the small window',
  'pet-empty': 'the "no model" note, drawn only while there is none',
});

export interface FoldPorts {
  /** Closes every open panel (only the panels: nothing they control is touched, I-028). */
  closePanels(): void;
  /** Closes the 「更多」 panel. */
  closeMore(): void;
  /** Puts the folded look on the page (a body class). */
  paint(folded: boolean): void;
  /** After unfolding by a click on her: the talk box takes focus (I-194, the click only opens the talk box). */
  focusTalk?(): void;
}

export class FoldAll {
  private foldedNow = false;
  constructor(private readonly ports: FoldPorts) {}
  get folded(): boolean { return this.foldedNow; }
  /** Hides everything but her. Changes no switch, no reading aloud, no call. */
  fold(): void {
    if (this.foldedNow) return;
    this.ports.closePanels(); this.ports.closeMore();
    this.foldedNow = true; this.ports.paint(true);
  }
  /** Brings the interface back; opens no panel again. */
  unfold(): void {
    if (!this.foldedNow) return;
    this.foldedNow = false; this.ports.paint(false);
  }
  /** A click on her while folded is the way back and nothing else; returns true when it was that (the caller swallows the click). */
  clickedHer(): boolean {
    if (!this.foldedNow) return false;
    this.unfold(); this.ports.focusTalk?.();
    return true;
  }
}

export interface PointerTarget {
  addEventListener(type: 'pointerdown', listener: (event: PointerEvent) => void, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: 'pointerdown', listener: (event: PointerEvent) => void, options?: boolean | AddEventListenerOptions): void;
}

/** While folded, the first press of the main button brings the interface back and goes no further (capture phase, before her touch handlers). */
export function unfoldOnClickingHer(target: PointerTarget, fold: FoldAll): () => void {
  const listener = (event: PointerEvent) => {
    if (event.button !== 0 || !fold.folded) return;
    if (fold.clickedHer()) { event.stopImmediatePropagation(); event.preventDefault(); }
  };
  target.addEventListener('pointerdown', listener, true);
  return () => target.removeEventListener('pointerdown', listener, true);
}
