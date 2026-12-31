/**
 * I-271: the user's camera in full screen. Two cameras: `lens` is her world's own (the viewer's eye, framed by floor-framing.ts; where she
 * walks, arrives and is pulled is reckoned there, as before), `view` is the one the page draws, hit-tests and projects with. Every frame
 * the view is the lens turned round her body and then looked at through another part of the glass (an off-axis frustum: zoom and pan), so
 * everything that reads `view` (her silhouette, the bubble, the hands, the fog) is right by itself.
 *
 *  - nothing set: the view is the lens, number for number;
 *  - she comes nearer than where it was set: it hands over to her (shared/unbound/camera-view/fade.ts);
 *  - moved while she is close for a moment: it obeys, and becomes what it is worth where she stands as she walks back (visit.ts);
 *  - she comes out again somewhere else, or as another model (unseen, and alone on stage): the same picture of her, not the same zoom;
 *  - she walks: the turn round her eases out so she walks the way she faces, and back once she stands. There is no ground or wall in the
 *    picture, so a camera going round her and she turning round are the same picture;
 *  - every number is on a critically damped spring: a preset glides, a hand is followed closely, nothing jumps (`cut` aside: nobody sees her).
 */
import { Quaternion, Vector3 } from 'three';
import { CAMERA_VIEW_KNOBS, CalmSpring, NEUTRAL_SETUP, cameraShare, facePlace, isNeutral, presetSetup, settledSetup, turnOf, visiting, wayHome, zoomFor, type CameraPreset, type CameraSetup, type CameraViewKnobs } from '../../../shared/unbound/camera-view';
import { framingBand, framingGeometry } from '../../../shared/unbound/framing/floor';
import { FLOOR_FRAMING_KNOBS } from '../../../shared/unbound/framing/knobs';
import { sizeAtDepth } from '../../../shared/unbound/screen-terms';
import { HOME_FEET_MARGIN_DIP, type Frustum } from '../../../shared/unbound/world';
import type { UnboundWorld } from '../../../shared/unbound/scene';
import type { WorldCamera } from '../camera';
import { UNITS_PER_M } from '../figure';

/** Her body as the camera reads it. */
export interface RigFigure { readonly rootM: { x: number; z: number }; readonly heightM: number; readonly walking: boolean; /** Her head's joint as it is drawn, her sleep pose with it (figure.ts `sense` is read before that). */ readonly head?: { readonly matrixWorld: { readonly elements: ArrayLike<number> } } | null }
/** `tallY`: where her crown would be, standing. */
interface Picture { headX: number; headY: number; feetY: number; crownY: number; tallY: number }

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), RAD = Math.PI / 180;
/** Where the picture is all hers again, a share of where the close-up band begins: before a kiss's place, and with room left for her to grow in. */
const HANDED_AT = 0.5;
/**
 * She sits on the floor or lies (asleep, say): the picture goes down with her head, so that a camera brought near still has her in it. A bow, a
 * nod and a chair do not move it. All shares of her height: her head's joint standing, how far down it must be for the picture to begin to
 * follow, and to follow all the way.
 */
const HEAD_AT = 0.87, DOWN = [0.24, 0.42] as const;
const downOf = (figure: RigFigure): number => {
  const down = HEAD_AT - (figure.head ? figure.head.matrixWorld.elements[13] / UNITS_PER_M : Infinity) / figure.heightM, k = Math.min(1, Math.max(0, (down - DOWN[0]) / (DOWN[1] - DOWN[0])));
  return down > 0 ? down * k * k * (3 - 2 * k) * figure.heightM : 0;
};
/** So far on her way back she is back. */
const BACK_AT = 0.96;
/** The point of her the camera goes round (a share of her height), and half her width when the page has not measured it (a share of her height). */
const ROUND_AT = 0.55, HALF_WIDTH = 0.2;

/** The numbers on springs, as the springs hold them. */
type Moved = Record<'zoom' | 'yaw' | 'pitch' | 'panX' | 'panY' | 'own', number>;
const KEYS = ['zoom', 'yaw', 'pitch', 'panX', 'panY', 'own'] as const;
const movedOf = (t: Readonly<CameraSetup>): Moved => ({ zoom: Math.log(t.zoom), yaw: t.yaw, pitch: t.pitch, panX: t.panX, panY: t.panY, own: t.own });

