/**
 * I-297: her world's metres mean one screen. When she goes to another one (or her screen's size changes) every
 * place kept in metres has to be read again for the new screen, or she ends up metres outside a narrower one. Pure.
 */
import { placementAcross, type Placement } from '../world';
import { placementOfLook, usableHeightM, type LookSpot, type ScreenFrame } from './convert';

/** Half her width as a share of her height when the page has not measured her (arms hanging, a skirt). */
export const HALF_WIDTH_SHARE = 0.2;
/** Air kept between her outline and the screen's edge when she is put somewhere (a share of the display's width). */
export const EDGE_AIR = 0.02;

/** A measured body as half her width per her height, inside what a body can be; null: not measured. */
export function wideShare(body: { modelHeightM?: number; halfWidthM?: number }): number | null {
  const share = body.halfWidthM && body.modelHeightM ? body.halfWidthM / body.modelHeightM : 0;
  return share > 0 ? Math.min(0.6, Math.max(0.08, share)) : null;
}

/** Half her width at `size`, as a share of the display's width; null: the frame is not usable. */
export function halfAcross(frame: ScreenFrame, size: number, halfWidthShare = HALF_WIDTH_SHARE): number | null {
  const usable = usableHeightM(frame), width = frame.screen?.widthM;
  return usable === null || !(width > 0) || !(size > 0) ? null : size * usable * halfWidthShare / width;
}

/** Where her middle may be so all of her is inside the work area at this size (shares of the width); wider than the screen: only its middle. Null: not usable. */
export function wholeRange(frame: ScreenFrame, size: number, halfWidthShare?: number): readonly [number, number] | null {
  const half = halfAcross(frame, size, halfWidthShare);
  if (half === null) return null;
  const left = (frame.workArea.x - frame.display.x) / frame.display.width, right = left + frame.workArea.width / frame.display.width;
  const lo = left + half + EDGE_AIR, hi = right - half - EDGE_AIR;
  return lo > hi ? [(left + right) / 2, (left + right) / 2] : [lo, hi];
}

/** `across` moved the least needed so all of her is inside the work area at this size; wider than the screen: its middle. */
export function wholeAcross(frame: ScreenFrame, look: LookSpot, halfWidthShare?: number): number {
  const range = wholeRange(frame, look.size, halfWidthShare);
  return range ? Math.min(range[1], Math.max(range[0], look.across)) : look.across;
}

/** An entry's start for this body: its look, brought inside the screen where it must be whole. The host and the page place her with this one. Null: not usable. */
export function placementOfStart(frame: ScreenFrame | null | undefined, heightM: number | null | undefined, start: LookSpot & { whole?: true }, halfWidthShare?: number | null): Placement | null {
  return placementOfLook(frame, heightM, frame && start.whole ? { size: start.size, across: wholeAcross(frame, start, halfWidthShare ?? undefined) } : start);
}

/** The same metres mean the same picture on both: the same glass, the same display and usable area (where the display lies beside the others does not matter). */
export function sameScreen(a: ScreenFrame, b: ScreenFrame): boolean {
  const near = (x: number, y: number, by: number) => Math.abs(x - y) <= by;
  return near(a.screen.widthM, b.screen.widthM, 1e-4) && near(a.screen.heightM, b.screen.heightM, 1e-4)
    && near(a.display.width, b.display.width, 1) && near(a.display.height, b.display.height, 1) && near(a.workArea.width, b.workArea.width, 1) && near(a.workArea.height, b.workArea.height, 1)
    && near(a.workArea.x - a.display.x, b.workArea.x - b.display.x, 1) && near(a.workArea.y - a.display.y, b.workArea.y - b.display.y, 1);
}
/** A place in screen terms looks alike on both: the same proportions (a share of the width against a share of the height). */
export function sameShape(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
  return Math.abs(a.width * b.height / (a.height * b.width) - 1) < 0.02;
}

/**
 * A point on her floor (x, z = −depth, m) of the `from` screen as the same look on the `to` screen: the same share across, the same share of
 * the usable height (her height cancels out). Null: one of the frames is not usable.
 */
export function carryPoint(from: ScreenFrame, to: ScreenFrame, point: { x: number; z: number }): { x: number; z: number } | null {
  const a = usableHeightM(from), b = usableHeightM(to), along = from.viewerDistanceM - point.z;
  if (a === null || b === null || !(along > 0) || !(from.screen.widthM > 0) || !(from.viewerDistanceM > 0) || !(to.viewerDistanceM > 0)) return null;
  const across = 0.5 + point.x * from.viewerDistanceM / (along * from.screen.widthM);
  const at = placementAcross(to, across, along / from.viewerDistanceM * to.viewerDistanceM * a / b - to.viewerDistanceM);
  return { x: at.xM, z: -at.depthM };
}
