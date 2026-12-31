/** 接触影子（README.md）。 */
export { GROUND_SHADOW_KNOBS, type GroundShadowKnobs } from './knobs';
export { blobOf, eased, MAX_BLOBS, strongest, uprightBySpan, uprightOf, type Blob } from './blobs';

let on = false;
/** The setting 「脚下的影子」 (AppSettings.groundShadow) as this page last heard it: with the companion's settings in the small window, with her scene in full screen. */
export const setGroundShadowOn = (value: boolean): void => { on = value; };
export const groundShadowOn = (): boolean => on;