export class CameraRig {
  private setup: CameraSetup = { ...NEUTRAL_SETUP };
  private readonly s = { zoom: new CalmSpring(0), yaw: new CalmSpring(0), pitch: new CalmSpring(0), panX: new CalmSpring(0), panY: new CalmSpring(0), own: new CalmSpring(1), walk: new CalmSpring(1) };
  private hand = false;
  /** Moved while she is close for a moment: the setup for where she stands, how it differs from the one now, and how far she is on her way back. */
  private home: { setup: CameraSetup; by: Moved; way: number } | null = null;
  /** What a hand started from while she is close: what was kept, and what was on the screen. */
  private from: { kept: CameraSetup; seen: CameraSetup } | null = null;
  private homeSize = 0;
  /** How tall she was in the last frame; `fit`: the first frame of what was kept is to come. */
  private tallM = 0;
  private fit = false;
  /** What is kept became other numbers without a hand (the page tells the host once she is seen). */
  rekept = false;
  private share = 1;
  private sizeNow = 0;
  private body: { x: number; z: number; heightM: number; faceM: number } | null = null;
  private world: UnboundWorld | null = null;
  /** How far down her head is (m). */
  private readonly down = new CalmSpring(0);
  private downTo = 0;
  private readonly turn = new Quaternion();
  private readonly tilt = new Quaternion();
  private readonly back = new Quaternion();
  private readonly at = new Vector3();
  private readonly round = new Vector3();

  constructor(private readonly lens: WorldCamera, private readonly view: WorldCamera, private readonly knobs: CameraViewKnobs = CAMERA_VIEW_KNOBS,
    /** Nobody else is on stage. */ private readonly alone: () => boolean = () => true) {}

  /** What the camera is set to (where it is going). */
  get target(): CameraSetup { return { ...this.setup }; }
  /** What is kept of it: for where she stands, also when it was set while she was close. */
  get kept(): CameraSetup { return { ...(this.home?.setup ?? this.setup) }; }
  /** How big she is by herself now (screen-terms size; 0 before her first frame). */
  get size(): number { return this.sizeNow; }
  /** How big she looks now. */
  get shownSize(): number { return this.sizeNow * Math.exp(this.value('zoom') * this.share); }
  /** The camera is still gliding: the page draws at its full rate. */
  get moving(): boolean {
    const { zoom, yaw, pitch, panX, panY, own, walk } = this.s;
    return this.hand || [zoom, yaw, pitch, panX, panY, own].some(one => Math.abs(one.velocity) > 1e-3) || (this.setup.yaw !== 0 && Math.abs(walk.velocity) > 1e-3) || Math.abs(zoom.value - Math.log(this.setup.zoom)) > 1e-3 || (!this.neutral && Math.abs(this.down.velocity) > 1e-3);
  }
  /** Nothing set and nothing left of it: the view is the lens. */
  get neutral(): boolean { const { zoom, yaw, pitch, panX, panY, own } = this.s; return !this.home && isNeutral(this.setup) && zoom.value === 0 && yaw.value === 0 && pitch.value === 0 && panX.value === 0 && panY.value === 0 && own.value === 1; }

  /** The page's first one: there at once. `fit`: as the same picture of her where she comes out now. */
  start(setup: Readonly<CameraSetup>, fit: boolean): void { this.set(setup); this.cut(); this.fit = fit; }
  /** Another setup: glides there. `what`: it is this preset. */
  set(setup: Readonly<CameraSetup>, what: CameraPreset | null = null): void {
    this.setup = { ...setup };
    if (this.from) this.setup.refSize ??= this.sizeNow;
    if (this.from) this.goHome(what ? presetSetup(what, this.homeSize) : isNeutral(setup) ? { ...NEUTRAL_SETUP } : settledSetup(this.from.kept, this.from.seen, setup, this.sizeNow, this.homeSize), this.home?.way ?? 0);
    if (this.home && isNeutral(setup) && isNeutral(this.home.setup)) this.home = this.from = null; // back to normal, near or far
    // The short way round.
    this.s.yaw.shift(turnOf(this.s.yaw.value - setup.yaw) - (this.s.yaw.value - setup.yaw));
  }
  /** What was set on another page: for where she stands. Close just now, her picture stays and becomes it on her way back. */
  adopt(setup: Readonly<CameraSetup>): void { this.rebase(); if (this.from) this.goHome({ ...setup, refSize: this.homeSize }, 0); else this.set(setup); }
  /** The hand is on the camera: it follows closely, and she keeps the turn while she walks. */
  hold(on: boolean): void { this.hand = on; }
  /** Unseen (another screen, the first frame): the camera is where it is set. */
  cut(): void { this.setup = this.kept; this.home = this.from = null; const s = this.s, t = this.setup; s.zoom.set(Math.log(t.zoom)); s.yaw.set(t.yaw); s.pitch.set(t.pitch); s.panX.set(t.panX); s.panY.set(t.panY); s.own.set(t.own); this.down.set(this.downTo); }
  /**
   * What is on the screen now, said for where she stands now (she may have come nearer since it was set): what a hand or a preset starts from.
   * The picture does not change.
   */
  rebase(): CameraSetup {
    const kept = this.kept; this.fold();
    const k = this.share, t = this.setup, s = this.s;
    const scaled = (one: CalmSpring, value: number) => { one.value *= k; one.velocity *= k; return value * k; };
    s.own.value = 1 - (1 - s.own.value) * k; s.own.velocity *= k;
    this.setup = { own: 1 - (1 - t.own) * k, zoom: Math.exp(scaled(s.zoom, Math.log(t.zoom))), yaw: scaled(s.yaw, t.yaw), pitch: scaled(s.pitch, t.pitch), panX: scaled(s.panX, t.panX), panY: scaled(s.panY, t.panY), refSize: this.sizeNow > 0 ? this.sizeNow : t.refSize };
    this.share = 1;
    this.from = visiting(this.sizeNow, this.homeSize) ? { kept, seen: this.target } : null;
    if (this.from) this.goHome({ ...kept, refSize: this.homeSize }, 0);
    return this.target;
  }

