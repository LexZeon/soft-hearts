/**
 * I-078 第 1 步: which sleep pose fits the user's camera (docs/mood/fatigue-sleep-and-furniture.md「相机感知睡姿」).
 *
 * The camera is never moved, turned or reframed here: it is only read. Each candidate pose (lying on a pillow with her head
 * to the camera's left or right, napping on the desk facing left or right, the seated doze) is placed by sleep-postures.ts;
 * this module slides it sideways along the camera's horizontal (her placement, not the camera) to keep her head well inside
 * the window, then scores it:
 *  - the head volume (head capsule + hair margin, a sphere) must project inside the window with a margin on every side (not
 *    just its center in the frustum), in front of the camera;
 *  - more of the body in frame is better; a long slide is worse;
 *  - her preference for the kind (character, closeness, variety) comes in from the caller.
 * Candidates whose head does not fit are dropped; none fits → the caller keeps the standing doze (head only, I-024).
 */
import { Vector3, type Camera, type PerspectiveCamera } from 'three';
import { finished, placeSteps, placeWaypoint, type PlacedPose, type SleepKind, type SleepRig, type SleepSide, type Steps } from './sleep-postures';
import { SKIRT } from './sleep-hem';
import { BED_STYLES } from './sleep-styles';
import type { BedPose } from '../../shared/mood';
import { SLEEP_BODY_KNOBS } from '../../shared/behaviors/sleep-body/knobs';

export interface FrameView { camera: Camera; width: number; height: number }
export interface HeadFit {
  /** Smallest distance (NDC, 0..1 of the half window) from the head sphere's edge to a window edge; < 0: cut off. */
  margin: number;
  /** The sphere is in front of the camera. */
  front: boolean;
}

const point = new Vector3(), side = new Vector3();
/** How the head sphere sits in the window (perspective or orthographic camera). */
export function headFit(center: Vector3, radius: number, view: FrameView): HeadFit {
  const camera = view.camera as PerspectiveCamera;
  camera.updateMatrixWorld?.();
  point.copy(center).applyMatrix4(camera.matrixWorldInverse);
  const depth = -point.z;
  if (!(depth > 1e-3)) return { margin: -1, front: false };
  point.copy(center).project(camera);
  if (![point.x, point.y].every(Number.isFinite)) return { margin: -1, front: false };
  // The projected radius: project a point one radius to the side (camera space) and measure.
  side.copy(center).applyMatrix4(camera.matrixWorldInverse); side.x += radius; side.applyMatrix4(camera.matrixWorld).project(camera);
  const rx = Math.abs(side.x - point.x);
  const aspect = view.width > 0 && view.height > 0 ? view.width / view.height : 1;
  const ry = rx * aspect;
  const margin = Math.min(1 - (point.x + rx), (point.x - rx) + 1, 1 - (point.y + ry), (point.y - ry) + 1);
  return { margin, front: true };
}

/** Share (0..1) of the given body points inside the window. */
export function bodyInFrame(points: readonly Vector3[], view: FrameView, aside = 0): number {
  if (!points.length) return 0;
  let inside = 0;
  for (const p of points) {
    point.copy(p).project(view.camera);
    if (Math.abs(point.x) <= 1 - aside && Math.abs(point.y) <= 1 && point.z >= -1 && point.z <= 1) inside++;
  }
  return inside / points.length;
}

/** How far what she sleeps at (the desk's top, the pillow) reaches past the window's sides (NDC; 0 or less: whole). */
export function thingsOut(placed: PlacedPose, view: FrameView): number {
  let far = -1;
  for (const thing of [placed.desk, placed.pillow]) if (thing) for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
    const cos = Math.cos(thing.yaw), sin = Math.sin(thing.yaw), across = x * thing.width, deep = z * thing.depth;
    far = Math.max(far, Math.abs(point.set(thing.center.x + cos * across + sin * deep, thing.center.y, thing.center.z - sin * across + cos * deep).project(view.camera).x));
  }
  return far - 1;
}

/** The horizontal direction to the camera's right (world, y = 0) and the camera's yaw as seen from `from`. */
export function cameraFacing(camera: Camera, from: Vector3): { right: Vector3; yaw: number } {
  camera.updateMatrixWorld?.();
  const position = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const toCamera = position.sub(from).setY(0);
  const yaw = toCamera.lengthSq() > 1e-8 ? Math.atan2(toCamera.x, toCamera.z) : 0;
  return { right: new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), yaw };
}

