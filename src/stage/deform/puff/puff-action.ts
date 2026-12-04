/**
 * Which of her face actions the soft layer's puff may follow, and how (the window's playFaceAction asks; pure, so the conditions are tested here
 * and not in the wiring). The model's own shape is always first: the cheek-puff action is stood in for only where the model has no cheekPuff, and the
 * layer is on with the puff and found her cheeks. The pout action only lends its own strength.
 */
import type { HerFaceSpec } from '../../../../shared/actions';

export type PuffDrive = 'puff' | 'pout';
export interface PuffPlan {
  /** The model lacks the shape and the soft layer stands in for it (the action then plays as an approximation, not as missing). */
  readonly soft: boolean;
  /** The virtual shape the clip's first key drives, or null (nothing for the soft layer to read). */
  readonly drive: PuffDrive | null;
}

/** `lacking`: the model's own morphs for this action are missing; `ready`: the layer and the puff are on here and her cheeks were found. */
export function puffPlan(spec: Pick<HerFaceSpec, 'soft' | 'drives'>, lacking: boolean, ready: boolean): PuffPlan {
  const soft = lacking && spec.soft === 'puff' && ready;
  return { soft, drive: soft ? 'puff' : spec.drives && ready ? spec.drives : null };
}

/** The request's virtual shapes: the clip's first key (`keys`: the clip's morph keys by name) as the drive's shape; none when the clip has no such key. */
export function puffShapes(plan: PuffPlan, track: string, keys: ReadonlyMap<string, { times: number[]; values: number[] }>): { name: PuffDrive; times: number[]; values: number[] }[] {
  const found = plan.drive ? keys.get(track) : undefined;
  return plan.drive && found ? [{ name: plan.drive, times: found.times, values: found.values }] : [];
}
