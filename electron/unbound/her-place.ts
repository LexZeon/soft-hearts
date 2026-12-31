/**
 * Where she stands in full-screen Unbound, on the host side (moved out of electron/unbound/host.ts with I-212, 2026-11-24). Memory only.
 *
 * I-212: every decision about where she stands is in screen terms (across, size;
 * shared/unbound/screen-terms) and converted to her world's metres for this screen and her model's own height:
 *  - an entry starts at the place keeper's start (the default place, where she already is, the last place, else the first appearance:
 *    DEFAULT_ACROSS and SCREEN_TERMS_KNOBS.firstSize, half the usable height);
 *  - her height is known only once her model has loaded (the page's ready report). So a start in screen terms rides in the scene (`start`):
 *    the page places her first frame with her measured height through the same conversion (src/unbound/start-place.ts), and when its ready
 *    report brings that height the host works out the same placement (the same function, the same numbers): nothing jumps or walks. Until
 *    then the host's placement is a guess with FALLBACK_HEIGHT_M, never drawn (her window is not shown before the ready report);
 *  - her life's spots (LifeSpot = LookSpot), "come-near"'s target, the places kept and the turn's position line read the same conversion.
 */
import { DEFAULT_ACROSS, DEFAULT_DEPTH_M, clampPlacement, type Placement } from '../../shared/unbound/world';
import { FALLBACK_HEIGHT_M, SCREEN_TERMS_KNOBS, lookOfPlacement, placementOfLook, placementOfStart, sameScreen, wideShare, sizeForToldM, toldDistanceM, type LookSpot, type ScreenFrame, type ScreenTermsKnobs } from '../../shared/unbound/screen-terms';
import { comeNearSize, herSeen, nearTable, nearestWalkSize, otherSides, towardSpot, type FullSide, type GoTarget, type HerPositionFacts } from '../../shared/unbound/her-position';
import type { UnboundStart, UnboundWorld } from '../../shared/unbound/scene';
import { firstWaistUpSize } from '../../shared/unbound/her-position';
import type { PlaceKeeper } from './place-keeper';
import type { LifeLink } from './life';

/** What the position line reads (shared/unbound/her-position/words.ts herPositionLine). */
export interface HerPlaceFacts { spot: LookSpot; facts: HerPositionFacts }

/** Who comes to stand: her height, half her width (m; null: not measured), whether all of her has to be on the screen, and where she walks there from (absent: she comes out there). */
export interface StandWho { heightM: number; halfM: number | null; whole: boolean; from?: Placement | null; oneRow?: boolean }
/** A place moved clear of whoever stands there, as you see them on the screen (electron/unbound/company/stage.ts clearOf). */
export type ClearStart = (at: Placement, frame: ScreenFrame, body: StandWho) => Placement;
/** Where a walk ends; `short`: only part of the way to the spot named, the others are in the way. */
export type StandAt = Placement & { short?: true };
/** How two standing people came to stand: the later one, and the ones you put there yourself. */
let stands = 0;
/** A walk of her own never takes her smaller than this share of both what she is and what she meant. */
const OWN_WALK_FARTHEST = 0.87;

export class HerPlace {
  /** Where she stands (world m); null before her first world. */
  placement: Placement | null = null;
  /** Her depth for the developer knob (m behind the screen). */
  depthM = DEFAULT_DEPTH_M;
  /** Her model's height (m) from the page's ready report; null before it. */
  heightM: number | null = null;
  /** Half her width as a share of her height, from the same report (null: not measured). */
  halfWidthShare: number | null = null;
  /** Half her outline as she is drawn (m; hair, sleeves and skirt), from the same report (null: not measured). */
  outlineM: number | null = null;
  /** You put her where she stands (a pull, the default place you set), and which standing this is (a later one is higher): company/tidy.ts. */
  byUser = false; stood = 0;
  /** What she came out for, until her real measures are known: her place is made clear of the others once more with them. */
  private wish: { look: UnboundStart | null; at: Placement; whole: boolean } | null = null;
  /** An entry's start in screen terms, sent with the scene until the page has reported her height (null: none, or done). */
  start: UnboundStart | null = null;
  /**
   * I-209 step 3: with others already on stage, an entry's place moved clear of them (electron/unbound/company/stage.ts clearOf); null: as it is.
   * Set by the stage on a host it made; the first one's host never has one.
   */
  clearStart: ClearStart | null = null;
  /** `at` moved clear of the others on her screen (nobody there, or nobody to ask: as it is); `whole`: with all of her on it. */
  clear(at: Placement, frame: ScreenFrame, whole = true, from: Placement | null = null, oneRow = false): Placement {
    const heightM = this.heightM ?? FALLBACK_HEIGHT_M, halfM = this.outlineM ?? (this.halfWidthShare !== null ? this.halfWidthShare * heightM : null);
    return this.clearStart?.(at, frame, { heightM, halfM, whole, from, oneRow }) ?? at;
  }

