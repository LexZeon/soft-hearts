/** 她有分量：拖小窗时跟着晃（README.md）。 */
import { earlyOn } from '../../foundation/early-features';
import { WINDOW_INERTIA_KNOBS } from './knobs';

export { WINDOW_INERTIA_KNOBS } from './knobs';
export { inertiaFeel, type InertiaCharacter, type InertiaFeel } from './feel';
export { pullOf, WindowInertia, type InertiaPose, type WindowPlace } from './drive';
export { YankFaces, type YankFace } from './face';

/** The knob, or 「早开的新功能」 in the edition the user lives with. Read when the companion page starts. */
export const windowInertiaOn = (): boolean => WINDOW_INERTIA_KNOBS.enabled || earlyOn('window-inertia');

/** `ratio`: the display's scale: when it changes, Windows put the window on another screen's grid, and that step is no pull of yours. */
export interface WindowPlaceNow { x: number; y: number; held: boolean; ratio?: number }
/** This window now. `held`: the move handle is down (a resize, or the app moving the window itself, is not you carrying her). */
export function windowPlace(from: { screenX: number; screenY: number; devicePixelRatio?: number }, held: boolean): WindowPlaceNow | null {
  return Number.isFinite(from.screenX) && Number.isFinite(from.screenY) ? { x: from.screenX, y: from.screenY, held, ...(from.devicePixelRatio ? { ratio: from.devicePixelRatio } : {}) } : null;
}
