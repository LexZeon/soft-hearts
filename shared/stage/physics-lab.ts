/**
 * R01 物理调参台: the lab window's whole IPC surface (fixed `physics-lab:` channels, plain values). The page gets the current
 * model's asset URL (the same mmd-asset:// grant the companion uses, never a path), the companion's physics switches, and this model's saved
 * tuning; it can save or remove that tuning. The host decides which model (the active one) and keys it by content hash.
 */
import type { ModelPhysicsSettings } from './model-physics';
import type { ModelPhysicsTuning } from './physics-tuning';
import type { DeformSettings } from './deform-settings';
import type { PartPicks } from './part-picks';
import type { UiLanguage } from '../foundation/ui-language';

export const PHYSICS_LAB_REQUESTS = Object.freeze({
  model: 'physics-lab:model',
  save: 'physics-lab:save',
  clear: 'physics-lab:clear',
  deform: 'physics-lab:deform',
  parts: 'physics-lab:parts',
} as const);

export const PHYSICS_LAB_EVENTS = Object.freeze({
  /** The active model or its tuning changed (another save, a model switch). */
  changed: 'physics-lab:changed',
} as const);

export interface PhysicsLabModel {
  /** The active model's mmd-asset:// URL, or null when no model is set. */
  modelUrl: string | null;
  /** The companion's switches and quality (without a tuning). */
  settings: ModelPhysicsSettings;
  /** This model's saved tuning, or null (the companion runs as without the lab). */
  tuning: ModelPhysicsTuning | null;
  /** The soft layer's settings (the app's one set, not this model's). */
  deform?: DeformSettings;
  /** The interface language (the soft layer's section is in the catalog). */
  language?: UiLanguage;
  /** I-268: the 「部位」 trial is on for this run. */
  partPicks?: boolean;
}

export interface PhysicsLabApi {
  getModel(): Promise<PhysicsLabModel>;
  /** "保存为这个模型的设置": validated and clamped on the host; returns what was stored. */
  save(shownModelUrl: string, tuning: ModelPhysicsTuning): Promise<ModelPhysicsTuning>;
  /** "恢复原样": true when a saved tuning was removed. */
  clear(shownModelUrl: string): Promise<boolean>;
  /** The soft layer's settings (a part is enough): validated, clamped and stored on the host for the whole app; returns what was stored. */
  setDeform(settings: unknown): Promise<DeformSettings>;
  /** I-268: keeps what was pointed at on the model shown (null: forgets it); nothing else of its tuning changes. False: another model is in use now, nothing kept. */
  setParts(shownModelUrl: string, rig: string, picks: PartPicks | null): Promise<boolean>;
  onChanged(callback: () => void): () => void;
}

export const PHYSICS_LAB_API_KEYS = Object.freeze(['getModel', 'save', 'clear', 'setDeform', 'setParts', 'onChanged'] as const);
