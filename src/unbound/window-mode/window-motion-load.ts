/**
 * How her motions' files are read (moved out of window-motions.ts, which keeps re-exporting `loadLibraryClip`): a library VMD as a clip for a
 * mesh the stage's way (keyframe interpolation, the retarget), and a VMD's morph keys alone (a face shape: no clip is built).
 */
import type { AnimationClip, SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { withKeyframeInterpolation } from '../../stage';
import { createVmdParser, type VmdDataTransform } from '../../foundation/vmd';
import { mirrorVmdSides } from '../../../shared/actions';

/** A VMD's morph keys only (a face shape of hers): frames as the stage's parser returns them. */
export const loadVmd = (url: string): Promise<{ morphs?: { morphName: string; frameNum: number; weight: number }[] }> => {
  const loader = new MMDLoader() as unknown as { parser: object; loadVMD(url: string, onLoad: (vmd: never) => void, onProgress?: unknown, onError?: (error: unknown) => void): void };
  loader.parser = createVmdParser();
  return new Promise((resolve, reject) => loader.loadVMD(url, resolve, undefined, reject));
};
/** A library VMD as a clip for this mesh, the stage's way (keyframe interpolation, the retarget); `frames` hears its source length. */
export function loadLibraryClip(url: string, mesh: SkinnedMesh, transform: VmdDataTransform | undefined, frames?: (count: number) => void): Promise<AnimationClip> {
  const loader = withKeyframeInterpolation(new MMDLoader());
  loader.parser = createVmdParser(report => frames?.(report.durationFrames), transform);
  return new Promise((resolve, reject) => loader.loadAnimation(url, mesh, value => resolve(value as AnimationClip), undefined, reject));
}
/**
 * Finger ownership round 4 (shared/actions/her-action-side.ts; Codex T-1946): her wave on the left hand is the authored clip mirrored before the
 * model's own transform (the retarget) reads it, so the retarget adapts the left arm's keys to this body as it adapts any other. Its bytes are
 * the clip's own (the retarget keys its plan and checks on them); only the parsed keys are mirrored, in memory.
 */
export function mirroredTransform(transform: VmdDataTransform | undefined): VmdDataTransform {
  return (vmd, buffer) => { const mirrored = mirrorVmdSides(vmd); return transform ? transform(mirrored, buffer) : mirrored; };
}
