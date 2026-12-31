/**
 * Early feature music-body (docs/claude/2026-12-23-music-body.md): what src/stage/music-body/ says she does in a song, laid on her. Her body
 * goes on her bones at the mixer level (window-music.ts write: her breath, her look, her feet's IK ride on it; the knees bend by the IK), her
 * face and her look onto the face's goals like the hurt look's (the figure's springs carry them), the beat onto the soft layer's box.
 * Both windows use this. A model without a bone or a face shape goes without that part.
 */
import { Euler, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import type { MorphSlot } from '../../../shared/actions';
import type { MusicFace } from '../../stage';
import { figureBone } from '../model/figure-bones';
import type { UnderPort } from './window-under-layer';
import type { WindowFaceFrame } from './window-face';
import type { WindowFaceRig } from './window-face-rig';

export interface MusicBodyBones { center: Bone | null; chest: Bone | null; head: Bone | null; height: number; shoulders?: Record<'left' | 'right' | 'leftArm' | 'rightArm', Bone | null> }
type Move = Readonly<Record<'side' | 'drop' | 'hipRoll' | 'chestPitch' | 'chestYaw' | 'chestRoll' | 'headPitch' | 'headYaw' | 'headRoll' | 'shoulderLeft' | 'shoulderRight', number>>;

// ui-zh-ok: MMD bone names inside the model file, not interface text
export const musicShoulders = (mesh: Pick<SkinnedMesh, 'skeleton'>): MusicBodyBones['shoulders'] => ({ left: figureBone(mesh, ['左肩', 'LeftShoulder']), right: figureBone(mesh, ['右肩', 'RightShoulder']),
  leftArm: figureBone(mesh, ['左腕', 'LeftArm']), rightArm: figureBone(mesh, ['右腕', 'RightArm']) }); // ui-zh-ok: bone names inside model files

const turn = new Quaternion(), back = new Quaternion(), euler = new Euler(), Z = new Vector3(0, 0, 1);
/** A shrug: the shoulder goes up and the upper arm turns back by as much, so the arm hangs as it did and her folded hands stay together. */
function shrug(port: UnderPort, shoulder: Bone | null, arm: Bone | null, angle: number): void {
  if (!shoulder || !angle) return;
  port.rotate(shoulder, 0, 0, angle);
  if (!arm) return;
  back.copy(arm.quaternion).invert().multiply(turn.setFromAxisAngle(Z, -angle)).multiply(arm.quaternion); // what the arm turns in its own frame
  euler.setFromQuaternion(back, 'YXZ'); port.rotate(arm, euler.x, euler.y, euler.z);
}

export function writeMusicBody(port: UnderPort, bones: MusicBodyBones, m: Move, bow: number): void {
  const { center, chest, head, shoulders, height } = bones;
  if (center) { port.move(center, height * m.side, height * m.drop, 0); port.rotate(center, 0, 0, m.hipRoll); }
  if (chest) port.rotate(chest, m.chestPitch, m.chestYaw, m.chestRoll + (center ? 0 : m.hipRoll));
  if (head) port.rotate(head, m.headPitch + bow, m.headYaw, m.headRoll);
  if (shoulders) { shrug(port, shoulders.left, shoulders.leftArm, m.shoulderLeft); shrug(port, shoulders.right, shoulders.rightArm, -m.shoulderRight); }
}

/** Her face with the song on it; the frame itself when there is none. A stronger face of her own (a laugh, a beat of her reply) stays. */
export function withMusicFace(frame: WindowFaceFrame, face: Readonly<MusicFace> | null | undefined, rig: Pick<WindowFaceRig, 'slots' | 'scales'> | null): WindowFaceFrame {
  if (!face) return frame;
  const expr = { ...frame.expr }, up = (slot: MorphSlot, value: number) => {
    const index = rig?.slots[slot];
    if (value > 0 && index !== undefined && index >= 0) expr[slot] = Math.min(1, Math.max(expr[slot] ?? 0, value * (rig!.scales.get(index) ?? 1)));
  };
  up('smileEyes', face.smileEyes); up('mouthSmile', face.smile); up('browUp', face.brow); up('surprise', face.wide);
  // Her look: at you (straight out of the window) in a full stretch, aside and down in a quiet one; the cursor keeps the rest.
  const you = Math.min(1, Math.max(0, face.atYou)), down = Math.min(1, Math.max(0, face.down)) * (1 - you), left = (1 - you) * (1 - down), g = frame.gaze;
  return { ...frame, expr, softLids: Math.max(frame.softLids, face.lids),
    gaze: { ...g, pull: g.pull * left, x: g.x * left + 0.3 * face.aside * down, y: g.y * left - 0.55 * down },
    ...(frame.softFace && face.pulse ? { softFace: { ...frame.softFace, beat: Math.min(1, Math.max(-1, face.pulse)) } } : {}) };
}
