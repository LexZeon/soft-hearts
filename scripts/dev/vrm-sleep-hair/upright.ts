// What a VRM's hair does while she is up: standing, walking off and back, turning, sitting and nodding. The file's own springs may not move by one
// number then, whatever is done for the hair of a head that lies (docs/claude/2026-12-30-vrm-long-hair.md): run it on two versions and compare.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/vrm-sleep-hair/upright.ts <file.vrm | one> [more files]
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Bone } from 'three';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { asleepPage } from '../../../tests/helpers/unbound-asleep-page';

export interface Upright { /** Of every number of every string of hers in every frame. */ digest: string; /** A few of them, once a second: x, y, z, w of its last string's root, and so on. */ some: number[]; /** The furthest a string stood from its rest (deg): that it did swing. */ swung: number }

export async function uprightHair(file: string | Uint8Array, way: 'own' | 'off', fps = 30): Promise<Upright> {
  const page = await asleepPage(file === 'one' ? 'One' : typeof file === 'string' ? new Uint8Array(readFileSync(file)) : file, 'laptop', { depthM: 4.4, springs: normalizeModelPhysicsSettings({ hair: { enabled: way === 'own', strength: 0.65 }, chest: { enabled: false, strength: 1 }, quality: 'standard' }) });
  const body = page.standard!, joints = body.springs!.rig.chains.flatMap(chain => chain.joints), hash = createHash('sha256'), row = new Float64Array(joints.length * 4), some: number[] = [], picked = [Math.floor(joints.length / 3), joints.length >> 1, joints.length - 1]; let frames = 0, swung = 0;
  const read = () => { joints.forEach(({ bone, restLocal }, k) => { const q = bone.quaternion; row.set([q.x, q.y, q.z, q.w], k * 4); swung = Math.max(swung, q.angleTo(restLocal) * 180 / Math.PI); }); hash.update(row); if (++frames % fps === 0) for (const k of picked) some.push(...joints[k].bone.quaternion.toArray()); };
  const run = (seconds: number) => { for (let i = 0; i < seconds * fps; i++) { page.frame('awake', (i % 3 ? 0.99 : 1.02) / fps); read(); } };
  run(2); page.figure.followTo({ x: 1.2, z: -3.2 }); run(4); page.figure.faceToward({ x: -3, z: 0 }); run(2); page.figure.followTo({ x: -0.4, z: -4.4 }); run(4);
  // On a chair, by hand: down by half her thighs, her knees bent, bowing and shaking her head.
  const bone = (name: string) => body.mesh.skeleton.bones.find(b => b.name === name) as Bone, seat = bone('センター'), neck = bone('首'), spine = bone('上半身'), high = seat.position.y;
  for (let i = 0; i < 5 * fps; i++) { const t = i / fps, down = Math.min(1, t); seat.position.y = high - 4 * down; for (const side of ['左', '右']) { bone(`${side}足`).rotation.set(-1.4 * down, 0, 0); bone(`${side}ひざ`).rotation.set(1.4 * down, 0, 0); } spine.rotation.set(0.25 * Math.sin(t * 2) * down, 0, 0); neck.rotation.set(0.35 * Math.sin(t * 5), 0.4 * Math.sin(t * 7), 0); body.present(1 / fps); read(); }
  page.close(); return { digest: hash.digest('hex').slice(0, 16), some, swung };
}

if (process.argv[1]?.endsWith('upright.ts')) for (const file of process.argv.slice(2)) for (const way of ['own', 'off'] as const) for (const fps of [30, 60]) { const { digest, swung } = await uprightHair(file, way, fps); console.log(file.replace(/^.*[\\/]|\.vrm$/g, ''), way, fps, digest, `swung ${swung.toFixed(1)}`); }
