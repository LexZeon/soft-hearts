import { Matrix4, Vector2, Vector3, Vector4, type Bone, type Camera, type Mesh, type OrthographicCamera, type SkinnedMesh } from 'three';
import { hairAtPress, warmHairPress, type HairSurfaceHit } from './cheek-occlusion';
import { dragStrength } from '../../shared/stage/pinch-drag';
import { HairStrands, type HairLock } from './hair-lock';
import type { HeadFrame } from './head-shape';
import { pinchFrame } from './hair-islands';
import { COMES, HAIR_SLOTS, HairPullDraw } from './hair-pull-shader';
import { HairPinchSpring } from './hair-pinch-spring';
import { earlyOn } from '../../shared/foundation/early-features';

/** I-291. Experiment only: no setting is persisted. An existing cheek guard stays independent. */
export const HAIR_PINCH_TRIAL = false;
/** The constant, or the early-features register (I-307: the edition the user lives with). */
export const hairPinchTrialOn = (): boolean => HAIR_PINCH_TRIAL || earlyOn('hair-pinch');
export type HairView = { camera: Camera; width: number; height: number };
type Hold = { move(x: number, y: number): void; release(x: number, y: number, heldMs?: number): void; cancel(): void; strength(): number; held(): boolean };

/** A hand takes hold of hair at least half opaque where it is pressed (soft edges of a lock are still that lock). */
const SURE = .5;
/** The spring's own reach (hair-pinch-spring.ts): what it calls this much is this lock's limit. */
const REACH = .33;
/** A quick press that stayed within this much of a head's width is a tap: a small flick. */
const TAP_MS = 190, TAP_HEAD = .08;
/** A press within this much (head widths) of a lock still swinging back catches that lock. */
const CATCH = .2;
/** She herself went this far (head widths) from where she was when it was taken (she lay down to sleep, walked, danced): it slips out of the hand. */
const SLIPS = 1.5;

interface Pull {
  /** -1: both slots still swing back; it waits in the hand, still, for the first one free. */
  slot: number; readonly lock: HairLock; readonly hit: HairSurfaceHit; readonly spring: HairPinchSpring; readonly side: -1 | 1;
  held: boolean; born: number;
  /** Where her pose carried the pressed place then (world). */
  readonly from: Vector3;
  /** The hand now (CSS px); how far it went from the press (head widths). */
  x: number; y: number; reach: number;
  /** Taken off what the hand asks for: a lock caught while it swings goes on from where it is. */
  lag: { x: number; y: number };
  shown: { x: number; y: number; tipX: number; tipY: number };
}
const drawn = (mesh: Mesh) => { for (let n: Mesh['parent'] = mesh; n; n = n.parent) if (!n.visible) return false; return true; };
const good = (v: HairView, x: number, y: number) => v.width > 0 && v.height > 0 && [v.width, v.height, x, y].every(Number.isFinite);

/**
 * Taking hold of her hair where it is pressed (one per displayed model and view): the lock there follows the hand, the locks beside it a little,
 * and it swings back when let go (docs/claude/2026-12-23-hair-pinch-seen.md). Only the drawn shape: the pose and the physics are never written.
 */
export class HairPinch {
  private meshes: Mesh[] = [];
  /** Null: no head to be measured on her, so no hair to take hold of (it still shields her cheek). */
  private body: { head: Bone; enabled: () => boolean; frame: HeadFrame; strands: HairStrands; draw: HairPullDraw } | null = null;
  private pulls: Pull[] = [];
  /** Her head now, a head's width as the unit; and the ellipsoid that is her head, as a unit ball. */
  private readonly world = new Matrix4();
  private readonly ball = new Matrix4();
  private readonly moves = Array.from({ length: HAIR_SLOTS * 2 }, () => new Vector3());
  private readonly over = new Vector2();
  private readonly eye = new Vector4();
  constructor(private readonly trial: boolean = hairPinchTrialOn(), private readonly clock: () => number = () => performance.now()) {}

