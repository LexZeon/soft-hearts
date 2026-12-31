// 舞台 / 角色卡: a picked model is tried first (electron/stage/model-trial.ts). Made by the cards' wiring, which has what a kept model needs;
// her window's page tells it what each load came to (noteStageWork, page-life-wiring.ts). The picker (actions-wiring.ts) and the internal
// channel's load_model (safety/agent-channel/host-actions.ts) both put a model on through here. No module-level side effects.
import { ModelTrials } from '../stage';
import { readModelShown, type ModelLoadOutcome, type ModelStageView } from '../../shared/foundation/model-shown';
import type { AssetRef } from '../../shared/foundation/settings';
import { withStageModel, type SettingsStore } from '../settings';
import { whileSheChanges } from './cards-sync-wiring';
import { updateTray } from './shell-wiring';

interface ModelTrialNeeds {
  readonly store: SettingsStore;
  readonly voiceHost: Parameters<typeof whileSheChanges>[0];
  mutate<T>(operation: () => Promise<T>): Promise<T>;
  sync(): void;
  noteModelSelection(): void;
  activeCard(): string;
  /** She stands there with it: the model picks its card, or is this card's new file. */
  keep(asset: AssetRef, forCharacter?: string): Promise<void>;
}
let needs: ModelTrialNeeds | null = null;
let trials: ModelTrials | null = null;

export function wireModelTrials(given: ModelTrialNeeds): { persistModel: typeof putModelOnStage; modelOutcome: typeof modelLoadOutcome; modelNeedingPictures: typeof modelNeedingPictures } {
  needs = given;
  let cardThen = '';
  trials = new ModelTrials({
    now: () => given.store?.current.model ?? null,
    queue: change => given.mutate(change),
    // A character chosen while it loaded stays: the model does not take her place again.
    keep: async (asset, forCharacter) => { if (given.activeCard() !== cardThen) return false; await given.keep(asset, forCharacter); },
    back: async (before, refusedMove) => {
      given.noteModelSelection();
      await whileSheChanges(given.voiceHost, () => given.store.update(current => ModelTrials.rollback(current, before, refusedMove)));
      given.sync();
    },
    changed: () => { try { updateTray(); } catch { /* the tray is made later */ } },
  });
  startTrial = (asset, before, forCharacter) => {
    cardThen = given.activeCard();
    if (before.model?.path !== asset.path) given.store.movedMotions.remember(cardThen, before);
    trials!.start(asset, before, forCharacter);
  };
  return { persistModel: putModelOnStage, modelOutcome: modelLoadOutcome, modelNeedingPictures };
}
let startTrial: (...args: Parameters<ModelTrials['start']>) => void = () => {};

/** Inside the mutation queue: the picked model goes into the settings, so both windows load it. `sync` after it is the caller's. */
export async function putModelOnStage(asset: AssetRef, forCharacter?: string): Promise<void> {
  const { store, voiceHost, activeCard } = needs!;
  if (forCharacter !== undefined && activeCard() !== forCharacter) throw new Error('当前角色在确认之后换过了，模型没有换。');
  const { model, motion, motionLayers } = store.current;
  await whileSheChanges(voiceHost, () => store.update(current => withStageModel(current, asset))); // another model drops the old one's motions; the same one keeps them
  startTrial(asset, { model, motion, motionLayers }, forCharacter);
}
/** What the load of this model came to, once her window has said. */
export function modelLoadOutcome(url: string): Promise<ModelLoadOutcome> { return trials ? trials.outcome(url) : Promise.resolve({ state: 'replaced' }); }
/** Her window's page: a load of its stage ended. */
export function noteModelShown(value: unknown): void {
  const shown = readModelShown(value);
  if (!shown) return;
  if (shown.on !== shown.asked) console.warn('[model] the picked model did not load; ' + (shown.on ? 'the one before it stays' : 'nobody is on the stage'));
  if (shown.missing) console.warn(`[model] ${shown.missing.count} picture file(s) of the model could not be read: ${shown.missing.names.join(', ')}`);
  trials?.heard(shown);
}
export function modelNeedingPictures(): string | undefined { return trials?.pictureRetryUrl(); }
/** Whether she stands there with the model in the settings (the tray, get_status). */
export function modelStageView(): ModelStageView { return trials?.view() ?? { state: 'unknown' }; }
