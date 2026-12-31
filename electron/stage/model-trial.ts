/**
 * A model is only tried until she really stands on the stage with it (docs/claude/2026-12-26-read2-models.md). Before, picking a file stored it,
 * gave it a card and said 「模型已载入」 at once; with a broken file the old figure stayed while the settings, her card and the sentence were
 * already the new one's. Now the file goes into the settings (that is how the stages load it) and everything else waits for her window's word:
 * she stands there: its card follows; she does not: the settings go back to what they were. Electron-free; tests/model-trial.test.ts.
 */
import type { AppSettings, AssetRef } from '../../shared/foundation/settings';
import type { ModelLoadOutcome, ModelShown, ModelStageView } from '../../shared/foundation/model-shown';

import { ModelRelinkRefused } from '../foundation/model-link-read';
export { ModelRelinkRefused };

export type StageChoice = Pick<AppSettings, 'model' | 'motion' | 'motionLayers'>;
export interface ModelTrialPorts {
  /** The model in the settings now. */
  now(): AssetRef | null;
  /** She stands there: what goes with this model (its card). Runs where changes are queued. false: another character was chosen meanwhile. */
  keep(asset: AssetRef, forCharacter: string | undefined): Promise<void | false>;
  /** She does not: the settings as before. */
  back(before: StageChoice, refusedMove?: AssetRef): Promise<void>;
  /** Runs a change after the ones before it. */
  queue<T>(change: () => Promise<T>): Promise<T>;
  /** What is known about the stage changed (the tray's line). */
  changed(): void;
}

/** Longer than a big model takes on a slow computer, shorter than the internal channel's own limit for one call (60 s). */
export const MODEL_OUTCOME_WAIT_MS = 45_000;
interface Trial { asset: AssetRef; before: StageChoice; forCharacter?: string; heard: boolean; end(outcome: ModelLoadOutcome | Promise<ModelLoadOutcome>): void; outcome: Promise<ModelLoadOutcome> }

export class ModelTrials {
  private last: ModelShown | null = null;
  private trial: Trial | null = null;
  constructor(private readonly ports: ModelTrialPorts) {}

  /** The file is in the settings now. `before`: what was there. A model that is on the stage already has nothing to wait for. */
  start(asset: AssetRef, before: StageChoice, forCharacter?: string): void {
    const open = this.trial;
    let end!: Trial['end'];
    const outcome = new Promise<ModelLoadOutcome>(resolve => { end = resolve; });
    outcome.catch(() => undefined); // whoever asks hears it; nobody may
    // One still being tried never stood there: what was before it is what a failure goes back to.
    this.trial = { asset, before: open && !open.heard ? open.before : before, forCharacter, heard: false, end, outcome };
    if (open && !open.heard) open.end({ state: 'replaced' });
    if (this.last?.on === asset.url) this.settle({ ...this.last, asked: asset.url });
    this.ports.changed();
  }

  /** Her window's page: a load ended. */
  heard(shown: ModelShown): void {
    this.last = shown;
    const trial = this.trial;
    if (trial && !trial.heard && shown.asked === trial.asset.url) this.settle(shown);
    else if (trial && !trial.heard && this.ports.now()?.url !== trial.asset.url) { this.trial = null; trial.end({ state: 'replaced' }); }
    this.ports.changed();
  }

  /** What the load of this model came to; 'waiting' after `waitMs`. */
  async outcome(url: string, waitMs = MODEL_OUTCOME_WAIT_MS): Promise<ModelLoadOutcome> {
    const trial = this.trial;
    if (!trial || trial.asset.url !== url) return { state: 'replaced' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([trial.outcome, new Promise<ModelLoadOutcome>(resolve => { timer = setTimeout(() => resolve({ state: 'waiting', name: trial.asset.name }), waitMs); })]); }
    finally { clearTimeout(timer); }
  }

  /** A re-picked file needs another load if the previous one lacked textures. */
  pictureRetryUrl(): string | undefined {
    const last = this.last;
    return last?.missing && last.asked === last.on ? last.on : undefined;
  }

  view(): ModelStageView {
    const now = this.ports.now(), last = this.last;
    if (!now || last?.asked !== now.url) return { state: now && last?.on === now.url ? 'shown' : 'unknown' };
    return last.on === now.url ? { state: 'shown' } : { state: 'failed', name: now.name, other: !!last.on };
  }

  /** The moved model displaced its predecessor's motions. A later selection belongs to the user. */
  static rollback(current: AppSettings, before: StageChoice, refusedMove?: AssetRef): AppSettings {
    if (refusedMove && current.model?.url !== refusedMove.url) return current;
    if (refusedMove && (current.motion || current.motionLayers)) return { ...current, model: before.model };
    return { ...current, ...before };
  }

  private settle(shown: ModelShown): void {
    const trial = this.trial!, { asset, before } = trial, on = shown.on === asset.url;
    trial.heard = true;
    const done = this.ports.queue(async (): Promise<ModelLoadOutcome> => {
      if (this.ports.now()?.url !== asset.url) return { state: 'replaced' };
      if (on) {
        let kept: void | false;
        try { kept = await this.ports.keep(asset, trial.forCharacter); }
        catch (error) {
          if (!(error instanceof ModelRelinkRefused)) throw error;
          if (this.trial !== trial || this.ports.now()?.url !== asset.url) return { state: 'replaced' };
          await this.ports.back(before, asset);
          throw error;
        }
        if (kept === false && trial.forCharacter !== undefined) { await this.ports.back(before); throw new Error('当前角色在确认之后换过了，模型没有换。'); } // it was one character's new file
        return { state: 'shown', name: asset.name, ...(shown.missing ? { missing: shown.missing } : {}) };
      }
      await this.ports.back(before);
      return { state: 'failed', name: asset.name, kept: before.model && before.model.url === shown.on ? before.model.name : null };
    });
    trial.end(done);
    done.then(() => this.ports.changed(), () => this.ports.changed());
  }
}