  attach(mesh: SkinnedMesh, head: Bone, enabled: () => boolean): void {
    this.clear();
    if (!this.trial || !head) return;
    const meshes: Mesh[] = [];
    mesh.traverse(o => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
    mesh.updateWorldMatrix(true, true);
    this.meshes = meshes;
    const frame = pinchFrame(meshes, head), own = this.body = frame && { head, enabled, frame, strands: new HairStrands(meshes, head, frame), draw: new HairPullDraw(meshes, frame.skull) };
    // Ahead of the first press, a slice at a time: the hair's pictures (also for the shield over her cheek), then its strands.
    const slice = () => { if (!own || this.body !== own) return; if (own.strands.step()) own.draw.ensure(own.strands.worn); else setTimeout(slice, 16); };
    void warmHairPress(meshes, frame?.islands?.materials).catch(() => {}).then(slice);
  }
  blocks(v: HairView, x: number, y: number): boolean {
    if (!this.meshes.length || !good(v, x, y)) return false;
    try { return hairAtPress(v.camera, this.meshes.filter(drawn), v.width, v.height, x, y, undefined, true); } catch { return false; }
  }
  begin(v: HairView, x: number, y: number): Hold | null {
    // A model may be between load and its first frame: the press then goes on as if there were no hair to take.
    try { return this.take(v, x, y); } catch { return null; }
  }
  private take(v: HairView, x: number, y: number): Hold | null {
    const b = this.body;
    if (!b || !b.enabled() || !good(v, x, y) || this.pulls.some(p => p.held)) return null;
    b.frame.world(b.head, this.world);
    const caught = b.frame.islands ? undefined : this.pulls.find(p => { const at = this.place(p, v); return Math.hypot(at.x - x, at.y - y) < CATCH * at.head; });
    let pull = caught;
    if (!pull) {
      let hit: HairSurfaceHit | null = null;
      if (!hairAtPress(v.camera, this.meshes.filter(drawn), v.width, v.height, x, y, h => { hit = h; }, true, SURE, b.frame.islands) || !hit) return null;
      const lock = b.strands.lock((hit as HairSurfaceHit).mesh, (hit as HairSurfaceHit).vertices, (hit as HairSurfaceHit).barycentric);
      if (!lock) return null;
      const middle = new Vector3().setFromMatrixPosition(this.world), right = new Vector3(1, 0, 0).transformDirection(v.camera.matrixWorld);
      pull = { slot: -1, lock, hit, spring: new HairPinchSpring(), side: (hit as HairSurfaceHit).point.clone().sub(middle).dot(right) >= 0 ? 1 : -1, held: true, born: 0, from: new Vector3(), x, y, reach: 0, lag: { x: 0, y: 0 },
        shown: { x: 0, y: 0, tipX: 0, tipY: 0 } };
      this.pulls.push(pull);
      this.seat(pull);
    }
    const mine = pull, born = this.clock();
    Object.assign(mine, { held: true, born, x, y, reach: 0 });
    mine.from.copy(this.carried(mine));
    const [atX, atY] = this.asked(mine.shown.x, mine.shown.y), want = this.want(mine, v);
    mine.lag = { x: want.x - atX, y: want.y - atY };
    mine.spring.hold(atX, atY); // awake from now, and staying where it is
    const holding = () => this.pulls.includes(mine) && mine.held && mine.born === born, px = this.place(mine, v).head;
    const move = (u: number, w: number) => {
      if (!holding()) return;
      if (!Number.isFinite(u) || !Number.isFinite(w)) { this.letGo(mine); return; }
      mine.x = u; mine.y = w; mine.reach = Math.max(mine.reach, Math.hypot(u - x, w - y) / Math.max(1, px));
    };
    return { move, held: holding, strength: () => dragStrength(mine.reach, 0), cancel: () => { if (holding()) this.letGo(mine); }, release: (u, w, heldMs) => {
      move(u, w);
      if (!holding()) return;
      this.letGo(mine);
      if ((heldMs ?? this.clock() - born) < TAP_MS && mine.reach < TAP_HEAD) mine.spring.flick(.15 * mine.side, .05);
    } };
  }
  /** Into a free slot; none (both last locks still swing back, and neither is thrown to rest for a third): it waits. */
  private seat(p: Pull): boolean {
    const b = this.body;
    if (p.slot < 0 && b) {
      p.slot = [...Array(HAIR_SLOTS).keys()].find(i => !this.pulls.some(other => other.slot === i)) ?? -1;
      if (p.slot >= 0) { b.draw.ensure(b.strands.worn); b.draw.put(p.slot, p.lock); }
    }
    return p.slot >= 0;
  }
  private letGo(p: Pull): void { p.held = false; p.spring.release(); }
  /** What to ask of the spring so that it stands at (x, y): its own easing toward the limit, the other way round. */
  private asked(x: number, y: number): [number, number] {
    const r = Math.min(.999 * REACH, Math.hypot(x, y));
    return r > 1e-6 ? [x, y].map(n => n / r * REACH * Math.atanh(r / REACH)) as [number, number] : [0, 0];
  }
  private readonly corner = new Vector3();
  /** The pressed place of her hair as her pose and the physics carry it now (world), without the pull. */
  private carried(p: Pull): Vector3 {
    const out = new Vector3(), { mesh, vertices, barycentric } = p.hit;
    vertices.forEach((i, k) => out.addScaledVector(mesh.getVertexPosition(i, this.corner), barycentric.getComponent(k)));
    return out.applyMatrix4(mesh.matrixWorld);
  }
  /** World units of a head's width, and what one of the spring's units is for this lock. */
  private get headWidth(): number { return this.corner.setFromMatrixColumn(this.world, 0).length(); }
  private unit(p: Pull): number { return this.headWidth * p.lock.limit / REACH; }
  /** Where the held place is drawn (CSS px), and how many px her head is wide there. */
  private place(p: Pull, v: HairView): { x: number; y: number; head: number } {
    const at = this.carried(p), k = this.unit(p), basis = v.camera.matrixWorld;
    const right = new Vector3().setFromMatrixColumn(basis, 0).normalize(), up = new Vector3().setFromMatrixColumn(basis, 1).normalize();
    at.addScaledVector(right, p.shown.x * k).addScaledVector(up, p.shown.y * k);
    const beside = at.clone().addScaledVector(right, this.headWidth).project(v.camera), now = at.project(v.camera);
    return { x: (now.x + 1) / 2 * v.width, y: (1 - now.y) / 2 * v.height, head: Math.abs(beside.x - now.x) / 2 * v.width };
  }
  /** Where the hand asks the held place to be, from where her pose carries it (the spring's units, across the view): at the depth of the hair it holds. She may breathe, turn or lean meanwhile, the lock stays with the hand. */
  private want(p: Pull, v: HairView): { x: number; y: number } {
    const at = this.carried(p), depth = at.clone().project(v.camera).z, basis = v.camera.matrixWorld, k = this.unit(p), axis = new Vector3();
    const to = new Vector3(p.x / v.width * 2 - 1, 1 - p.y / v.height * 2, depth).unproject(v.camera).sub(at);
    return { x: to.dot(axis.setFromMatrixColumn(basis, 0).normalize()) / k, y: to.dot(axis.setFromMatrixColumn(basis, 1).normalize()) / k };
  }
  /** After her pose and the physics of this frame, before it is drawn. */
  afterFrame(v: HairView, dt: number): void {
    const b = this.body;
    if (!b || !this.pulls.length) return;
    if (!this.pulls.every(p => drawn(p.hit.mesh))) { this.drop(); return; }
    b.frame.world(b.head, this.world);
    const basis = v.camera.matrixWorld, right = new Vector3().setFromMatrixColumn(basis, 0).normalize(), up = new Vector3().setFromMatrixColumn(basis, 1).normalize();
    for (const move of this.moves) move.set(0, 0, 0);
    this.over.set(0, 0);
    const parallel = !!(v.camera as OrthographicCamera).isOrthographicCamera, e = basis.elements, from = parallel ? 8 : 12;
    this.eye.set(e[from], e[from + 1], e[from + 2], parallel ? 0 : 1);
    for (const p of [...this.pulls]) {
      const k = this.unit(p);
      if (p.held && (!b.enabled() || this.carried(p).distanceTo(p.from) > SLIPS * this.headWidth)) this.letGo(p);
      if (!this.seat(p)) { if (!p.held) this.pulls.splice(this.pulls.indexOf(p), 1); continue; }
      if (p.held) {
        const want = this.want(p, v);
        if (!Number.isFinite(want.x + want.y)) { this.drop(); return; }
        p.spring.hold(want.x - p.lag.x, want.y - p.lag.y);
      }
      const now = p.spring.step(dt);
      p.shown = now;
      if (!now.active) { this.pulls.splice(this.pulls.indexOf(p), 1); b.draw.put(p.slot, null); continue; }
      this.moves[p.slot * 2].addScaledVector(right, now.x * k).addScaledVector(up, now.y * k);
      this.moves[p.slot * 2 + 1].addScaledVector(right, now.tipX * k).addScaledVector(up, now.tipY * k);
      this.over.setComponent(p.slot, COMES * Math.max(Math.hypot(now.x, now.y), Math.hypot(now.tipX, now.tipY)) * k);
    }
    if (this.pulls.length) b.draw.draw({ moves: this.moves, over: this.over, eye: this.eye, head: this.ball.copy(this.world).scale(b.frame.half) }); else b.draw.rest();
  }
  /** The hand is off her hair (another character, the switch, a lost press): the lock swings back by itself. */
  cancel(): void { for (const p of this.pulls) if (p.held) this.letGo(p); }
  /** Not on screen any more: nothing held, nothing pulled, at once. */
  drop(): void { this.pulls = []; this.body?.draw.rest(); }
  /** The model goes. */
  clear(): void { this.drop(); this.body?.draw.dispose(); this.body = null; this.meshes = []; }
  get active(): boolean { return this.pulls.length > 0; }
  /** Meshes of her hair the draw stage would move without being told how (hair-pull-shader.ts `unshared`): tests. */
  get unshared(): readonly Mesh[] { return this.body?.draw.unshared ?? []; }
  /** How far a drawn vertex of her hair is from where it would be (world): measurements and tests. */
  shift(mesh: Mesh, vertex: number): Vector3 { return this.body?.draw.shift(mesh, vertex) ?? new Vector3(); }
}
