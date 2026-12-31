/**
 * The picked motions of a settings pass, read and measured for one body (split out of window-stage.ts applySettings, behaviour unchanged): the clips
 * (her default stand when no pose is picked, window-pose-layers.ts), whether the reviewed bundled stand is "a picked pose" for her own motions
 * (one rule with full-screen, ../rest-pose.ts), and what the picked motions hold of her face and body. The stage checks the result is still wanted
 * and then applies it.
 */
import type { Bone } from 'three';
import type { AppSettings } from '../../../shared/foundation/settings';
import type { VmdDataTransform } from '../../foundation/vmd';
import { isChatGestureTrack } from '../../stage';
import { loadClip } from '../figure';
import { isRestPose } from '../rest-pose';
import type { WindowStageHost } from './host-ports';
import type { WindowBody } from './window-body';
import { faceBlocks, motionBlocks } from './window-face-rig';
import { windowMotionClips } from './window-pose-layers';
import type { defaultPoseChecks } from './window-model';

export async function loadPickedMotions(settings: AppSettings, host: WindowStageHost, body: WindowBody, transform: VmdDataTransform | undefined,
  defaultPose: ReturnType<typeof defaultPoseChecks>, faceSlotA: number, head: Bone | null) {
  // No pose picked: her default stand, as in full-screen (docs/claude/2026-11-21-window-idle-pose.md).
  const { clips, legacy, rest, pose } = await windowMotionClips(settings, host, motionUrl => loadClip(motionUrl, body.figure.mesh, transform));
  const reviewedDefault = await isRestPose({ picked: rest ? null : pose?.url ?? null, injected: rest }, defaultPose);
  // A picked expression motion owns her face, a picked head motion her head: the mood's steps aside (the companion's rules).
  const face = faceBlocks(clips, legacy, body.figure.mesh, faceSlotA, head?.name ?? null);
  return { clips, legacy, face, blocks: motionBlocks(clips, reviewedDefault, face, isChatGestureTrack) };
}
