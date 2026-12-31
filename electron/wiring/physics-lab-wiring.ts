// 舞台's wiring, R01 物理调参台 (docs/claude/2026-11-17-physics-lab.md): the per-model physics tuning (its own sidecar, keyed by the
// model's content hash) and the developer-only lab window.
// - The windows that show her get the physics switches plus the current model's tuning (physicsWithTuning); the switches' own file
//   never carries one. With no saved tuning nothing changes.
// - The lab opens only from the control window, only in developer mode. It answers only its own main frame (physics-lab-window.ts).
// - A save or a removal reaches the companion (the settings broadcast) and Unbound (its scene, through syncUnbound).
// Reads `needs` from stage-wiring.ts as a live binding. No module-level side effects.
import { app } from 'electron';
import path from 'node:path';
import type { ModelPhysicsSettings } from '../../shared/stage/model-physics';
import type { PhysicsLabModel } from '../../shared/stage/physics-lab';
import { tuningWithPicks, onlyPicks, keepModelPicks, type ModelPhysicsTuning } from '../../shared/stage/physics-tuning';
import { partPicksOn } from '../../shared/stage/part-picks';
import { currentUiLanguage } from '../../shared/foundation/ui-language';
import { PhysicsLabWindow } from '../stage/physics-lab-window';
import { labAllowed } from '../stage/physics-lab-guard';
import { PhysicsTuningStore } from '../stage/physics-tuning-store';
import { DeformSettingsStore } from '../stage/deform-settings-store';
import type { PartIpc } from './ipc-wiring';
import { broadcast } from './shell-wiring';
import { blushCalibrations } from './mood-wiring';
import { needs } from './stage-wiring';
import { modelPhysicsSettings } from './stage-model-wiring';
import { syncUnbound } from './unbound-wiring';
import { channelGates, onChannelGatesChanged, unboundEntryAllowed } from './channel-gates-wiring';
import { bindEarly, openStoredEarly } from './early-features-wiring';
import { earlyWaitsFor } from './early-features-store-wiring';
import { stageNeeds, storedEarlyBindings } from './early-features-stored-wiring';
import { broadcastSettings } from './settings-wiring';

export let physicsTuning: PhysicsTuningStore | null = null;
/** I-238 + I-256 软层: the app's one set of soft-layer settings (deform-settings.json); the settings page and the lab write this one. */
export let deformSettings: DeformSettingsStore | null = null;
let lab: PhysicsLabWindow | null = null;
/** The last answer for the model the store's settings point at (Unbound reads it synchronously). */
let cached: { url: string; tuning: ModelPhysicsTuning | null } | null = null;

/**
 * I-136 5d 碰了才软: a choice the user saved in settings, else the lab's saved choice, else the channel's default (on in development and
 * source runs, off in stable until the user switches it on; shared/foundation/channel-defaults.ts).
 */
function touchSoftFor(tuning: ModelPhysicsTuning | null): { enabled: boolean; strength: number } {
  return channelGates(needs.store.directory).touchSoftFor(tuning?.jelly);
}

/** Ready-chain (inside startPhysicsSettings): the tuning sidecar beside the settings. */
export async function startPhysicsTuning(directory: string): Promise<void> {
  physicsTuning = new PhysicsTuningStore(directory);
  await physicsTuning.load();
  deformSettings = new DeformSettingsStore(directory);
  await deformSettings.load();
  // I-307: the stored switches the early-features register opens once, and writes through when the user switches a row.
  for (const [id, binding] of storedEarlyBindings({ settings: needs.store, deform: deformSettings, physics: modelPhysicsSettings, tuning: physicsTuning,
    publishSettings: () => { broadcastSettings(needs.store.current); syncUnbound(); }, publishPhysics: async () => { deformChanged?.(); await publish(); } })) bindEarly(id, binding);
  for (const [id, need] of stageNeeds({ physics: modelPhysicsSettings, settings: needs.store, unbound: unboundEntryAllowed, developer: () => !!needs.companion?.mood.isDeveloperMode() })) earlyWaitsFor(id, need);
  await openStoredEarly();
  onChannelGatesChanged(() => void publish()); // the 「碰了才软」 switch in settings reaches the windows like a lab save
}

/** The soft layer's part of a physics update (`deform`), validated and stored; anything else is the switches' own. */
export async function acceptDeformSettings(input: unknown): Promise<void> {
  if (!input || typeof input !== 'object' || !Object.hasOwn(input, 'deform')) return;
  await deformSettings?.persist((input as { deform: unknown }).deform);
  deformChanged?.();
}
/** The soft layer's settings changed (the model's record of what she can do follows them: soft-link-wiring.ts). */
let deformChanged: (() => void) | null = null;
export function setDeformChangedHook(hook: (() => void) | null): void { deformChanged = hook; }