  /**
   * Unseen, she stands somewhere else than where this was set (she comes out again), or is another model: what the user chose is the picture, so
   * the zoom becomes what gives it here. `taller`: her height over the one before. With others on stage the zoom is everyone's: it stays, and
   * who is taller stays taller.
   */
  private samePicture(taller = 1): void {
    this.cut(); this.fit = false;
    const t = this.setup, size = this.sizeNow;
    if (t.refSize === null || !(size > 0)) return;
    if (!this.alone()) { t.refSize *= taller; return; }
    const zoom = t.zoom === 1 ? 1 : zoomFor(t.zoom * t.refSize / size, size);
    if (Math.abs(zoom / t.zoom - 1) > 0.01) this.rekept = true;
    t.zoom = zoom; t.refSize = size; this.s.zoom.set(Math.log(zoom));
  }
  private value(key: keyof Moved): number { return this.s[key].value + (this.home ? this.home.by[key] * this.home.way : 0); }
  private goHome(setup: CameraSetup, way: number): void {
    const to = movedOf(setup), now = movedOf(this.setup);
    this.home = { setup, way, by: { zoom: to.zoom - now.zoom, yaw: turnOf(to.yaw - now.yaw), pitch: to.pitch - now.pitch, panX: to.panX - now.panX, panY: to.panY - now.panY, own: to.own - now.own } };
  }
  /** Where she is on her way back becomes the setup itself; the picture does not change. */
  private fold(): void {
    if (!this.home) return;
    const { by, way } = this.home, t = this.setup;
    for (const key of KEYS) this.s[key].value += by[key] * way;
    this.setup = { zoom: t.zoom * Math.exp(by.zoom * way), yaw: t.yaw + by.yaw * way, pitch: t.pitch + by.pitch * way, panX: t.panX + by.panX * way, panY: t.panY + by.panY * way, own: t.own + by.own * way, refSize: t.refSize };
    this.home = null;
  }

  /** Every frame, after the lens is framed on her body. Returns the frustum the page draws with. */
  frame(dt: number, frustum: Frustum, world: UnboundWorld | null, figure: RigFigure | null, faceM: number | null): Frustum {
    const s = this.s, t = this.setup, rate = this.hand ? this.knobs.handRate : this.knobs.easeRate;
    s.zoom.step(Math.log(t.zoom), rate, dt); s.yaw.step(t.yaw, rate, dt); s.pitch.step(t.pitch, rate, dt); s.panX.step(t.panX, rate, dt); s.panY.step(t.panY, rate, dt); s.own.step(t.own, rate, dt);
    s.walk.step(figure?.walking && !this.hand ? 0 : 1, this.knobs.turnRate, dt);
    this.world = world;
    this.downTo = figure && figure.heightM > 0 ? downOf(figure) : 0; this.down.step(this.downTo, this.knobs.turnRate, dt);
    this.body = figure && figure.heightM > 0 ? { x: figure.rootM.x, z: figure.rootM.z, heightM: figure.heightM, faceM: faceM ?? figure.heightM * 0.92 } : null;
    if (this.body && world) {
      this.sizeNow = sizeAtDepth(world, this.body.heightM, -this.body.z) ?? 0;
      this.homeSize = sizeAtDepth(world, this.body.heightM, world.placement.depthM) ?? 0;
      const taller = this.tallM > 0 ? this.body.heightM / this.tallM : 1; this.tallM = this.body.heightM;
      if (this.fit || Math.abs(taller - 1) > 1e-3) this.samePicture(taller);
      const geometry = framingGeometry(world, FLOOR_FRAMING_KNOBS), band = geometry ? framingBand(geometry, this.body.heightM) : null;
      const close = band ? sizeAtDepth(world, this.body.heightM, band.closeDepthM * HANDED_AT) ?? 0 : 0, shareOf = (one: CameraSetup) => cameraShare(this.sizeNow, one.refSize, one.zoom, close);
      const was = this.home?.way ?? 0, homeRef = this.home?.setup.refSize ?? this.homeSize;
      if (this.home) this.home.way = wayHome(this.sizeNow, this.setup.refSize ?? 0, homeRef);
      // She was not visiting but on her way to stand here: what was set on the way is for here.
      if (this.home && Math.abs(this.homeSize / homeRef - 1) > 0.03 && !visiting(this.sizeNow, this.homeSize)) { this.rebase(); this.rekept = true; }
      if (this.home && this.home.way >= BACK_AT) { // she stands again: what is kept is the setup (the springs glide the last bit)
        const kept = this.kept, { by, way } = this.home; this.fold(); this.from = null; this.setup = kept;
        if (dt > 0) for (const key of KEYS) s[key].velocity += by[key] * (way - was) / dt; // still moving as she was
        s.yaw.shift(turnOf(s.yaw.value - kept.yaw) - (s.yaw.value - kept.yaw));
        const k = shareOf(kept); if (k > 0) { for (const key of KEYS) { s[key].velocity /= k; if (key !== 'own') s[key].value /= k; } s.own.value = 1 - (1 - s.own.value) / k; }
      }
      this.share = shareOf(this.setup);
    }
    return this.look(frustum);
  }