  /** `world`: her world now (the host's; null before her first). */
  constructor(private readonly keeper: PlaceKeeper, private readonly world: () => UnboundWorld | null = () => null, private readonly knobs: ScreenTermsKnobs = SCREEN_TERMS_KNOBS) {}

  /** True while `start` is the first appearance (nothing kept for her): the page's ready report then fixes its size with her real height. */
  private firstAppearance = false;

  /**
   * The first appearance (night, replacing I-212 B's "half the screen high"): DEFAULT_ACROSS, and a size that shows her from the waist up on this
   * screen with her height (shared/unbound/her-position/first.ts); the old firstSize only when that cannot be worked out.
   */
  firstLook(frame: ScreenFrame | null = this.world()): LookSpot { return { across: DEFAULT_ACROSS, size: firstWaistUpSize(frame, this.heightM ?? FALLBACK_HEIGHT_M) ?? this.knobs.firstSize }; }

  /** Her placement for a world built now: an entry asks the keeper; any other rebuild (another screen, the viewing distance) keeps her. */
  place(frame: ScreenFrame, entering: boolean): Placement {
    const guess = (look: UnboundStart) => placementOfStart(frame, this.heightM ?? FALLBACK_HEIGHT_M, look, this.halfWidthShare) ?? clampPlacement({ xM: 0, depthM: this.depthM });
    if (entering) {
      let first = false;
      const was = this.world(), look = was && !sameScreen(was, frame) ? this.here() : null; // I-297: her metres are the screen's she was last on; on another one, as you saw her there
      const start = this.keeper.startAt(frame, look ?? this.placement, () => { first = true; return this.firstLook(frame); });
      this.firstAppearance = this.firstSeen = first;
      this.start = start.look ?? null;
      this.placement = start.look ? guess(start.look) : start.placement;
      const whole = look !== null || frame.display.height > frame.display.width; // on the wide screen she was on already they come out near, side by side (company/side-by-side.ts)
      this.wish = { look: this.start, at: this.placement, whole }; this.byUser = this.keeper.hasDefault; this.stood = ++stands;
      const clear = this.clear(this.placement, frame, whole); // I-209 step 3: never out inside someone already standing there
      if (clear.xM !== this.placement.xM || clear.depthM !== this.placement.depthM) {
        this.placement = clampPlacement(clear);
        const at = lookOfPlacement(frame, this.heightM ?? FALLBACK_HEIGHT_M, this.placement);
        this.start = at ? { ...at, ...(whole ? { whole: true } : {}) } : this.start;
      }
    } else this.placement = clampPlacement(this.placement ?? guess(this.firstLook(frame)));
    return this.placement;
  }

