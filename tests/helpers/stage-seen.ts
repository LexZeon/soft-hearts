// What the user sees of several on one full screen (tests/stand-side-by-side.test.ts): each one's box on the display from where her window's scene has her,
// worked out here from the camera itself (the eye in front of the screen's middle), not with the product's own covering sums.
import { UNBOUND_REQUESTS, type UnboundScene } from '../../shared/unbound/scene';
import { UNBOUND_STAGE_REQUESTS } from '../../shared/unbound/company/wire';
import { framedEyeHeight, framingGeometry } from '../../shared/unbound/framing/floor';
import type { StageWindow, stageWorld } from './stage-world';

export interface Person { win: StageWindow; heightM: number; halfM: number }
export type World = ReturnType<typeof stageWorld>;
export interface Box { left: number; right: number; crown: number; chin: number; waist: number; headHalf: number; middle: number; depthM: number; px: number }

export async function boxOf(w: World, p: Person): Promise<Box> {
  const world = (await w.call(UNBOUND_REQUESTS.getScene, p.win) as UnboundScene).world, at = world.placement;
  const pxPerM = world.display.width / world.screen.widthM * world.viewerDistanceM / (world.viewerDistanceM + at.depthM);
  const middle = world.display.width / 2 + at.xM * pxPerM, eye = framedEyeHeight(framingGeometry(world)!, at.depthM, { heightM: p.heightM, faceM: p.heightM * 0.92 });
  const y = (up: number) => world.display.height / 2 - (up - eye) * pxPerM;
  return { left: middle - p.halfM * pxPerM, right: middle + p.halfM * pxPerM, crown: y(p.heightM), chin: y(p.heightM * 0.84), waist: y(p.heightM * 0.55), headHalf: p.heightM * 0.075 * pxPerM, middle, depthM: at.depthM, px: world.display.width };
}
const span = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
/** Shares of the farther one's face and of her width that the nearer one stands before, and the air between them (px; negative: they overlap). */
export function covered(a: Box, b: Box): { face: number; width: number; air: number } {
  const [near, far] = a.depthM <= b.depthM ? [a, b] : [b, a];
  const face = span(far.middle - far.headHalf, far.middle + far.headHalf, near.left, near.right) * span(far.crown, far.chin, near.chin, 1e9)
    + span(far.middle - far.headHalf, far.middle + far.headHalf, near.middle - near.headHalf, near.middle + near.headHalf) * span(far.crown, far.chin, near.crown, near.chin);
  return { face: face / (2 * far.headHalf * (far.chin - far.crown)), width: span(far.left, far.right, near.left, near.right) / (far.right - far.left), air: Math.max(a.left - b.right, b.left - a.right) };
}
/** Her page reports where she stands (its scene's place, or `at`), measured, at rest. */
export async function report(w: World, p: Person, more: Record<string, unknown> = {}): Promise<void> {
  const at = (await w.call(UNBOUND_REQUESTS.getScene, p.win) as UnboundScene).world.placement;
  await w.call(UNBOUND_STAGE_REQUESTS.body, p.win, { xM: at.xM, depthM: at.depthM, halfM: p.halfM, radiusM: 0.25, heightM: p.heightM, faceM: p.heightM * 0.92, dipM: 0, vxM: 0, vdM: 0, pulled: false, closing: false, free: true, ...more });
}
