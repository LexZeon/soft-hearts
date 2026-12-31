/**
 * What she carries on her back when she goes to bed (I-308 sample, round 9): an arm on a pack, a pole, a pair of wings, a tail that stands. None of it
 * is part of a way to lie, so it went on standing out of her back as it is modelled: straight up beside her desk, and through the picture as she lay.
 *
 * Any body: a chain of bones of its own on her trunk that reaches well out past all of her is a thing she carries, whatever it is called. As she goes
 * down it sinks back from her, link by link, its far end last; lying it lies on the floor behind her, bent round, and it comes up again as she does.
 * Worked out from how her trunk is this frame and how far down she is (no clock), so it goes both ways and nothing snaps. What swings by itself (a
 * spring, a body of the physics, a string the guessed springs carry) is left to that.
 */
import { Matrix4, Quaternion, Vector3, type Bone } from 'three';
import { softModelOf } from './deform/models';
import { hangsItself } from './mmd-spring';
import type { SleepRig, SleepSlot } from './sleep-postures';

export const CARRIED = Object.freeze({
  /** A thing she carries: this long at least, and its end this far out past her (of her height). */
  long: 0.2, out: 0.1,
  /** Shorter links (a finger, a hinge) go with the one before. */
  link: 0.02,
  /** Half as thick as this it lies on the floor. */
  thick: 0.03,
  /** From a little way down to where she lies on her elbow (the sleep body's progress). */
  from: 0.2, to: 1.6,
  /** One that was not in its rest pose (an animation holds it another way) goes over from there in this much of her way. */
  over: 0.4,
  /** On the floor behind her: from this far round toward her head (deg, 0: straight away from her) at its root to this at its end. */
  round: [48, -62] as const });

interface Link { bone: Bone; /** The one before it in the chain (-1: it sits on her). */ before: number; /** At rest, in her model's space. */ at: Vector3; turn: Quaternion; parentTurn: Quaternion; dir: Vector3; length: number; /** Where its middle is along the whole of it, 0..1. */ along: number; back: Quaternion }
export interface Carried { readonly trunk: number; readonly links: readonly Link[] }

const TRUNK: readonly SleepSlot[] = ['center', 'lowerBody', 'upperBody', 'upperBody2'], LIMBS: readonly SleepSlot[] = ['neck', 'head', 'shoulderLeft', 'shoulderRight', 'armLeft', 'armRight', 'legLeft', 'legRight'];
interface Node { bone: Bone; at: Vector3; turn: Quaternion; parent: number }
const BACK = new Vector3(0, 0, -1), UP = new Vector3(0, 1, 0);

/** Her own bones at rest, in the space her rig is measured in: an MMD model's are the rig's; a VRM is drawn by the model under the standard skeleton. */
function bonesOf(rig: SleepRig): { nodes: Node[]; slot: (name: SleepSlot) => Bone | undefined; swings: Set<Bone> } | null {
  const model = softModelOf(rig.mesh);
  if (!model) {
    const swings = new Set<Bone>(((rig.mesh.geometry?.userData?.MMD?.rigidBodies ?? []) as { boneIndex: number; type: number }[]).filter(b => b.type > 0).flatMap(b => rig.bones[b.boneIndex]?.bone ?? []));
    return { nodes: rig.bones.map(b => ({ bone: b.bone, at: b.rest, turn: new Quaternion(), parent: b.parent })), slot: name => rig.bones[rig.slot[name]]?.bone, swings };
  }
  const rest = new Map<Bone, Matrix4>(); model.object.updateMatrix();
  for (const mesh of model.meshes) mesh.skeleton?.bones.forEach((bone, i) => { if (!rest.has(bone)) rest.set(bone, mesh.skeleton.boneInverses[i].clone().invert().premultiply(model.object.matrix)); });
  const list = [...rest.keys()], index = new Map(list.map((b, i) => [b, i]));
  const nodes = list.map(bone => { const at = new Vector3(), turn = new Quaternion(), size = new Vector3(); rest.get(bone)!.decompose(at, turn, size); let up = bone.parent; while (up && !index.has(up as Bone) && up !== model.object) up = up.parent; return { bone, at, turn, parent: up ? index.get(up as Bone) ?? -1 : -1 }; });
  const slot = (name: SleepSlot) => model.bone(name) ?? undefined, head = slot('head'), own = head && nodes[index.get(head) ?? -1];
  if (!own || rig.slot.head < 0 || own.at.distanceTo(rig.bones[rig.slot.head].rest) > rig.height * 0.05) return null; // not measured the same way: leave it be
  const physics = model.physics as { chains?: readonly { joints: readonly { bone: Bone }[] }[] } | null | undefined;
  return { nodes, slot, swings: new Set(physics?.chains?.flatMap(c => c.joints.map(j => j.bone)) ?? []) };
}