export interface SleepCandidate {
  kind: SleepKind;
  side: SleepSide;
  /** I-308: one of tonight's own ways (absent: the poses as they were). */
  style?: BedPose;
  /** The planned pose, slid sideways by `slide` (model units along the camera's right). */
  placed: PlacedPose;
  /** The seiza waypoint for the same facing (same slide). */
  waypoint: PlacedPose;
  slide: number;
  fit: HeadFit;
  body: number;
  /** fit and body combined with the caller's preference. */
  score: number;
  fits: boolean;
  /** Full screen, a night's own pose: how far behind where she stands she would have to lie to be above that edge (share of her height). */
  back?: number;
  /** Full screen, a night's own pose: the edge her floor runs along (sleep-way-down.ts keeps her behind it on the way down too). */
  line?: FloorEdge | null;
}
/** `short`: how far a point is before the edge (it has to go that much farther along `ahead`). */
export interface FloorEdge { short(p: Vector3): number; ahead: Vector3 }

/** A night's pose is hers when at least `body` of her shows with her head whole; `step`: over any score, so that the order decides. `whole`: lying in full screen, what each share of her on the screen is worth beside a slide (framing.slideCost): her feet are worth one; `aside`: her joints this far (of half the screen) inside its sides, so that her shoes and hair are on it too. */
// `things`: in her small window the desk she sleeps at keeps this much from its sides (it was cut off at the left).
export const NIGHT = Object.freeze({ body: 0.6, step: 100, whole: 6, aside: 0.28, things: 0.04 });
/** Full screen: her floor runs along the bottom of the screen. Lying there (behindTheLine) her head keeps this much from the edge, a little less than anywhere else (framing.headMargin). */
export const ON_THE_FLOOR_LINE = 0.055;

/** That edge: the camera's own (the ray through the middle of the screen's bottom, met at each part's height); back is the way the camera looks (`ahead`), so it holds wherever she stands before it. */
function floorEdge(rig: SleepRig, view: FrameView, ahead: Vector3): FloorEdge | null {
  const { camera } = view, eye = new Vector3().setFromMatrixPosition(camera.matrixWorld), ray = new Vector3(0, -1, 0.5).unproject(camera).sub(eye);
  if (!(ray.y < -1e-6)) return null; // it does not look down at the floor at all
  const slope = ray.dot(ahead) / -ray.y;
  return { ahead, short: p => (eye.y - Math.max(rig.floorY, p.y)) * slope - p.clone().sub(eye).dot(ahead) };
}
/** How far back she sleeps from where she stood, so that her hands, her lower leg, the pillow's front and the desk's feet are above that edge too. */
function behindTheLine(rig: SleepRig, placed: PlacedPose, view: FrameView, edge: FloorEdge | null, need: number): Vector3 {
  if (!edge) return new Vector3();
  const { ahead } = edge, thick = rig.height * (placed.desk ? 0.045 : 0.085), low = new Vector3(), short = (p: Vector3, down: number) => edge.short(low.copy(p).setY(p.y - down));
  const d = placed.desk, desk = d && Math.abs(Math.cos(d.yaw) * ahead.x - Math.sin(d.yaw) * ahead.z) * d.width / 2 + Math.abs(Math.sin(d.yaw) * ahead.x + Math.cos(d.yaw) * ahead.z) * d.depth / 2;
  const front = Math.max(d ? short(d.center, 0) + desk! * 0.85 : -Infinity, ...placed.body.map(p => short(p, thick) + thick), placed.pillow ? short(placed.pillow.center, 0) + placed.pillow.depth / 2 : -Infinity);
  let back = Math.max(0, front);
  const most = rig.height, step = rig.height * 0.03, head = (by: number) => headFit(placed.head.center.clone().addScaledVector(ahead, by), placed.head.radius, view).margin;
  while (back < most && head(back) < need && head(back + step) > head(back)) back += step; // and her head its margin above it
  return ahead.clone().multiplyScalar(Math.min(most, back));
}

