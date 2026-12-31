import type { VmdTrackData } from '../foundation/vmd-tracks';
import { motionTrackChannel, type MotionLayerChannel } from './motion-layers';

export type PreviewNotice = MotionLayerChannel | 'empty' | 'unbound' | 'unavailable';

/** Compare source after neutral keys are stripped with tracks actually bound on this model.
 * Pose can inherit a gesture track, so never reject it merely for not being a root track. */
export function previewNotice(layer: MotionLayerChannel, source: Pick<VmdTrackData, 'motions' | 'morphs'>,
  bound: readonly { name: string }[]): PreviewNotice | null {
  const accepts = (kind: MotionLayerChannel | null) => kind === layer || (layer === 'pose' && kind === 'gesture');
  const channels = bound.map(track => motionTrackChannel(track.name));
  if (channels.some(accepts)) return null;
  if (!source.motions.length && !source.morphs.length) return 'empty';
  if ((source.morphs.length && accepts('expression')) ||
      source.motions.some(key => accepts(motionTrackChannel('.bones[' + key.boneName + '].quaternion')))) return 'unbound';
  return channels.find(kind => kind !== null) ?? 'unbound';
}