  /** The page's report of her body, at an entry and again for each model it loads after: how wide she is for her height (I-297: all of her is kept inside another screen). */
  measured(report: { modelHeightM?: number; halfWidthM?: number; outlineM?: number }): void {
    this.halfWidthShare = wideShare(report); this.outlineM = report.outlineM ?? null;
  }
  /** I-297: another model stands on her screen now: her height and width are its own; she stays where she stands. */
  changed(report: { ok: boolean; modelHeightM?: number; halfWidthM?: number; outlineM?: number }): void {
    if (!report.ok || !report.modelHeightM) return;
    this.heightM = report.modelHeightM; this.measured(report);
  }
  /**
   * The page has her on screen and says how tall she is: a start in screen terms becomes her exact placement (the page placed her first frame
   * the same way), and her old records (metres) convert once. True when her placement changed (the scene goes out again).
   */
  ready(heightM: number | null | undefined): boolean {
    const frame = this.world(), wish = this.wish, first = wish?.look && this.firstSeen;
    this.wish = null; this.moved = null; this.firstSeen = false;
    if (typeof heightM !== 'number' || !Number.isFinite(heightM) || heightM <= 0) { this.start = null; return false; }
    this.heightM = heightM;
    let moved = false;
    if (frame && this.start && this.firstAppearance) this.start = { ...this.start, size: this.firstLook(frame).size }; // her real height now: waist-up for HER, not for the guess
    this.firstAppearance = false;
    if (frame && this.start) { const at = placementOfStart(frame, heightM, this.start, this.halfWidthShare); if (at) { this.placement = at; moved = true; } }
    this.start = null;
    if (frame && this.placement && wish && this.clear(this.placement, frame, wish.whole) !== this.placement) { // with her real measures (and whoever came out since) she would cover, or be covered
      const asked = wish.look ? placementOfStart(frame, heightM, first ? { ...wish.look, size: this.firstLook(frame).size } : wish.look, this.halfWidthShare) ?? this.placement : wish.at;
      const at = clampPlacement(this.clear(asked, frame, wish.whole));
      if (Math.hypot(at.xM - this.placement.xM, at.depthM - this.placement.depthM) > 1e-3) { this.placement = this.moved = at; moved = true; }
    }
    if (frame) this.keeper.adopt(frame, heightM);
    return moved;
  }
  private firstSeen = false;
  /** Her last ready report moved her from where her page drew her (not shown yet): the page stands her there first. Null: she stands right. */
  moved: Placement | null = null;