export interface ChooseInput {
  rig: SleepRig;
  view: FrameView;
  /** Her stance now (the center bone's rest position is used when absent). */
  from?: Vector3;
  /** Preference per kind (0..1+; the caller's character, closeness, variety). Missing kinds are not tried. */
  prefer: Partial<Record<SleepKind, number>>;
  /** Closeness 0..1 (hug variant share). */
  hug?: number;
  /** I-308: tonight's order of ways to sleep: the first that fits is hers, whatever the others would score. */
  night?: readonly BedPose[] | null;
  /** The choice she has (candidateKey): looked at whatever comes before it in the night's order. */
  keep?: string | null;
  /** How far tonight's pose keeps her head from the window's edge (absent: the knob framing.headMargin, as everyone). */
  edge?: number;
}

/** Shift a placed pose by `by` (model units): the center offset, the head, the body points and the props move together. */
export function shiftPose(placed: PlacedPose, by: Vector3): PlacedPose {
  const move = (v: Vector3) => v.clone().add(by);
  return { ...placed, centerOffset: move(placed.centerOffset), head: { center: move(placed.head.center), radius: placed.head.radius }, body: placed.body.map(move),
    pillow: placed.pillow && { ...placed.pillow, center: move(placed.pillow.center) }, desk: placed.desk && { ...placed.desk, center: move(placed.desk.center) } };
}

/** Every candidate, placed, slid and scored (best first); of a night's order none past the first that fits, for none of those could win. Pure: the camera is only read. */
export function sleepCandidates(input: ChooseInput): SleepCandidate[] {
  const { rig, view } = input, knobs = SLEEP_BODY_KNOBS.framing;
  const from = input.from ?? rig.bones[rig.slot.center].rest;
  const { right, yaw } = cameraFacing(view.camera, from);
  const ahead = view.camera.getWorldDirection(new Vector3()).setY(0).normalize();
  const out: SleepCandidate[] = [];
  const night = input.night?.length && (input.prefer.lie || input.prefer.desk) ? input.night : null;
  const kinds: [SleepKind, SleepSide, BedPose?][] = night ? [...night.flatMap(style => ([-1, 1] as const).map((s): [SleepKind, SleepSide, BedPose] => [BED_STYLES[style].kind, s, style])), ['sit', 1]]
    : [['lie', -1], ['lie', 1], ['desk', -1], ['desk', 1], ['sit', 1]];
  let found = -1;
  for (const [kind, sideOf, style] of kinds) {
    if (night && found >= 0 && (!style || night.indexOf(style) > found) && candidateKey({ kind, side: sideOf, style }) !== input.keep) continue;
    const prefer = input.prefer[kind];
    if (!(prefer !== undefined && prefer > 0) || (kind === 'sit' && rig.skirt)) continue; // on her heels facing you: not in a skirt (sleep-hem.ts)
    const { base: laid, waypoint } = placed(rig, kind, sideOf, yaw, input.hug ?? 0, style);
    const line = !!style && kind !== 'sit' && input.edge !== undefined, edge = line ? floorEdge(rig, view, ahead) : null, bodyWeight = line ? NIGHT.whole : knobs.bodyWeight, along = line ? new Vector3(-ahead.z, 0, ahead.x) : right; // along the edge she lies on
    // Slide along the camera's right: the best of a few positions within ± maxSlide heights (none for the seated doze).
    const max = kind === 'sit' ? 0 : knobs.maxSlide * rig.height, steps = kind === 'sit' ? 0 : 8;
    const need = style ? input.edge ?? knobs.headMargin : knobs.headMargin;
    let best: { slide: number; back: number; placed: PlacedPose; fit: HeadFit; body: number; value: number } | null = null;
    for (let k = -steps; k <= steps; k++) {
      const slide = steps ? max * k / steps : 0, slid = shiftPose(laid, along.clone().multiplyScalar(slide));
      const by = line ? behindTheLine(rig, slid, view, edge, need) : null, placed = by ? shiftPose(slid, by) : slid;
      const fit = headFit(placed.head.center, placed.head.radius, view), body = bodyInFrame(placed.body, view, line ? NIGHT.aside : 0);
      // A slide where the head fits always beats one where it does not; among those that fit, margin, body and a short slide.
      const ok = fit.front && fit.margin >= need;
      const value = (ok ? 0 : -10 + fit.margin) + Math.min(fit.margin, knobs.marginEnough) * 2 + body * bodyWeight - Math.abs(slide) / rig.height * knobs.slideCost - (style && !line ? Math.max(0, thingsOut(placed, view) + NIGHT.things) * NIGHT.whole : 0);
      if (!best || value > best.value) best = { slide, back: by ? by.length() / rig.height : 0, placed, fit, body, value };
    }
    const fits = !!best && best.fit.front && best.fit.margin >= need && !best.placed.sunk;
    const shifted = shiftPose(waypoint, along.clone().multiplyScalar(best!.slide).add(kind === 'desk' && line ? best!.placed.centerOffset.clone().sub(laid.centerOffset).addScaledVector(along, -best!.slide) : new Vector3())); // at the desk she kneels down where it stands
    if (style && fits && best!.body >= NIGHT.body && found < 0) found = night!.indexOf(style);
    const rank = style && best!.body >= NIGHT.body ? (night!.length - night!.indexOf(style)) * NIGHT.step : 0;
    out.push({ kind, side: sideOf, ...(style ? { style } : {}), placed: best!.placed, waypoint: shifted, slide: best!.slide, fit: best!.fit, body: best!.body,
      score: rank + best!.value + prefer + (kind === 'lie' && rig.skirt ? SKIRT.lie : 0), fits, back: best!.back, ...(edge ? { line: edge } : {}) });
  }
  return out.sort((a, b) => Number(b.fits) - Number(a.fits) || b.score - a.score);
}