  /** The view for this lens frustum as things are now (the near plane moved, a new scene): no time passes. */
  look(frustum: Frustum): Frustum {
    const { lens, view, body, world, share } = this, s = this.s;
    view.position.copy(lens.position);
    view.quaternion.identity();
    let shown = frustum;
    if (body && world && !this.neutral && share > 0) {
      const own = this.picture(frustum);
      const yaw = this.value('yaw') * share * s.walk.value * RAD, pitch = this.value('pitch') * share * RAD, zoom = Math.exp(this.value('zoom') * share);
      view.quaternion.copy(this.turn.setFromAxisAngle(Y, yaw)).multiply(this.tilt.setFromAxisAngle(X, -pitch));
      this.round.set(body.x, body.heightM * ROUND_AT, body.z).multiplyScalar(UNITS_PER_M);
      view.position.sub(this.round).applyQuaternion(view.quaternion).add(this.round);
      const turned = this.picture(frustum);
      if (own && turned) {
        const through = world.mapping === 'fit' ? world.display : world.window, area = world.workArea, width = frustum.right - frustum.left, height = frustum.top - frustum.bottom;
        const face = facePlace({ own, turned, zoom, panX: this.value('panX') * share, panY: this.value('panY') * share, keepOwn: 1 - (1 - this.value('own')) * share, halfWidth: (own.feetY - own.tallY) * HALF_WIDTH * height / width,
          frame: { lineY: (area.y + area.height - HOME_FEET_MARGIN_DIP - through.y) / through.height, topY: (area.y + area.height * FLOOR_FRAMING_KNOBS.topMarginShare - through.y) / through.height, aspect: width / height } });
        // The part of the glass that fills the picture: a point p shows at zoom × (p − her face) + where her face goes.
        const x0 = turned.headX - face.x / zoom, y0 = turned.headY - face.y / zoom;
        shown = { ...frustum, left: frustum.left + x0 * width, right: frustum.left + (x0 + 1 / zoom) * width, top: frustum.top - y0 * height, bottom: frustum.top - (y0 + 1 / zoom) * height };
      }
    }
    view.updateMatrixWorld(true);
    view.setFrustum(shown);
    return shown;
  }

  /** Where her face, feet and crown are in the picture (shares, y down) through this frustum from where the view is; null: not in front of it. */
  private picture(frustum: Frustum): Picture | null {
    const body = this.body!, down = this.down.value, face = this.shareAt(body.faceM - down, frustum), feet = this.shareAt(0, frustum), crown = this.shareAt(body.heightM - down, frustum), tall = this.shareAt(body.heightM, frustum);
    return face && feet && crown && tall ? { headX: face.x, headY: face.y, feetY: feet.y, crownY: crown.y, tallY: tall.y } : null;
  }
  private shareAt(heightM: number, f: Frustum): { x: number; y: number } | null {
    const body = this.body!, p = this.at.set(body.x, heightM, body.z).multiplyScalar(UNITS_PER_M).sub(this.view.position).applyQuaternion(this.back.copy(this.view.quaternion).invert());
    if (!(p.z < -1e-3)) return null;
    const k = f.near / -p.z;
    return { x: (p.x * k - f.left) / (f.right - f.left), y: (f.top - p.y * k) / (f.top - f.bottom) };
  }
}
