/**
 * 动作跳变记录, stage side (on her own model, which tests never use).
 * Each rendered frame it looks at two things and reports what it finds (the host writes it into the experience journal while the
 * user's "保留体验记录（只存本机）" switch is on; shared/memory/journal.ts `motion` holds the whitelist):
 *  - the display guard (pose-continuity.ts) caught a jump: which bone or morph, how big;
 *  - a physics-owned bone (hair, chest: after the guard, so it never sees them) turned unexpectedly far in one frame (its step
 *    departs from the previous step by at least PHYSICS_KICK_DEG): which bone, how many degrees.
 * Each with what she was doing then (closed names) and the frame interval. No chat, no model path. At most one line per bone and
 * kind every REPEAT_MS and BURST lines a minute, so a shaking bone cannot fill the journal. No allocation per frame when quiet.
 */
import { Quaternion, type Bone, type SkinnedMesh } from 'three';
import type { MotionActivity, MotionGlitchKind } from '../../shared/stage/journal-entries';
import type { PoseContinuityState } from '../senses';

export interface MotionGlitchReport {
  kind: MotionGlitchKind; part: 'bone' | 'morph' | 'geometry' | 'gpu'; name: string; size: number; activities: MotionActivity[]; fps: number | null; frameMs: number | null;
  /** 色块哨兵 (kind 'block'): the block went away after the re-send. */
  cleared?: boolean;
}
/** A visible snap of a physics bone: one frame's step departing this far (degrees) from the previous one. */
export const PHYSICS_KICK_DEG = 10;
export const MOTION_GLITCH_REPEAT_MS = 2_000;
export const MOTION_GLITCH_BURST = 30;
/** A frame interval this long (ms) is a stall, not a pace: the previous step says nothing about it. */
export const MOTION_GLITCH_STALL_MS = 250;
/** A frame this many times longer than the one before it is a stall too (relative: a 249 ms hitch after 16.7 ms frames is not a pace). */
export const MOTION_GLITCH_STALL_RATIO = 4;
const DEG = 180 / Math.PI;

/** The rotation `q` turned `k` times as far about the same axis (k = 2: twice the angle), into `out`. */
export function scaleRotation(q: Quaternion, k: number, out: Quaternion): Quaternion {
  const sign = q.w < 0 ? -1 : 1, w = Math.min(1, q.w * sign), half = Math.acos(w), s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-9) return out.set(0, 0, 0, 1);
  const f = Math.sin(half * k) / s * sign;
  return out.set(q.x * f, q.y * f, q.z * f, Math.cos(half * k));
}

export class MotionGlitchWatch {
  private jumps = -1;
  private resets = -1;
  private owner: SkinnedMesh | null = null;
  private bones: Bone[] = [];
  private previous: Quaternion[] = [];
  private step: Quaternion[] = [];
  private known: Uint8Array = new Uint8Array(0);
  private readonly last = new Map<string, number>();
  private window: number[] = [];
  private lastFrameMs = NaN;
  private readonly q = new Quaternion(); private readonly s = new Quaternion(); private readonly inv = new Quaternion();

  constructor(private readonly report: (glitch: MotionGlitchReport) => void, private readonly now: () => number = () => performance.now()) {}

  /** After the guard ran this frame: a new catch (its count went up within the same guard life) is one line. */
  guard(mesh: SkinnedMesh | null, state: PoseContinuityState | null, activities: () => MotionActivity[], fps: number | null, frameMs: number | null): void {
    if (!state) return;
    const fresh = state.resets !== this.resets || state.jumps < this.jumps;
    const caught = !fresh && state.jumps > this.jumps;
    this.jumps = state.jumps; this.resets = state.resets;
    if (!caught || !state.lastJump) return;
    const property = state.lastJump.property;
    const bone = /^\.bones\[(.+)\]\.(?:quaternion|position)$/u.exec(property);
    const morph = /^\.morphTargetInfluences\[(\d+)\]$/u.exec(property);
    let name: string | null = null, part: 'bone' | 'morph' = 'bone';
    if (bone) name = bone[1];
    else if (morph) {
      part = 'morph';
      const index = Number(morph[1]);
      name = Object.entries(mesh?.morphTargetDictionary ?? {}).find(([, value]) => value === index)?.[0] ?? `#${index}`;
    }
    if (name) this.emit({ kind: 'guard', part, name, size: state.lastJump.size, activities: activities(), fps, frameMs });
  }