/**
 * Placing a pose (the desk's lean solve especially) costs a few milliseconds; the camera only changes the yaw, so placements are
 * kept per rig by kind, side, yaw (whole degrees) and hug (0.05 steps). A camera drag then costs only the slides.
 */
const placements = new WeakMap<SleepRig, Map<string, { base: PlacedPose; waypoint: PlacedPose }>>();
const placementKey = (kind: SleepKind, sideOf: SleepSide, yaw: number, hug: number, style?: BedPose) => {
  const degrees = Math.round(yaw * 180 / Math.PI), share = Math.round(hug * 20) / 20;
  return { degrees, share, key: `${kind}:${sideOf}:${degrees}:${share}:${style ?? ''}` };
};
type Hit = { base: PlacedPose; waypoint: PlacedPose };
const placed = (rig: SleepRig, kind: SleepKind, sideOf: SleepSide, yaw: number, hug: number, style?: BedPose): Hit => finished(placing(rig, kind, sideOf, yaw, hug, style));
function* placing(rig: SleepRig, kind: SleepKind, sideOf: SleepSide, yaw: number, hug: number, style?: BedPose): Steps<Hit> {
  const { degrees, share, key } = placementKey(kind, sideOf, yaw, hug, style);
  let cache = placements.get(rig);
  if (!cache) placements.set(rig, cache = new Map());
  let hit = cache.get(key);
  if (!hit) {
    const cameraYaw = degrees * Math.PI / 180;
    const base = yield* placeSteps(rig, { kind, side: sideOf, cameraYaw, hug: share, ...(style ? { style } : {}) }); yield;
    hit = { base, waypoint: placeWaypoint(rig, { kind, side: sideOf, cameraYaw, ...(style ? { style } : {}) }) };
    if (cache.size > 64) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

/**
 * Tonight's poses solved before one is chosen, a piece a call (a millisecond or two): true once all are there. In one frame, all of them were a stutter
 * just as she set off to bed; the sleep body asks for them while she stands there with nothing to do, and once more as she goes.
 */
const underWay = new WeakMap<SleepRig, { key: string; steps: Steps<Hit> }>();
export function readyForNight(rig: SleepRig, view: FrameView, night: readonly BedPose[], hug: number, pieces = 1): boolean {
  const { yaw } = cameraFacing(view.camera, rig.bones[rig.slot.center].rest);
  for (const style of night) for (const side of [-1, 1] as const) {
    const { key } = placementKey(BED_STYLES[style].kind, side, yaw, hug, style); if (placements.get(rig)?.has(key)) continue;
    let work = underWay.get(rig); if (work?.key !== key) underWay.set(rig, work = { key, steps: placing(rig, BED_STYLES[style].kind, side, yaw, hug, style) });
    for (; pieces > 0; pieces--) if (work.steps.next().done) { underWay.delete(rig); return pieces > 1 && readyForNight(rig, view, night, hug, pieces - 1); }
    return false;
  }
  return true;
}

/** A key for "the same choice" (hysteresis compares choices by it). */
export const candidateKey = (c: { kind: SleepKind; side: SleepSide; style?: BedPose } | null | undefined) => c ? `${c.kind}:${c.side}${c.style ? `:${c.style}` : ''}` : 'stand';