/** What she carries, once a body; empty for most. */
export function carriedOf(rig: SleepRig): Carried[] {
  const own = bonesOf(rig); if (!own) return [];
  const { nodes, slot, swings } = own, h = rig.height, at = new Map(nodes.map((n, i) => [n.bone, i]));
  const standard = new Map<number, SleepSlot>(); for (const name of [...TRUNK, ...LIMBS]) { const b = slot(name), i = b ? at.get(b) : undefined; if (i !== undefined) standard.set(i, name); }
  const children = nodes.map(() => [] as number[]); nodes.forEach((n, i) => { if (n.parent >= 0) children[n.parent].push(i); });
  const leads = nodes.map(() => false); for (const name of LIMBS) { let i = at.get(slot(name)!) ?? -1; for (let n = 0; i >= 0 && n < 200; i = nodes[i].parent, n++) leads[i] = true; } // her own trunk and what her limbs hang from
  const outside = (p: Vector3) => { let least = Infinity; for (const { a, b, r } of rig.capsules.map(c => ({ a: c.a, b: c.b, r: c.radius }))) { const ab = b.clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq()))); least = Math.min(least, p.distanceTo(ab.multiplyScalar(t).add(a)) - r); } return least; };
  const out: Carried[] = [];
  nodes.forEach((n, first) => {
    if (leads[first] || standard.has(first) || n.parent < 0 || !leads[n.parent]) return;
    let on = n.parent; for (let k = 0; on >= 0 && k < 64 && !standard.has(on); k++) on = nodes[on].parent;
    const name = on >= 0 ? standard.get(on)! : null; if (!name || !TRUNK.includes(name) || rig.slot[name] < 0) return;
    // The longest way out from there.
    const far = (i: number, seen: number): { length: number; path: number[] } => { let best = { length: 0, path: [i] }; if (seen < 40) for (const c of children[i]) { const f = far(c, seen + 1), length = f.length + nodes[c].at.distanceTo(nodes[i].at); if (length > best.length) best = { length, path: [i, ...f.path] }; } return best; };
    const { length, path } = far(first, 0); if (length < h * CARRIED.long || path.some(i => swings.has(nodes[i].bone)) || outside(nodes[path.at(-1)!].at) < h * CARRIED.out) return;
    const links: Link[] = []; let gone = 0;
    path.forEach((i, k) => {
      const next = path[k + 1], l = next === undefined ? 0 : nodes[next].at.distanceTo(nodes[i].at), dir = l > 1e-9 ? nodes[next].at.clone().sub(nodes[i].at).divideScalar(l) : UP.clone();
      links.push({ bone: nodes[i].bone, before: k - 1, at: nodes[i].at.clone(), turn: nodes[i].turn.clone(), parentTurn: nodes[nodes[i].parent].turn.clone(), dir, length: l, along: (gone + l / 2) / length, back: new Quaternion().setFromUnitVectors(dir, BACK) }); gone += l;
    });
    out.push({ trunk: rig.slot[name], links });
  });
  return out;
}

