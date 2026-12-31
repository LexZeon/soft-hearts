// I-318 (docs/claude/2026-12-29-springs-for-mmd.md): the same body doing the same things three ways, on her real frame loop (UnboundFigure): as an
// MMD model with no physics stands today ('stiff'), with the guessed springs ('spring'), and with the file's own rigid bodies ('own'). Run by the
// numbers (./numbers.ts, node) and the films (./film.ts, a headless page). No app, no profile. The rigid bodies are taken out in memory only.
import { Quaternion, Vector3, type AnimationClip, type Bone, type SkinnedMesh } from 'three';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { LocalModelPhysics } from '../../../src/stage/model-physics';
import type { AmmoModule } from '../../../src/stage/ammo-runtime';
import { MmdSprings } from '../../../src/stage/mmd-spring/mmd-springs';
import { slotBones } from '../../../src/stage/part-picks';
import { UnboundFigure } from '../../../src/unbound/figure';

export type Way = 'stiff' | 'spring' | 'own';
export type SceneName = 'turn' | 'nod' | 'walk' | 'sit' | 'drag' | 'jump' | 'stand';
export const SCENES: Readonly<Record<SceneName, { seconds: number; says: string }>> = { turn: { seconds: 5, says: '站着转头' }, nod: { seconds: 5, says: '低头再抬起' }, walk: { seconds: 7, says: '走几步停下' }, sit: { seconds: 6, says: '坐下再站起来' }, drag: { seconds: 5, says: '被拖着走' }, jump: { seconds: 3, says: '一下换到别处' }, stand: { seconds: 4, says: '站着' } };
export const SETTINGS = normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, chest: { enabled: false, strength: 1 }, quality: 'standard' });
const AXIS_X = new Vector3(1, 0, 0), AXIS_Y = new Vector3(0, 1, 0);
const ease = (t: number, from: number, over: number) => { const u = Math.min(1, Math.max(0, (t - from) / over)); return u * u * u * (u * (6 * u - 15) + 10); };

/** The physics fields of a file, taken out (kept, to put back). */
export function takePhysicsOut(mesh: SkinnedMesh): void { const mmd = mesh.geometry.userData.MMD as { rigidBodies: unknown[]; constraints: unknown[] }; mmd.rigidBodies = []; mmd.constraints = []; }

export function actor(mesh: SkinnedMesh, way: Way, clip: AnimationClip | null, ammo: AmmoModule | null) {
  if (way !== 'own') takePhysicsOut(mesh);
  const slots = slotBones(mesh.skeleton.bones), figure = new UnboundFigure(mesh, { xM: 0, depthM: 0 });
  if (clip) figure.setClips({ pose: clip, gesture: null, expression: null }, false);
  figure.setBreath(0.5);
  const springs = way === 'spring' ? MmdSprings.of(mesh) : null;
  springs?.configure(SETTINGS);
  if (springs) figure.attachPhysics(springs as never);
  else if (way === 'own' && ammo) figure.attachPhysics(new LocalModelPhysics(mesh, ammo, SETTINGS));
  const legAt = slots.get('legLeft'), kneeAt = slots.get('kneeLeft'), thigh = legAt && kneeAt ? kneeAt.getWorldPosition(new Vector3()).distanceTo(legAt.getWorldPosition(new Vector3())) : 5;
  let t = 0, scene: SceneName = 'stand';
  const q = new Quaternion(), wide = (bone: Bone | undefined, axis: Vector3, angle: number, remember: (bone: Bone) => void) => { if (!bone || !angle) return; remember(bone); bone.quaternion.premultiply(q.setFromAxisAngle(axis, angle)); };
  figure.setOverlay(remember => {
    if (scene === 'turn') { const a = 0.9 * (ease(t, 0.6, 0.45) - 2 * ease(t, 1.6, 0.6) + ease(t, 2.8, 0.45)); wide(slots.get('head'), AXIS_Y, a * 0.65, remember); wide(slots.get('neck'), AXIS_Y, a * 0.35, remember); }
    if (scene === 'nod') { const a = 0.75 * (ease(t, 0.6, 0.6) - ease(t, 2.6, 0.5)); wide(slots.get('head'), AXIS_X, a * 0.6, remember); wide(slots.get('neck'), AXIS_X, a * 0.4, remember); }
    if (scene === 'sit') {
      const down = ease(t, 0.6, 1) - ease(t, 3.8, 1), at = slots.get('center');
      for (const leg of ['legLeft', 'legRight'] as const) wide(slots.get(leg), AXIS_X, -1.45 * down, remember);
      for (const knee of ['kneeLeft', 'kneeRight'] as const) wide(slots.get(knee), AXIS_X, 1.45 * down, remember);
      if (at) { remember(at); at.position.y -= thigh * (1 - Math.cos(1.45 * down)); at.position.z -= thigh * Math.sin(1.45 * down); }
    }
    if (scene === 'drag') { const at = slots.get('center'), x = 6 * (ease(t, 0.6, 0.35) - ease(t, 2.6, 0.35)); if (at) { remember(at); at.position.x += x; } wide(slots.get('upperBody'), new Vector3(0, 0, 1), 0.1 * (ease(t, 0.55, 0.2) - ease(t, 0.8, 0.4) - ease(t, 2.55, 0.2) + ease(t, 2.8, 0.4)), remember); }
    if (scene === 'jump' && t >= 1) { const at = slots.get('center'); if (at) { remember(at); at.position.x += 20; } }
  });
  return { mesh, figure, springs, slots, thigh,
    begin(next: SceneName) { scene = next; t = 0; },
    step(dt: number) { t += dt; if (scene === 'walk') figure.followTo(t > 0.6 ? { x: 1.2, z: 0 } : { x: 0, z: 0 }); figure.frame(dt); mesh.updateMatrixWorld(true); },
    get t() { return t; } };
}
export type Actor = ReturnType<typeof actor>;