  /** Where she stands as the user sees it (null before her world or her height is known). */
  here(): LookSpot | null { const frame = this.world(); return frame && this.placement ? lookOfPlacement(frame, this.heightM, this.placement) : null; }
  /** A spot on her floor for this screen and her height. */
  toWorld(spot: LookSpot): Placement | null { const frame = this.world(); return frame ? placementOfLook(frame, this.heightM, spot) : null; }
  /**
   * Where a walk to `spot` ends among the others on her screen: beside them, not before or behind one. Null: she stays (the spot is taken and she already
   * stands about as near to it as she could get, or the only free place is farther off than both where she is and where she meant to go).
   * `asked`: her words to you or your camera preset named the spot: she goes to that row (beside whoever she can), and nobody sends her off again;
   * the only place there being not that way at all, she stays (null).
   */
  standAt(spot: LookSpot, asked = false): StandAt | null {
    const at = this.besideAt(spot, asked);
    this.askedFor = asked && at ? { ...at } : null; // only the walk that was asked for, and only one that starts
    return at;
  }
  private besideAt(spot: LookSpot, asked: boolean): StandAt | null {
    const frame = this.world(), wish = this.toWorld(spot), now = this.placement;
    if (!frame || !wish || !now || !this.clearStart) return wish;
    const at = clampPlacement(this.clear(wish, frame, false, now, asked));
    if (at.xM === wish.xM && at.depthM === wish.depthM) return wish;
    const got = lookOfPlacement(frame, this.heightM, at), here = this.here();
    if (!got || !here) return at;
    if (asked) { const toward = towardSpot(here, spot, got); return toward === 'no' ? null : toward === 'part' ? { ...at, short: true } : at; }
    if (!asked && got.size < Math.min(here.size, spot.size) * OWN_WALK_FARTHEST) return null; // not off behind everybody by herself
    if (this.clear(now, frame, false) !== now) return at;
    return Math.abs(here.across - spot.across) <= Math.abs(got.across - spot.across) + 0.05 && Math.abs(Math.log(here.size / got.size)) < 0.12 ? null : at;
  }
  /** The sides of her screen somebody else has, so that she has no place to stand there now (empty: alone, or room everywhere). */
  private full(here: LookSpot): FullSide[] {
    if (!this.clearStart) return [];
    return otherSides(here).filter(({ spots }) => spots.every(spot => { const at = this.besideAt(spot, true); return !at || !!at.short; })).map(({ side }) => side);
  }
  /** A walk you asked for ends here: arriving there, she stands because of you (company/tidy.ts leaves her and what she covers). */
  heard(at: Placement): void { this.askedFor = { ...at }; }
  private askedFor: Placement | null = null;
  /** How near "come-near" walks her (a size): the default place's, else a chest-up framing for her height; null when nothing is known. */
  nearSize(): number | null {
    try { return comeNearSize({ defaultPlace: this.keeper.defaultLook, world: this.world(), heightM: this.heightM })?.size ?? null; } catch { return null; }
  }
  /** What her life host reads of her place (shared/unbound/life/host.ts LifeLink): her spot, a spot's metres, come-near's size, the nearest, go's numbers. */
  lifeLink(): Pick<LifeLink, 'here' | 'toWorld' | 'stand' | 'heard' | 'nearSize' | 'nearestSize' | 'goTarget'> {
    return { here: () => this.here(), toWorld: spot => this.toWorld(spot), stand: (spot, asked) => this.standAt(spot, asked), heard: at => this.heard(at), nearSize: () => this.nearSize(), nearestSize: () => this.nearestSize(), goTarget: target => this.goTarget(target) };
  }
  /** I-193: the nearest she walks to by herself, "only the face", on this screen for her height (null before both are known). */
  nearestSize(): number | null { try { return nearestWalkSize(this.world(), this.heightM); } catch { return null; } }
  /**
   * I-193 numbers: ⟦go 30% 1.2m⟧ as a spot on this screen: the percent is her share across, the metres go through the screen formula backwards
   * (screen-terms sizeForToldM: the same ruler as the told distance, so "1.2 m" looks the same on a laptop and a 27" screen). Not clamped here:
   * her-position/go.ts keeps it between the farthest and the nearest. null: nothing usable (no height yet).
   */
  goTarget(target: GoTarget): { across?: number; size?: number } | null {
    const across = typeof target.percent === 'number' && Number.isFinite(target.percent) ? target.percent / 100 : undefined;
    const size = typeof target.metres === 'number' && Number.isFinite(target.metres) ? sizeForToldM(this.heightM, Math.max(0.05, target.metres)) ?? undefined : undefined;
    return across === undefined && size === undefined ? null : { ...(across !== undefined ? { across } : {}), ...(size !== undefined ? { size } : {}) };
  }
  /** A walk of hers ended here (world m): her place now, kept as her last place. `byUser`: you walked her there. */
  arrived(frame: ScreenFrame, at: Placement, byUser = false): Placement {
    this.byUser = byUser || (!!this.askedFor && Math.hypot(at.xM - this.askedFor.xM, at.depthM - this.askedFor.depthM) < 0.15); this.askedFor = null; this.stood = ++stands; this.placement = clampPlacement(at); this.keeper.walked(frame, this.placement, this.heightM); return this.placement; }

  /** The developer knob: along your line of sight to her (she keeps her place across the screen and only grows or shrinks). */
  knobDepth(depthM: number, viewerDistanceM: number): void {
    this.depthM = clampPlacement({ xM: 0, depthM }).depthM;
    if (this.placement) { const d = viewerDistanceM; this.placement = clampPlacement({ xM: this.placement.xM * (d + this.depthM) / (d + this.placement.depthM), depthM: this.depthM }); }
  }

  /**
   * I-211: what the turn's position line says (null before she is placed and measured); `taskbar`: the display has one. The distances are the screen
   * formula's: the same look is the same number on every computer, never the world's metres behind the glass.
   */
  facts(): HerPlaceFacts | null {
    const spot = this.here(), world = this.world();
    if (!spot || !world || !this.placement) return null;
    const place = this.keeper.defaultLook, height = this.heightM!;
    return { spot, facts: { full: this.full(spot), taskbar: world.workArea.height < world.display.height, distanceM: toldDistanceM(height, spot.size), seen: herSeen(world, { heightM: height }, this.placement.depthM),
      defaultPlace: place ? { ...place, distanceM: toldDistanceM(height, place.size) } : null, table: nearTable(world, height) } }; // I-193: how big, the near-far table
  }
}