/** `url` stands for the file's bytes (a file replaced in place has another one: electron/foundation/assets.ts), so a tuning never stays on for other bytes. */
async function currentKey(): Promise<{ url: string; key: string } | null> {
  const model = needs.store.current.model;
  if (!model) return null;
  const key = await blushCalibrations.keyForModel(model.path);
  if (needs.store.current.model?.url !== model.url) throw new Error('模型已切换，请重新读取。');
  return { url: model.url, key };
}

/** The switches plus this model's tuning (`tuning: null` when there is none, so a window drops an old one). */
export async function physicsWithTuning(settings: ModelPhysicsSettings): Promise<Omit<ModelPhysicsSettings, 'tuning'> & { tuning: ModelPhysicsTuning | null }> {
  const { tuning: _ignored, ...switches } = settings;
  let tuning: ModelPhysicsTuning | null = null;
  try {
    const current = await currentKey();
    tuning = current ? physicsTuning?.get(current.key) ?? null : null;
    cached = current ? { url: current.url, tuning } : null;
  } catch { tuning = null; }
  return { ...switches, tuning, touchSoft: touchSoftFor(tuning), ...(deformSettings ? { deform: deformSettings.current } : {}) };
}

/** Synchronous, for Unbound's scene: the switches plus the last known tuning of the model the settings point at. */
export function physicsForWindows(): ModelPhysicsSettings | undefined {
  const settings = modelPhysicsSettings?.current;
  if (!settings) return undefined;
  const url = needs?.store.current.model?.url;
  const tuning = cached && cached.url === url ? cached.tuning : null;
  return { ...settings, ...(tuning ? { tuning } : {}), touchSoft: touchSoftFor(tuning), ...(deformSettings ? { deform: deformSettings.current } : {}) };
}

async function publish(): Promise<void> {
  broadcast('desk:model-physics-settings', await physicsWithTuning(modelPhysicsSettings.current));
  syncUnbound();
  lab?.changed();
}

/** Only the model loaded by this panel may receive a write. Check after resolving its content key. */
async function shownKey(shown: unknown) {
  const current = await currentKey();
  if (!current) throw new Error('没有当前模型，无法保存物理调参。');
  if (current.url !== shown) throw new Error('模型已切换，请重新读取。');
  return current;
}

function labModel(): Promise<PhysicsLabModel> {
  return (async () => {
    const settings = modelPhysicsSettings.current;
    const withTuning = await physicsWithTuning(settings);
    const { tuning: _ignored, ...switches } = settings;
    return { ...(partPicksOn() ? { partPicks: true } : {}), modelUrl: needs.store.current.model?.url ?? null, settings: switches, tuning: withTuning.tuning, language: currentUiLanguage(), ...(deformSettings ? { deform: deformSettings.current } : {}) };
  })();
}

/** The lab's handler (control window only, developer mode only); stage-model-wiring.ts registers it beside the physics switches. */
export function registerPhysicsLabHandlers(host: PartIpc['host']): void {
  host('openPhysicsLab', async () => {
    labAllowed(!!needs.companion?.mood.isDeveloperMode());
    lab ??= new PhysicsLabWindow({
      page: () => ({ devUrl: !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined, electronDir: __dirname, distDir: path.join(__dirname, '../dist') }),
      model: labModel,
      save: async (shown, input) => {
        labAllowed(!!needs.companion?.mood.isDeveloperMode());
        const current = await shownKey(shown);
        if (!physicsTuning) throw new Error('没有当前模型，无法保存物理调参。');
        const stored = await physicsTuning.set(current.key, input);
        await publish();
        return stored;
      },
      deform: async input => {
        labAllowed(!!needs.companion?.mood.isDeveloperMode());
        if (!deformSettings) throw new Error('软层设置还没有准备好。'); // ui-zh-ok: the developer lab's own error line
        const stored = await deformSettings.persist(input);
        broadcast('desk:model-physics-settings', await physicsWithTuning(modelPhysicsSettings.current));
        syncUnbound(); // the lab itself is not told to load again: its own change
        return stored;
      },
      parts: async (shown, rig, picks) => {
        labAllowed(!!needs.companion?.mood.isDeveloperMode());
        const current = await currentKey();
        if (!current || !physicsTuning) throw new Error('没有当前模型，无法保存部位。'); // ui-zh-ok: the developer lab's own error line
        const kept = await keepModelPicks(physicsTuning, current, shown, rig, picks);
        if (kept) await publish(); else lab?.changed(); // another model since: the lab reads it
        return kept;
      },
      clear: async shown => {
        labAllowed(!!needs.companion?.mood.isDeveloperMode());
        const current = await shownKey(shown);
        // I-268: 恢复原样 is about how she moves; what the user pointed at on the model stays (忘掉 is its own button).
        let removed = false; // one step: a switch may be writing this model meanwhile
        await physicsTuning?.change(current.key, had => {
          if (!had || onlyPicks(had)) return undefined; // only the picks are stored: nothing to put back
          removed = true;
          return tuningWithPicks(null, had.rig, had.parts);
        });
        await publish();
        return removed;
      },
    });
    return lab.open();
  });
}

/** Before quit. */
export function releasePhysicsLab(): void { lab?.close(); lab = null; }
