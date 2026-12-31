/**
 * Her shoulders (docs/claude/2026-12-23-mood-show.md): up in shyness and a drawn breath, down and in when her heart is heavy. PoseTargets.shoulders
 * says how far (shares of her height); each shoulder bone turns by what that takes at its own length, and the arm that hangs from it is turned
 * back by the same, so the arm keeps its pose and only rides along: hands that are together stay together. Springs at her chest's pace.
 * A model whose shoulder bone is missing, or is no bone's length away from the arm, shows none of it.
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MOTION_GROUPS, Spring } from './dynamics';
import { figureBone } from './model/figure-bones';

/** The most a shoulder bone turns (rad): past that a shrug tears the cloth at her neck. */
const MOST = 0.42;
const Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
interface Side { shoulder: Bone; arm: Bone; out: 1 | -1; lengthShare: number }

export class Shoulders {
  private readonly up = new Spring({ ...MOTION_GROUPS.neck, eased: true }); private readonly forward = new Spring({ ...MOTION_GROUPS.neck, eased: true });
  private readonly sides: Side[] = [];
  private readonly w = new Quaternion(); private readonly t = new Quaternion(); private readonly p = new Quaternion(); private readonly r = new Quaternion();

  constructor(mesh: SkinnedMesh) {
    const at = (bone: Bone) => { const p = new Vector3(); for (let b: Bone | null = bone; b; b = (b.parent as Bone | null)?.isBone ? b.parent as Bone : null) p.applyQuaternion(b.quaternion).add(b.position); return p; };
    const head = figureBone(mesh, ['頭', 'Head', 'head']), tall = head ? Math.abs(at(head).y) * 1.14 : 0; // ui-zh-ok: MMD bone names inside the model file, not interface text
    for (const [side, latin] of [['左', 'left'], ['右', 'right']]) { // ui-zh-ok: MMD bone names inside the model file, not interface text
      const shoulder = figureBone(mesh, [`${side}肩`, `${latin}_shoulder`]), arm = figureBone(mesh, [`${side}腕`, `${latin}_arm`]); // ui-zh-ok: MMD bone names inside the model file, not interface text
      if (!shoulder || !arm || !(tall > 0)) continue;
      let under = false; for (let b = arm.parent; b; b = b.parent) if (b === shoulder) under = true;
      const reach = at(arm).sub(at(shoulder)), share = Math.hypot(reach.x, reach.y) / tall;
      if (under && share > 0.01) this.sides.push({ shoulder, arm, out: reach.x >= 0 ? 1 : -1, lengthShare: share });
    }
  }

  get idle(): boolean { return [this.up, this.forward].every(s => s.value === 0 && s.target === 0 && s.velocity.v === 0); }
  set(goal: { up: number; forward: number } | undefined): void {
    this.up.target = goal && Number.isFinite(goal.up) ? goal.up : 0; this.forward.target = goal && Number.isFinite(goal.forward) ? goal.forward : 0;
  }
  advance(h: number): void {
    for (const s of [this.up, this.forward]) { s.advance(h); if (s.target === 0 && !s.moving(1e-7)) s.reset(0); }
  }
  /** `rotate` post-multiplies (and remembers), as every residual; `parent`: a bone's parent's orientation in her frame, as posed now. */
  apply(rotate: (bone: Bone, rotation: Quaternion) => void, parent: (bone: Bone, out: Quaternion) => Quaternion): void {
    if (this.idle) return;
    for (const { shoulder, arm, out, lengthShare } of this.sides) {
      const turn = (value: number) => { const x = value / lengthShare; return MOST * Math.tanh(x / MOST); };
      // About her forward axis the outer end goes up; about her up axis it comes forward (her left one turns the other way round).
      this.w.setFromAxisAngle(Z, out * turn(this.up.value)).premultiply(this.t.setFromAxisAngle(Y, -out * turn(this.forward.value)));
      this.turn(shoulder, this.w, rotate, parent);
      this.turn(arm, this.w.invert(), rotate, parent);
    }
  }
  /** r = q⁻¹ · P⁻¹ · W · P · q: turned by W about her own axes (limb-residual.ts). */
  private turn(bone: Bone, w: Quaternion, rotate: (bone: Bone, rotation: Quaternion) => void, parent: (bone: Bone, out: Quaternion) => Quaternion): void {
    parent(bone, this.p);
    this.r.copy(bone.quaternion).invert().multiply(this.p.clone().invert()).multiply(w).multiply(this.p).multiply(bone.quaternion);
    rotate(bone, this.r.clone());
  }
}
