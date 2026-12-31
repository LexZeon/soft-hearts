/**
 * The hand on her side (side-surface.ts): its tuning, shared by the parts that lay it (rays, surface reading, lone hits, digits) and
 * its result. Split out of side-surface.ts unchanged (round 4) so each part imports only this, not the fit.
 */
export interface HandFit {
  /** How far out the hand's bones lie at the palm's centre (anchor-local units along `out`). */
  a: number;
  /** Out per unit along the hand (+: the fingers lean away from her) and across it. */
  b: number; c: number;
  /**
   * Each digit's turn at its root, radians, in the order of the digits given to fitHand: about its own axis (digit-shape.ts restAxis;
   * for a finger its curl, +: toward her), for a finger given by its place the extra bend at its knuckle (+: toward her).
   */
  bends: number[];
  /**
   * Each finger's further curl past its knuckle, radians (+: toward her), shared out among the joints past it (distal-curl.ts); 0 for the
   * thumb and a finger given by its place. Written by fitHand (absent until then).
   */
  distal?: number[];
}

export const SIDE_SURFACE = Object.freeze({
  /** How far each part of the hand's bones stays off her surface, a share of the palm's length (wrist → middle knuckle): half the hand's thickness there. */
  clear: Object.freeze({ wrist: 0.24, palm: 0.22, knuckle: 0.15, finger: [0.14, 0.13, 0.14] as const, thumb: [0.14, 0.14, 0.17] as const }),
  /** Across the hand: the palm's and the closed fingers' half width, and the half spread of the rays round each thumb point (shares of the palm). */
  across: Object.freeze({ palm: 0.35, finger: 0.28, thumb: 0.12 }),
  /** The soft maximum's temperature (share of the palm's length): how sharply the plane rests on her outermost point. */
  soft: 0.015,
  /** The slopes' soft bounds: leaning out (b) from −0.3 to 1.2 (−17° … 50°), rolling (c) ±0.6 (±31°). */
  lean: Object.freeze([-0.3, 1.2] as const), roll: 0.6,
  /** A finger's bend at the knuckle: straightened at most 12°, bent in at most 35° (radians), and the soft minimum's temperature. */
  bend: Object.freeze([-12 * Math.PI / 180, 35 * Math.PI / 180] as const), bendSoft: 2 * Math.PI / 180,
  /** A finger's further curl past its knuckle (distal-curl.ts): never straightened, curled on at most 20° (radians); kept this far off her (palm lengths). */
  distal: Object.freeze([0, 20 * Math.PI / 180] as const), distalMargin: 0.05,
  /**
   * The four fingers together (finger-group.ts, round 5): none curls more than this past the least curled one (radians). 8° left One's
   * little fingertip 0.41 palm lengths off her (her index is held straight by her coat's edge); from 26° every tip is within 0.3.
   */
  together: 26 * Math.PI / 180,
  /** The thumb's turn at its root: toward her at most 32° (round 7: at 20° Mumi's wrapped thumb lay level, not down over her hip), away 50° (radians). */
  thumb: Object.freeze([-32 * Math.PI / 180, 50 * Math.PI / 180] as const),
  /** Least squares weights by part of the hand (the thumb's points only read her surface). */
  weight: Object.freeze({ wrist: 1, palm: 2, knuckle: 1, finger: 0.5, thumb: 0 }),
  /** A lone hit counts less from this much above its neighbours and not at all from this much (shares of the palm's length). */
  spike: Object.freeze([0.07, 0.14] as const),
});
