/**
 * How many canvas pixels the companion window draws per page pixel: the screen's own scale, at most 1.5 (the old stage's cap). Moving the
 * window to a screen with another scale keeps its size in page pixels, so no resize tells of it: it is read again before each picture.
 */
export const STAGE_PIXELS_MAX = 1.5;
export function followPixelRatio(renderer: { getPixelRatio(): number; setPixelRatio(value: number): void }, screen: number = window.devicePixelRatio): void {
  const ratio = Math.min(screen || 1, STAGE_PIXELS_MAX);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio); // clears the canvas: only right before a picture is drawn
}
