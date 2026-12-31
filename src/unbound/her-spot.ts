/**
 * I-212 on the page: where her first frame stands, and the pull's bounds, in
 * screen terms through the one conversion (shared/unbound/screen-terms).
 *  - startPlacement: an entry's start comes as a look (`scene.start`: across, size) until the page has reported her height. Her first frame is
 *    placed by it with her measured height (the same measure UnboundFigure takes: figureHeightUnits), so she appears at the size the user
 *    should see on this screen. The host works out the same placement from the ready report's height: no jump, no walk. I-297: a start that has
 *    to be whole needs her width too, known once she stands in her pose (settleStart): she is put there before anything of her is drawn.
 *  - followClamps: the pull's far / near bounds (shared/unbound/pull.ts followDepthRange) for this screen and her height.
 */
import type { SkinnedMesh } from 'three';
import type { UnboundScene } from '../../shared/unbound/scene';
import { MMD_UNIT_M, type Placement } from '../../shared/unbound/world';
import { placementOfStart, wideShare } from '../../shared/unbound/screen-terms';
import { clampFollowDepth, clampFollowX, followDepthRange } from '../../shared/unbound/pull';
import { figureHeightUnits, type UnboundFigure } from './figure';

/** Her first frame's placement: by the scene's start (screen terms) for this model's height, else the scene's placement as it is. */
export function startPlacement(scene: UnboundScene, mesh: SkinnedMesh): Placement {
  if (!scene.start) return scene.world.placement;
  return placementOfStart(scene.world, figureHeightUnits(mesh) * MMD_UNIT_M, scene.start) ?? scene.world.placement;
}

/** What the host hears of her body (unbound:ready), at an entry and for every model loaded after it. */
export interface BodyReport { modelHeightM: number; halfWidthM: number; /** Half her outline as she is drawn (m). */ outlineM?: number }
/**
 * She stands in her pose, nothing of her drawn yet: her height and half her width as the host will hear them, and her start corrected with that
 * width by the host's own sum (its ready answer then moves nothing).
 */
export function settleStart(figure: Pick<UnboundFigure, 'heightM' | 'placement' | 'changeFloor' | 'frame'>, scene: UnboundScene, halfWidthM: number, outlineM?: number): BodyReport {
  const body = { modelHeightM: figure.heightM, halfWidthM, ...(outlineM ? { outlineM } : {}) }, now = figure.placement;
  const at = scene.start?.whole ? placementOfStart(scene.world, body.modelHeightM, scene.start, wideShare(body)) : null;
  if (at && Math.hypot(at.xM - now.xM, at.depthM - now.depthM) > 1e-6) { figure.changeFloor(at); figure.frame(0); }
  return body;
}

/** Two frames of the page, or a quarter of a second (a window that is not shown may draw none). */
const drawnOnce = (): Promise<void> => new Promise(done => { setTimeout(done, 250); if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(() => done())); });
/**
 * She is drawn and said so; the host may answer with another place (2026-12-25: with her real measures she would stand before or behind somebody). Nothing of
 * her is shown before the second report: she stands there, she does not walk there.
 */
export async function reportReady(api: { ready(report: BodyReport & { ok: true }): Promise<Placement | undefined | void> }, figure: Pick<UnboundFigure, 'changeFloor' | 'frame'> | null, body: BodyReport): Promise<void> {
  const at = await api.ready({ ok: true, ...body });
  if (!at || !figure || !Number.isFinite(at.xM) || !Number.isFinite(at.depthM)) return;
  figure.changeFloor(at); figure.frame(0);
  await drawnOnce(); // drawn there before her window opens
  await api.ready({ ok: true, ...body });
}

/** The pull's clamps (src/unbound/pull-input.ts ports): across inside her stand range, depth inside the screen-terms bounds for her height. */
export function followClamps(scene: () => UnboundScene | null, figure: () => { heightM: number; placement: Placement } | null, nearM: () => number | null | undefined) {
  return {
    clampX: (xM: number, depthM?: number) => { const s = scene(); return s ? clampFollowX(s.world, xM, depthM ?? figure()?.placement.depthM ?? s.world.placement.depthM) : xM; },
    clampDepth: (depthM: number) => { const s = scene(), f = figure(); return clampFollowDepth(depthM, nearM(), s && f ? followDepthRange(s.world, f.heightM) : undefined); },
  };
}
