/**
 * C468-A: a full-screen scene that names another character is another her — even when both cards use the same model file, so the figure is
 * not reloaded (figure-scene.ts keyOfFigure does not name the character). What was held on the one before ends with her, at the one seam the
 * page hands to refreshLoadedFigure when the scene names another character (src/unbound/main.ts applyScene → the `held` port).
 *
 *  - the hand on her: a pull is let go by its own way back (UnboundPull.cancel), and its end report must not count for the new one (the host
 *    side of that is electron/unbound/pull-answer.ts);
 *  - the glass fog a press left on the screen (PressFogView.clear): fog on glass does not belong to the character who came after;
 *  - the walk back to the face station after a let-go near the lens (NearReturn.cancel): the new her must not go on walking the old one's way.
 *
 * The parts are the page's real ones (main.ts passes pulls / pressFog / nearReturn); this file only says what ends together, so a test can
 * drive the real PressFog and NearReturn on a same-model switch without a browser.
 */
export interface HeldOnHer {
  /** C-522: the running action and the same model's remaining pressure both belong to the old character. */
  director?: { endForCharacter(): void };
  press?: { cutSoftPress(): void };
  /** The hand on her now (a pull, a tug): let go through its own way back. */
  pulls: { cancel(): void };
  /** The glass fog of a press (the kiss pressed to the screen), wiped at once. */
  fog: { clear(): void };
  /** The walk back to the face station after being let go near the lens. */
  nearReturn: { cancel(): void };
}

/** Another character is shown now: what was held on the one before ends with her. */
export function releaseHeldOnCharacter(held: HeldOnHer): void {
  held.director?.endForCharacter();
  held.press?.cutSoftPress();
  held.pulls.cancel();
  held.fog.clear();
  held.nearReturn.cancel();
}
