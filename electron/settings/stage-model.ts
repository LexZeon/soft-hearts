// c638-6 (docs/claude/2026-12-24-audit-c637-638-settings.md): what putting a model on the stage does to the settings. One rule for the model
// picker and the internal channel's load_model (a whole-settings save has the same one: modelChangeClearsMotion): ANOTHER model drops the motion and the layers picked for the old one;
// the same file picked again (to load it afresh, or by mistake) keeps them.
import type { AppSettings, AssetRef } from "../../shared/foundation/settings";
import { isMotionLayer, motionAssetBaseline, withMotionLayer } from "../../shared/actions";
import { equalValue } from "../../shared/settings/merge-changes";

/** The settings with this file as one motion layer, or (no layer) as the whole motion. */
export function withPickedMotion(settings: AppSettings, layer: unknown, asset: AssetRef): AppSettings {
  return isMotionLayer(layer) ? withMotionLayer(settings, layer, asset) : { ...settings, motion: asset, motionLayers: undefined };
}
/** An install that turned out to be cancelled: the motion of `before` again, unless the settings no longer hold the one it had put there. */
export function withoutTriedMotion(settings: AppSettings, tried: AppSettings, before: AppSettings): AppSettings {
  const { motion, motionLayers } = motionAssetBaseline(settings), was = motionAssetBaseline(tried);
  return equalValue({ motion, motionLayers }, { motion: was.motion, motionLayers: was.motionLayers }) ? { ...settings, motion: before.motion, motionLayers: before.motionLayers } : settings;
}


type StageChoice = Pick<AppSettings, 'model' | 'motion' | 'motionLayers'>;

/** The last choices left by each character, only for this settings instance and its existing asset grants. */
export class MovedMotions {
  private readonly last = new Map<string, StageChoice>();

  remember(id: string, choice: StageChoice): void {
    if (!id || !choice.model) return;
    this.last.delete(id);
    if (!choice.motion && !choice.motionLayers) return;
    this.last.set(id, structuredClone({ model: choice.model, motion: choice.motion, motionLayers: choice.motionLayers }));
    if (this.last.size > 128) this.last.delete(this.last.keys().next().value!);
  }

  /** Only after the card store has rechecked and committed this exact move. Never replace a newer selection. */
  restore(current: AppSettings, id: string, from: string, to: string): AppSettings {
    const old = this.last.get(id);
    if (!old || old.model?.path !== from || current.model?.path !== to || current.motion || current.motionLayers) return current;
    return { ...current, motion: old.motion, motionLayers: old.motionLayers };
  }
}

/** The settings with this model on the stage. */
export function withStageModel(settings: AppSettings, model: AssetRef): AppSettings {
  return settings.model?.path === model.path ? { ...settings, model } : { ...settings, model, motion: null, motionLayers: undefined };
}
