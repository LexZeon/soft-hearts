/**
 * I-313: while you are in danger her eyes are on you: where camera pose sensing (or, in full screen, the world camera) says you are goes over whatever
 * else her eyes had, the shy look aside included, by how much the worry has her (window-worried.ts `weight`, eased there). Pure.
 */
import type { WindowFaceFrame } from './window-face-types';
import type { Look } from '../her/out-gaze';

/** The small window: `aim` is scaled by her face's pull afterwards (window-life.ts), which her worry keeps low for the cursor alone; you get all of it. */
export function worriedAim(look: { aim: { x: number; y: number }; user: { x: number; y: number } } | null, pull: number, weight: number): { x: number; y: number } | null {
  if (!look || !(weight > 0) || !(pull > 0.05)) return look?.aim ?? null;
  const w = Math.min(1, weight), mix = (own: number, you: number) => own + (you / pull - own) * w;
  return { x: mix(look.aim.x, look.user.x), y: mix(look.aim.y, look.user.y) };
}
/** Full screen: her look is an angle from her head; what her worry adds (her eyes going over your face) stays on top. */
export function worriedLook(look: Look | null, toUser: Look | null, face: WindowFaceFrame['gaze'], weight: number): Look | null {
  if (!toUser || !(weight > 0) || !face.allowed) return look;
  const w = Math.min(1, weight), own = look ?? { yaw: 0, pitch: 0 }, mix = (a: number, b: number) => a + (b - a) * w;
  return { yaw: mix(own.yaw, toUser.yaw + face.eyeYaw), pitch: mix(own.pitch, toUser.pitch + face.eyePitch) };
}
