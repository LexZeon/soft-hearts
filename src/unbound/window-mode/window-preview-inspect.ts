import { loadClip } from '../figure';
import type { VmdDataTransform } from '../../foundation/vmd';
import type { VmdTrackData } from '../../foundation/vmd-tracks';
import { previewNotice, type MotionLayerChannel, type PreviewNotice } from '../../stage';

/**
 * Before the control window's motion preview replaces anything: would this motion move anything on this model, on this layer?
 * It reads the motion the way the stage will (same transform) and compares the source with the tracks the model really bound.
 * `still` says the body and the stage are the ones the question was asked of; once they are not, the answer is dropped.
 */
export async function inspectPreviewClip(body: { figure: { mesh: Parameters<typeof loadClip>[1] } } | null, transform: VmdDataTransform | undefined,
  still: () => boolean, url: string, layer: MotionLayerChannel): Promise<PreviewNotice | null> {
  if (!body || !still()) return 'unavailable';
  let source: VmdTrackData | undefined;
  const clip = await loadClip(url, body.figure.mesh, (vmd, buffer) => {
    source = { ...vmd, motions: [...vmd.motions], morphs: [...vmd.morphs] };
    return transform ? transform(vmd, buffer) : vmd;
  });
  if (!still() || !source) return 'unavailable';
  return previewNotice(layer, source, clip.tracks);
}