const ease = (u: number) => { const t = Math.min(1, Math.max(0, u)); return t * t * t * (t * (6 * t - 15) + 10); };
/** `progress`: how far down she is (0 standing, 1 kneeling, 2 lying or at the desk); `you`: where you look from (world). `remember` hears each bone first. */
export function layCarried(rig: SleepRig, carried: readonly Carried[], progress: number, you: Vector3, remember: (bone: Bone) => void): void {
  if (!(progress > CARRIED.from) || !carried.length) return;
  rig.mesh.updateWorldMatrix(true, false); const size = rig.mesh.getWorldScale(new Vector3()).x, thick = rig.height * CARRIED.thick * size, floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y + thick;
  const springs = hangsItself(rig.mesh), posed = 1 - ease((progress - CARRIED.from) / CARRIED.over), stood = new Quaternion(), own = new Quaternion();
  for (const { trunk, links } of carried) {
    if (links.some(link => springs.has(link.bone))) continue;
    const on = rig.bones[trunk], neck = rig.slot.neck >= 0 ? rig.slot.neck : rig.slot.head; on.bone.updateWorldMatrix(true, false); rig.bones[neck].bone.updateWorldMatrix(true, false);
    const q = on.bone.getWorldQuaternion(new Quaternion()), undo = q.clone().invert(), base = on.bone.getWorldPosition(new Vector3());
    // Behind her, and away from you; up her own length, as far as she lies.
    const along = rig.bones[neck].bone.getWorldPosition(new Vector3()).sub(base), lies = along.length() > 1e-6 ? Math.hypot(along.x, along.z) / along.length() : 0; along.setY(0).normalize().multiplyScalar(ease((lies - 0.6) / 0.35));
    const back = BACK.clone().applyQuaternion(q).setY(0), away = base.clone().sub(you).setY(0).normalize(), out = back.clone().addScaledVector(away, 1.05 - Math.min(1, back.length())).normalize();
    const turns: Quaternion[] = [], root = on.bone.localToWorld(links[0].at.clone().sub(on.rest)), tail = new Vector3(), want = new Vector3(), way = new Vector3();
    links.forEach((link, i) => {
      // Its far end comes after.
      const span = CARRIED.to - CARRIED.from, share = ease((progress - CARRIED.from - span * 0.25 * link.along) / (span * 0.75));
      let turn: Quaternion;
      if (link.length < rig.height * CARRIED.link && i > 0) turn = turns[i - 1].clone();
      else {
        const a = (CARRIED.round[0] + (CARRIED.round[1] - CARRIED.round[0]) * link.along) * Math.PI / 180, l = Math.max(1e-6, link.length * size), drop = Math.min(0.96, Math.max(-0.96, (root.y - floor) / l));
        want.copy(out).multiplyScalar(Math.cos(a)).addScaledVector(along, Math.sin(a)); if (want.lengthSq() < 1e-6) want.copy(out); want.normalize().multiplyScalar(Math.sqrt(1 - drop * drop)).setY(-drop);
        // From the way it stands, back over behind her, to there: never through her.
        const rest = way.copy(link.dir).applyQuaternion(q), k = 1 - share; tail.copy(rest).multiplyScalar(k * k).addScaledVector(out, 2.2 * k * share).addScaledVector(want, share * share).normalize();
        const low = (floor - root.y) / l; if (tail.y < low && share > 0) { const y = tail.y + (Math.min(0.99, low) - tail.y) * Math.min(1, share * 4), flat = Math.hypot(tail.x, tail.z) || 1, s = Math.sqrt(Math.max(0, 1 - y * y)) / flat; tail.set(tail.x * s, y, tail.z * s); }
        const local = tail.applyQuaternion(undo), first = new Quaternion().slerp(link.back, share);
        turn = new Quaternion().setFromUnitVectors(link.dir.clone().applyQuaternion(first), local).multiply(first);
      }
      turns.push(turn); root.addScaledVector(link.dir.clone().applyQuaternion(turn).applyQuaternion(q), link.length * size);
      remember(link.bone); stood.copy(link.bone.quaternion);
      const parent = (link.before >= 0 ? turns[link.before].clone() : new Quaternion()).multiply(link.parentTurn);
      link.bone.quaternion.copy(parent.invert().multiply(turn.clone().multiply(link.turn))).normalize();
      if (posed > 0 && stood.angleTo(own.copy(link.parentTurn).invert().multiply(link.turn)) > 1e-3) link.bone.quaternion.slerp(stood, posed);
    });
  }
}