  /** After local physics wrote its bones this frame (`bones`: the physics-owned output bones of the parts that are on). */
  physics(mesh: SkinnedMesh | null, bones: readonly number[] | null, activities: () => MotionActivity[], fps: number | null, frameMs: number | null): void {
    if (!mesh || !bones?.length) { this.owner = null; return; }
    if (mesh !== this.owner || bones.length !== this.bones.length) {
      this.owner = mesh; this.bones = bones.map(index => mesh.skeleton.bones[index]).filter(Boolean);
      this.previous = this.bones.map(() => new Quaternion()); this.step = this.bones.map(() => new Quaternion()); this.known = new Uint8Array(this.bones.length);
    }
    // P1 舞台少画 (stage-pace.ts): when the frame interval changes (a slower or faster pace), the same speed is a longer or shorter
    // step; the previous step is scaled to this frame's interval first, so a pace change is not a kick.
    // A stall (MOTION_GLITCH_STALL_MS or longer: the window hung, the GPU process restarted) has no velocity to carry on: the last
    // step scaled up to the stall's length predicted a 150° head turn on a pose that never moved (12-14 evening; Codex T-928).
    // After a stall the frame's own turn is the kick (a real snap stays visible), and the step history starts again.
    // A frame several times longer than the last one is a stall as well, even under MOTION_GLITCH_STALL_MS: scaling the previous step by
    // 15 turned an ordinary 1 degree step into a fake 14.9 degree kick on a still pose (c591 item 4). A pace change stays well inside the ratio.
    const ratio = Number.isFinite(frameMs) && Number.isFinite(this.lastFrameMs) && (frameMs as number) > 0 && this.lastFrameMs > 0 ? (frameMs as number) / this.lastFrameMs : 1;
    const stalled = Number.isFinite(frameMs) && ((frameMs as number) >= MOTION_GLITCH_STALL_MS || ratio >= MOTION_GLITCH_STALL_RATIO);
    this.lastFrameMs = Number.isFinite(frameMs) && (frameMs as number) > 0 ? frameMs as number : NaN;
    for (let i = 0; i < this.bones.length; i++) {
      const shown = this.bones[i].getWorldQuaternion(this.q);
      if (this.known[i] >= 1) {
        this.s.copy(shown).multiply(this.inv.copy(this.previous[i]).invert());
        if (stalled || this.known[i] >= 2) {
          const expected = stalled ? this.inv.identity() : Math.abs(ratio - 1) > 0.01 ? scaleRotation(this.step[i], ratio, this.inv) : this.step[i];
          const kick = this.s.angleTo(expected) * DEG;
          if (kick >= PHYSICS_KICK_DEG) this.emit({ kind: 'physics', part: 'bone', name: this.bones[i].name, size: kick, activities: activities(), fps, frameMs });
        }
        if (stalled) this.step[i].identity();
        else this.step[i].copy(this.s);
        this.known[i] = 2;
      } else this.known[i] = 1;
      this.previous[i].copy(shown);
    }
  }

  /** Physics restarted (hidden, a new model, physics off): the next frame has no history to compare with. */
  forgetPhysics(): void { this.known.fill(0); }

  private emit(glitch: MotionGlitchReport): void {
    const now = this.now(), key = `${glitch.kind}|${glitch.part}|${glitch.name}`;
    if (now - (this.last.get(key) ?? -Infinity) < MOTION_GLITCH_REPEAT_MS) return;
    this.window = this.window.filter(at => now - at < 60_000);
    if (this.window.length >= MOTION_GLITCH_BURST) return;
    this.last.set(key, now); this.window.push(now);
    if (this.last.size > 256) this.last.delete(this.last.keys().next().value!);
    try { this.report({ ...glitch, size: Math.round(glitch.size * 1000) / 1000 }); } catch { /* A report never breaks a frame. */ }
  }
}
