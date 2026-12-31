// I-307: the register rows whose switch lives in the settings file, the physics switches', the soft layer's file or a model's lab tuning. Each is read and written
// through its own store's ordinary write path; electron/wiring/early-features-wiring.ts opens them once and shows them. No Electron here.
import { DEFORM_TOOLS } from '../../shared/stage/deform-tuning';
import { defaultDeformSettings, type DeformSettings } from '../../shared/stage/deform-settings';
import { DEFAULT_MODEL_PHYSICS, type ModelPhysicsSettings } from '../../shared/stage/model-physics';
import type { ModelPhysicsTuning } from '../../shared/stage/physics-tuning';
import type { AppSettings } from '../../shared/contracts';
import type { AlarmSwitch } from '../initiative';
import type { EarlyNeed } from '../../shared/foundation/early-features';
import { earlyOn } from '../../shared/foundation/early-features';
import type { EarlyBinding } from './early-features-store-wiring';

export interface StoredEarlyPorts {
  settings: { readonly current: Pick<AppSettings, 'smileEyesOnReturn' | 'groundShadow' | 'waitForAnswer' | 'callEarlyThink'> & { readonly voice: Pick<AppSettings['voice'], 'pauseTalk'> }; update(change: (current: AppSettings) => AppSettings): Promise<unknown> };
  deform: { readonly current: DeformSettings; readonly switched?: boolean; persist(input: unknown): Promise<unknown> };
  physics: { readonly current: ModelPhysicsSettings; readonly switched?: boolean; persist(input: unknown): Promise<unknown> };
  tuning: { keys(): string[]; get(key: string): ModelPhysicsTuning | null; change(key: string, next: (current: ModelPhysicsTuning | null) => unknown): Promise<unknown> };
  /** The windows hear of a change made after the start (the section, the agent channel). */
  publishSettings(): void;
  publishPhysics(): void | Promise<void>;
}

/**
 * The soft layer's own "off" that can be told from what is stored: the whole layer is off and either its switch has been turned
 * (`switched`, kept since 2026-12-25) or a tool in it is not as it ships (files from before). Then none of the four is opened.
 */
export function softSwitchedOffByHand(settings: DeformSettings, switched = false): boolean {
  const shipped = defaultDeformSettings();
  return !settings.enabled && (switched || DEFORM_TOOLS.some(tool => settings.tools[tool].enabled !== shipped.tools[tool].enabled));
}

/** Hair physics, the same: off, and the switch has been turned, or (files from before) the user set how strong it is. */
export function hairSwitchedOffByHand(settings: Pick<ModelPhysicsSettings, 'hair'>, switched = false): boolean {
  return !settings.hair.enabled && (switched || settings.hair.strength !== DEFAULT_MODEL_PHYSICS.hair.strength);
}

/**
 * 「身体自己做」 has a switch of its own out in Unbound (this run only). The row and that switch say one thing: the row flipped here is
 * flipped there too, or "on" in the section would be untrue for the rest of the run.
 */
export function bodyActsEarlyBinding(host: () => { readonly bodyActs: boolean; apply(value: unknown): unknown } | null | undefined): EarlyBinding {
  return { write: on => {
    const her = host();
    if (her && her.bodyActs !== on) try { her.apply({ bodyActs: on }); } catch { /* developer mode was turned off since: it holds from the next start */ }
  } };
}

/** Her own alarms: the switch's file is written only by a choice, so an "off" in it is the user's (alarm-switch.ts). */
export function alarmsEarlyBinding(alarms: AlarmSwitch): EarlyBinding {
  return { read: () => alarms.on, keep: () => !alarms.chosen, open: async () => { await alarms.set(true); }, write: async on => { await alarms.set(on); } };
}

/**
 * What her alarms and waiting for the answer lack while she cannot speak by herself. They differ: waiting does nothing and costs nothing then; an
 * alarm's paragraph is in every chat prompt all the same (electron/initiative/moments/alarms.ts chatTurn), only its time does not make her speak.
 */
export function momentWaits(speaksByHerself: () => boolean): Array<[string, () => EarlyNeed | null]> {
  return ([['her-alarms', 'alarms-silent'], ['wait-for-answer', 'speaks-herself']] as const).map(([id, need]) => [id, () => speaksByHerself() ? null : need]);
}

