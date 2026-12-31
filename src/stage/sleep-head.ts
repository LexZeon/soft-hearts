/**
 * How big her head really is, for the desk she sleeps at (docs/claude/2026-12-28-sleepy-way-round13.md). Her head capsule is guessed from her joints
 * on many models and says nothing of a doll's head, a third as wide as she is tall: the desk went through her face, one eye over it and one under.
 * Read from what her head bone carries (her face, her skull, the hair that sits on it), whatever the model: the outermost of it each way.
 */
import { Quaternion, Vector3, type Bone } from 'three';
import { softModelOf } from './deform/models';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import { drawnToRig } from './sleep-cloth';
import type { SleepRig } from './sleep-rig';

/** The ways looked at: one within a few degrees of any "down". */
const WAYS: readonly Vector3[] = Array.from({ length: 240 }, (_, i) => { const y = 1 - (2 * i + 1) / 240, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)); return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r); });
const measured = new WeakMap<object, readonly Vector3[] | null>();

/** What stands out farthest each way of all her head carries, where it is at rest in her rig (null: it cannot be told; her capsule alone, as before). Read once per model. */
export function skullOf(rig: SleepRig): readonly Vector3[] | null {
  let out = rig.skull ?? measured.get(rig.mesh);
  if (out === undefined) { try { out = measure(rig); } catch { out = null; } measured.set(rig.mesh, out); }
  return out;
}
function measure(rig: SleepRig): readonly Vector3[] | null {
  const loaded = softModelOf(rig.mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(rig.mesh), head = source.bone('head'), place = drawnToRig(rig, source); if (head < 0 || !place) return null;
  const joint = rig.bones[rig.slot.head].rest, best = WAYS.map(() => -Infinity), out: (Vector3 | undefined)[] = WAYS.map(() => undefined), p = new Vector3(); let least = -Infinity;
  for (const mesh of source.meshes) for (let v = 0; v * 3 < mesh.rest.length; v++) {
    let hers = 0; for (let k = 0; k < 4; k++) if (mesh.bone[v * 4 + k] === head) hers += mesh.weight[v * 4 + k]; if (hers < 0.5) continue;
    place(p.set(mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2])).sub(joint); if (p.length() <= least) continue; // inside what every way has already
    let moved = false; WAYS.forEach((way, i) => { const far = p.dot(way); if (far > best[i]) { best[i] = far; out[i] = p.clone().add(joint); moved = true; } }); if (moved) least = Math.min(...best);
  }
  return out[0] ? [...new Set(out as Vector3[])] : null;
}

const q = new Vector3();
/** Her head's lowest point with its joint at `at`, turned by `turn` (Infinity: it cannot be told). */
export function skullLow(rig: SleepRig, at: Vector3, turn: Quaternion): number {
  const joint = rig.bones[rig.slot.head].rest; let low = Infinity;
  for (const p of skullOf(rig) ?? []) low = Math.min(low, q.copy(p).sub(joint).applyQuaternion(turn).y + at.y);
  return low;
}

/** From this low over the desk (share of her height) her back takes her head up, softly; at most so far (rad). */
const CLEAR = { from: 0.008, most: 0.4 } as const, UP = new Vector3(0, 1, 0);
/** On her way onto the desk and up from it a big head comes lower than where it will lie, and as she breathes: her trunk stays back by as much, so that all of it is over the desk's `top` (the figure's own space). A head of the usual size is never that near: nothing is written. */
export function headOverDesk(rig: SleepRig, top: number, share: number, touch: (index: number, bone: Bone) => void): void {
  const { head, upperBody } = rig.slot; if (!(share > 1e-4) || head < 0 || upperBody < 0) return;
  rig.mesh.updateMatrixWorld(true); const turned = rig.mesh.getWorldQuaternion(new Quaternion()), at = (i: number) => rig.mesh.worldToLocal(rig.bones[i].bone.getWorldPosition(new Vector3())), H = at(head), from = CLEAR.from * rig.height;
  const deep = top - skullLow(rig, H, rig.bones[head].bone.getWorldQuaternion(new Quaternion()).premultiply(turned.clone().invert())), by = deep <= -from ? 0 : deep < from ? (deep + from) ** 2 / (4 * from) : deep; if (!(by > 0)) return;
  const ahead = H.sub(at(upperBody)).setY(0), long = ahead.length(); if (!(long > 1e-6)) return;
  const bone = rig.bones[upperBody].bone, parent = bone.parent!.getWorldQuaternion(new Quaternion()), back = new Quaternion().setFromAxisAngle(ahead.cross(UP).normalize().applyQuaternion(turned), Math.min(CLEAR.most, by / Math.max(long, rig.height * 0.1)) * share);
  touch(upperBody, bone); bone.quaternion.premultiply(parent.clone().invert().multiply(back).multiply(parent)); bone.updateWorldMatrix(false, true);
}
