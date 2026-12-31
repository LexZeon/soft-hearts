// T-2045 (docs/claude/2026-12-27-bubble-stays.md): she walks back to her place with a panel or a card open where her head will be. The
// window the user is using does not move; she stops a little to the side of it instead. Decided once, as she sets off; standing still, nothing moves her.
import { Vector3, type PerspectiveCamera } from 'three';
import type { HeadSpot } from '../../../shared/unbound/typing';
import type { Rect } from '../../../shared/unbound/world';
import { UNITS_PER_M } from '../figure';

/** How far aside she may go at most, in head radii: two head widths. Farther than that she stops where she always did. */
const FARTHEST = 4;

/** The windows open over her screen: those that can still be tapped, and those only saying how something ended before they go. */
export interface CardsUp { open: readonly Rect[]; leaving: readonly Rect[] }
const covered = (head: HeadSpot, cards: readonly Rect[]) =>
  cards.some(card => card.x < head.x + head.r && head.x - head.r < card.x + card.width && card.y < head.y + head.r && head.y - head.r < card.y + card.height);

/**
 * How far (CSS px, sideways) a head has to stand from where it would be so that no open card or panel lies on it; the least there is,
 * on screen. 0: it is clear already, or there is no near place that is.
 */
export function asidePx(head: HeadSpot, cards: readonly Rect[], width: number, leaving: readonly Rect[] = []): number {
  if (leaving.length) {
    // Clear of everything if there is such a place; failing that, at least of what can still be tapped.
    const all = [...cards, ...leaving];
    return asidePx(head, all, width) || (covered(head, all) ? asidePx(head, cards, width) : 0);
  }
  const inTheWay = (x: number) => covered({ ...head, x }, cards);
  if (!inTheWay(head.x)) return 0;
  const near = cards.flatMap(card => [card.x - head.r - 1, card.x + card.width + head.r + 1])
    .filter(x => x >= head.r && x <= width - head.r && !inTheWay(x) && Math.abs(x - head.x) <= FARTHEST * head.r)
    .sort((a, b) => Math.abs(a - head.x) - Math.abs(b - head.x));
  return near.length ? near[0]! - head.x : 0;
}

export interface WalkingHome {
  readonly rootM: { x: number; z: number };
  readonly heightM: number;
  readonly mesh: { position: { y: number } };
}
/** Nearer her place than this she is not walking back to it: she stands there. */
const THERE_M = 0.1;

/** Her place for this walk back: as it is, or moved aside so the open cards do not lie on her face. `eye`: her eye height seen from there (m). */
export function homeClearOfCards(home: { xM: number; depthM: number }, figure: WalkingHome, cards: CardsUp, camera: PerspectiveCamera,
  eye: number | null, width: number, height: number, onHerWay = false): { xM: number; depthM: number } {
  if (!cards.open.length && !cards.leaving.length || !(figure.heightM > 0)) return home;
  if (!onHerWay && Math.hypot(home.xM - figure.rootM.x, -home.depthM - figure.rootM.z) < THERE_M) return home;
  const seen = camera.clone();
  if (eye !== null) seen.position.y = eye * UNITS_PER_M;
  seen.updateMatrixWorld(true);
  const tall = figure.heightM * UNITS_PER_M;
  const point = new Vector3(home.xM * UNITS_PER_M, figure.mesh.position.y + tall * 0.93, -home.depthM * UNITS_PER_M);
  const ahead = -point.clone().applyMatrix4(seen.matrixWorldInverse).z;
  if (!(ahead > 1e-3)) return home;
  const perUnit = seen.projectionMatrix.elements[5]! * height / 2 / ahead;
  point.project(seen);
  const aside = asidePx({ x: (point.x + 1) / 2 * width, y: (1 - point.y) / 2 * height, r: tall * 0.075 * perUnit }, cards.open, width, cards.leaving);
  return aside ? { xM: home.xM + aside / perUnit / UNITS_PER_M, depthM: home.depthM } : home;
}

/** What the walk back is judged by, this frame. */
export interface HomeView {
  camera: PerspectiveCamera; width: number; height: number;
  /** Her eye height seen from so far back (m); null: not known, the camera as it is. */
  eye(depthM: number): number | null;
  walking: boolean;
  /** A pull, a peek or the face station has her: the walk is no longer this one. */
  adjusting: boolean;
}
type Walker = WalkingHome & { place(at: { xM: number; depthM: number }): void };

/**
 * One walk back to her place (T-2057): a panel opened while she is still on her way moves where she stops; a changed goal is handed to her
 * gait as any new goal is. Once she has stood, or something else has taken her, a panel moves nothing.
 */
export class WalkHome {
  private way: { home: { xM: number; depthM: number }; aim: { xM: number; depthM: number }; cards: string; walked: boolean } | null = null;

  start(figure: Walker, home: { xM: number; depthM: number }, cards: CardsUp, view: HomeView): void {
    const aim = homeClearOfCards(home, figure, cards, view.camera, view.eye(home.depthM), view.width, view.height);
    this.way = { home: { ...home }, aim, cards: JSON.stringify(cards), walked: false };
    figure.place(aim);
  }

  frame(figure: Walker, cards: CardsUp, view: HomeView): void {
    const way = this.way;
    if (!way) return;
    if (view.adjusting || (way.walked && !view.walking)) { this.way = null; return; }
    way.walked ||= view.walking;
    const now = JSON.stringify(cards);
    if (now === way.cards) return;
    way.cards = now;
    const aim = homeClearOfCards(way.home, figure, cards, view.camera, view.eye(way.home.depthM), view.width, view.height, true);
    if (aim.xM === way.aim.xM && aim.depthM === way.aim.depthM) return;
    way.aim = aim;
    figure.place(aim);
  }

  stop(): void { this.way = null; }
}
