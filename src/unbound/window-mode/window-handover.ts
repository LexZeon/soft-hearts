/**
 * What the next model still needs before it can take the old one's place (window-stage-model.ts loadModel, only while a model is on screen):
 * its textures (at most 8 s, as on a first load) and her picked motions (at most 12 s), so the first frame of the new one is complete and
 * posed. Nothing here touches the graphics card: textures go up at her first render, after the old one is gone, so it never holds two.
 */
import type { AppSettings } from '../../../shared/foundation/settings';
import { getMotionLayerAssets } from '../../../shared/actions';
import { OLD_STAYS_AT_MOST_MS } from '../old-stays';
import { loadPickedMotions } from './window-stage-picked-motions';
import { windowFaceRig } from './window-face-rig';
import type { WindowStageHost } from './host-ports';
import type { defaultPoseChecks, WindowLoadedModel } from './window-model';

export const TEXTURE_WAIT_MS = 8_000;

/** The key of what is picked: a settings pass loads motions again only when it changes. */
export function motionKeyOf(settings: AppSettings): string {
  const picked = getMotionLayerAssets(settings);
  return JSON.stringify([!settings.motionLayers, picked.pose?.url, picked.gesture?.url, picked.expression?.url]);
}

export interface PreparedSwap {
  model: WindowLoadedModel;
  /** Her motions, or null: still not there after the wait (`tooSlow`), or they could not be read (`error`). */
  motions: Awaited<ReturnType<typeof loadPickedMotions>> | null;
  /** '' while the motions are still coming, so the settings pass asks again. */
  key: string;
  tooSlow: boolean;
  error: unknown;
}

/** The model is this step's until it is handed on: a failure here lets it go. */
export async function prepareSwap(model: WindowLoadedModel, settings: AppSettings, host: WindowStageHost,
  defaultPose: ReturnType<typeof defaultPoseChecks>): Promise<PreparedSwap> {
  try { return await complete(model, settings, host, defaultPose); } catch (error) { model.body.dispose(); throw error; }
}

async function complete(model: WindowLoadedModel, settings: AppSettings, host: WindowStageHost,
  defaultPose: ReturnType<typeof defaultPoseChecks>): Promise<PreparedSwap> {
  const { figure, body, standard, profile, reviewed, transform } = model;
  const within = <T>(work: Promise<T>, ms: number) => new Promise<T | undefined>((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
  const textures = within(model.textures, TEXTURE_WAIT_MS);
  const slotA = windowFaceRig(figure.mesh, standard ? null : profile, reviewed && !standard, figure.head, standard)?.slots.a ?? -1;
  let motions: PreparedSwap['motions'] = null, error: unknown = null, tooSlow = false;
  try {
    motions = await within(loadPickedMotions(settings, host, body, transform, defaultPose, slotA, figure.head), OLD_STAYS_AT_MOST_MS) ?? null;
    tooSlow = !motions;
  } catch (caught) { error = caught; }
  await textures;
  return { model: { ...model, textures: Promise.resolve() }, motions, key: tooSlow ? '' : motionKeyOf(settings), tooSlow, error };
}
