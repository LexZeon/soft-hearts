/**
 * How far her hips may go to either side and she still stands (I-312, 2026-12-27: a look put her hips 39 mm further out over a stance that had them at her
 * ankle already; both legs slanted, her head went the other way, and everybody who saw it saw her fall). Two things hold them, as they hold a person:
 *  - the leg that takes her weight stays near upright, her hips over that foot and never past it;
 *  - her upper body's weight (head, chest, hips) stays between her two feet, a share of their width in from either: as her chest goes one way, her hips go the other.
 * Measured on her as last drawn, so whatever moves her (her stance, the idle's sway, a foot that stands elsewhere, the model's own build) is in it. Any
 * model; one whose legs nobody solves has no room at all: her feet would go with her hips.
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MMD_UNIT_M } from '../../../shared/unbound/world';
import { figureBone } from '../model/figure-bones';

/** Her hips' whole shift (all layers' together, m, + = her left) may be from `low` to `high`. */
export interface HipRoom { low: number; high: number }
export const LEG_ROOM = Object.freeze({
  // 用户可能怎么说：她吃醋时像要倒
  // 怎么调：lean 是承重那条腿（胯到脚踝）最多离竖直几度（人站直时本来就有两三度），gown 是长外套、长裙底下的那个数（腿看不见，衣服斜了就像一块板子）；inside 是上身的重心离脚踝至少多远（两脚距离的几成）
  lean: 3, gown: 1.2, inside: 0.2,
  /** Where a person's upper body weighs (head; chest with the arms; hips and belly: Dempster's segments; her legs stand under her and are left out). */
  weighs: { head: 0.12, chest: 0.52, hips: 0.36 },
  /** It is held back softly over about this (m). */
  soft: 0.004,
});

type Stand = Record<'hipL' | 'hipR' | 'ankleL' | 'ankleR' | 'chest' | 'head', Bone>;
const known = new WeakMap<SkinnedMesh, Stand | null>();
function standOf(mesh: SkinnedMesh): Stand | null {
  let stand = known.get(mesh);
  if (stand === undefined) {
    const at = (...names: string[]) => figureBone(mesh, names) as Bone | null;
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    const found = { hipL: at('左足'), hipR: at('右足'), ankleL: at('左足首'), ankleR: at('右足首'), chest: at('上半身2') ?? at('上半身') ?? at('首'), head: at('頭') ?? at('首') }; // ui-zh-ok: MMD bone names inside the model file, not interface text
    stand = Object.values(found).every(Boolean) ? found as Stand : null; known.set(mesh, stand);
  }
  return stand;
}
const across = new Vector3(), up = new Vector3(0, 1, 0), v = new Vector3(), q = new Quaternion();
/** `shift`: the sideways offset the layers gave her hips on that frame (m; figure.sense.offsets.lateral). null: no legs to read, or nobody holds her feet (`planted` false). */
export function hipRoom(mesh: SkinnedMesh, shift: number, planted = true, gown = 0): HipRoom | null {
  const s = planted ? standOf(mesh) : null; if (!s || !Number.isFinite(shift)) return null;
  across.set(1, 0, 0).applyQuaternion(mesh.getWorldQuaternion(q));
  const at = (bone: Bone) => { bone.getWorldPosition(v); return { x: v.dot(across), y: v.dot(up) }; };
  const hipL = at(s.hipL), hipR = at(s.hipR), ankleL = at(s.ankleL), ankleR = at(s.ankleR), K = LEG_ROOM, lean = Math.tan((K.lean + (K.gown - K.lean) * Math.min(1, Math.max(0, gown))) * Math.PI / 180);
  const weight = K.weighs.head * at(s.head).x + K.weighs.chest * at(s.chest).x + K.weighs.hips * (hipL.x + hipR.x) / 2, edge = K.inside * Math.abs(ankleL.x - ankleR.x);
  let high = Math.min(ankleL.x + lean * Math.max(0, hipL.y - ankleL.y) - hipL.x, ankleL.x - edge - weight), low = Math.max(ankleR.x - lean * Math.max(0, hipR.y - ankleR.y) - hipR.x, ankleR.x + edge - weight);
  if (low > high) low = high = (low + high) / 2; // her feet nearly together: between the two
  return { low: low * MMD_UNIT_M + shift, high: high * MMD_UNIT_M + shift };
}
/** `asked` more to her side on top of `under` (what the other layers ask of her hips), as far as there is room; `share`: how much of this is on (0: nothing is held back). */
export function withinRoom(asked: number, under: number, room: HipRoom, share: number): number {
  const whole = under + asked, over = (x: number) => (x + Math.hypot(x, LEG_ROOM.soft)) / 2;
  return asked + (over(room.low - whole) - over(whole - room.high)) * Math.min(1, Math.max(0, share));
}