/** Rows that are only felt once something else is on: hair physics, the smile they soften, Unbound, the developer lab. */
export function stageNeeds(ports: { physics: { readonly current: ModelPhysicsSettings }; settings: { readonly current: { smileEyesOnReturn?: boolean } }; unbound(): boolean; developer(): boolean }): Array<[string, () => EarlyNeed | null]> {
  const hair = (): EarlyNeed | null => ports.physics.current.hair.enabled ? null : 'hair-physics';
  const out = (): EarlyNeed | null => ports.unbound() ? null : 'unbound-entry';
  return [['hair-pinch', hair], ['mmd-springs', hair], ['quiet-content-roll', () => ports.settings.current.smileEyesOnReturn === true ? null : 'smile-eyes'],
    ...['body-acts', 'forehead', 'camera-unbound', 'bed-way', 'bed-night', 'soft-press'].map((id): [string, () => EarlyNeed | null] => [id, out]),
    ['watch-pace', () => earlyOn('watch-together') ? null : 'watch-together'],
    ['model-parts', () => ports.developer() ? null : 'developer-mode']];
}

export function storedEarlyBindings(ports: StoredEarlyPorts): Array<[string, EarlyBinding]> {
  // A switch in the settings file. That file keeps "off" and "never touched" as the same value: both are opened (once).
  const setting = (id: string, read: () => boolean, change: (current: AppSettings, on: boolean) => AppSettings): [string, EarlyBinding] => {
    const put = async (on: boolean) => { await ports.settings.update(current => change(current, on)); };
    return [id, { read, open: () => put(true), write: async on => { await put(on); ports.publishSettings(); } }];
  };
  const out: Array<[string, EarlyBinding]> = [
    setting('smile-eyes', () => ports.settings.current.smileEyesOnReturn === true, (current, on) => ({ ...current, smileEyesOnReturn: on })),
    setting('ground-shadow', () => ports.settings.current.groundShadow === true, (current, on) => ({ ...current, groundShadow: on })),
    setting('pause-talk', () => ports.settings.current.voice.pauseTalk === true, (current, on) => ({ ...current, voice: { ...current.voice, pauseTalk: on } })),
    setting('wait-for-answer', () => ports.settings.current.waitForAnswer === true, (current, on) => ({ ...current, waitForAnswer: on })),
    setting('call-early-think', () => ports.settings.current.callEarlyThink === true, (current, on) => ({ ...current, callEarlyThink: on })),
  ];
  const hair = async (enabled: boolean) => { await ports.physics.persist({ hair: { enabled } }); };
  out.push(['hair-physics', { read: () => ports.physics.current.hair.enabled, keep: () => !hairSwitchedOffByHand(ports.physics.current, ports.physics.switched), open: () => hair(true),
    write: async on => { await hair(on); await ports.publishPhysics(); } }]);
  for (const tool of ['box', 'press', 'eyes', 'sway'] as const) {
    const put = (on: boolean) => ports.deform.persist({ ...(on ? { enabled: true } : {}), tools: { [tool]: { enabled: on } } });
    out.push([`soft-${tool}`, {
      read: () => ports.deform.current.enabled && ports.deform.current.tools[tool].enabled,
      keep: () => !softSwitchedOffByHand(ports.deform.current, ports.deform.switched),
      open: async () => { await put(true); },
      write: async on => { await put(on); await ports.publishPhysics(); },
    }]);
  }
  // The two jelly layers: for a model without a choice of its own they are a layer of the register (src/stage/jelly/stage-jelly.ts).
  // A model the lab saved a jelly part for has a stored choice: both off there is what the lab writes by itself, one on is the user's.
  const jellied = () => ports.tuning.keys().filter(key => !!ports.tuning.get(key)?.jelly);
  const untouched = jellied().filter(key => { const jelly = ports.tuning.get(key)!.jelly!; return !jelly.follow.enabled && !jelly.soft.enabled; });
  for (const layer of ['follow', 'soft'] as const) {
    const put = async (keys: readonly string[], on: boolean) => {
      for (const key of keys) {
        await ports.tuning.change(key, tuning => { // one step: the other layer's switch may be writing the same model
          if (!tuning?.jelly || tuning.jelly[layer].enabled === on) return undefined;
          tuning.jelly[layer].enabled = on;
          return tuning;
        });
      }
    };
    out.push([`jelly-${layer}`, { read: () => jellied().some(key => ports.tuning.get(key)!.jelly![layer].enabled) || undefined, /* the lab's own switch shows too */ open: () => put(untouched, true), write: async on => { await put(jellied(), on); await ports.publishPhysics(); } }]);
  }
  return out;
}
