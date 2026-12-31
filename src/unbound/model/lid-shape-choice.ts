/**
 * I-281 step 2: 闭眼修整, the character page's switch for each model (stored by the host with the model's other check-up choices, as
 * `choices.lidShape`): whether a blink that sinks far past shut has its shut shape redrawn when the model loads (./lid-closing.ts). Both
 * windows and full screen read it from the host's view of its current model while the model loads; when the user flips it, a window
 * whose loaded model it names loads that model again (the shape is made at load: a VRM's face has been moved onto her standard body
 * by then; LidShapeFollow keeps a flip that comes while it loads). A view of another model (switched meanwhile), none, or none in time:
 * on, the default.
 */
import type { ModelLidsView } from '../../../shared/stage';
import type { LidRead, LidSlot } from './lid-closing';

export interface LidShapeChoice {
  /** The host's content key of the model the choice was read for; null when none was read (then no later flip is followed). */
  readonly modelKey: string | null;
  readonly on: boolean;
}
export const LID_SHAPE_DEFAULT: LidShapeChoice = Object.freeze({ modelKey: null, on: true });

type ChoiceView = { modelKey?: unknown; modelUrl?: unknown; record?: { choices?: Record<string, unknown> | null } | null } | null;
const isOn = (record: NonNullable<ChoiceView>['record']): boolean => record?.choices?.lidShape !== 'off';

/** The choice in a host view (ModelCapabilityView) of the model at `url`; the default for any other view. */
export function lidShapeOf(view: unknown, url: string): LidShapeChoice {
  const v = view as ChoiceView;
  if (!v || typeof v !== 'object' || v.modelUrl !== url || typeof v.modelKey !== 'string' || !v.modelKey) return LID_SHAPE_DEFAULT;
  return Object.freeze({ modelKey: v.modelKey, on: isOn(v.record) });
}

/** Reads the host's view once (`read`: getModelCapabilities or full screen's getModelCard); never throws, never waits past `timeoutMs`. */
export async function readLidShape(read: (() => Promise<unknown>) | undefined, url: string, timeoutMs = 3000): Promise<LidShapeChoice> {
  if (!read) return LID_SHAPE_DEFAULT;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); (timer as { unref?: () => void }).unref?.(); });
  try { return lidShapeOf(await Promise.race([read(), late]), url); } catch { return LID_SHAPE_DEFAULT; } finally { clearTimeout(timer); }
}

/** A host broadcast of a model's record (ModelCapabilityUpdate): true when it asks the model loaded with `loaded` for the other shape. */
export function lidShapeChanged(loaded: LidShapeChoice | null | undefined, update: unknown): boolean {
  const u = update as ChoiceView;
  if (!loaded?.modelKey || !u || typeof u !== 'object' || u.modelKey !== loaded.modelKey || !u.record) return false;
  return isOn(u.record) !== loaded.on;
}

/**
 * One window's following of the user's flips for the model it shows (the companion window, the control window's preview, full screen:
 * each loads on its own). A flip that comes while a model loads may be newer than what that load read from the host: it is kept, and
 * once the load is in, a flip that asks for the other shape loads the model again (DeepSeek C-472 item 5: it was dropped, and that
 * window kept the old shape while the row showed the new). Only flips heard after the load started count: anything older is already in
 * what the load read, so a host that never broadcasts what it stores cannot start a loop of reloads.
 */
export class LidShapeFollow {
  private shown: LidShapeChoice | null = null;
  /** The choice of the model still on screen while another is made. */
  private before: LidShapeChoice | null = null;
  private readonly meanwhile = new Map<string, unknown>();
  /** A load starts, before it reads the host: until it is in, flips are kept rather than followed. */
  loading(): void { this.before = this.shown ?? this.before; this.shown = null; this.meanwhile.clear(); }
  /** The load is in, made with `choice`: true when a flip heard since it started asks for the other shape (load it again, which calls loading()). */
  loaded(choice: LidShapeChoice): boolean {
    const late = choice.modelKey ? this.meanwhile.get(choice.modelKey) : undefined;
    this.meanwhile.clear(); this.before = null;
    if (late !== undefined && lidShapeChanged(choice, late)) return true;
    this.shown = choice;
    return false;
  }
  /** The load failed and the one before it is still shown: her flips are followed again (one heard meanwhile: the next flip corrects it). */
  stays(): void { this.shown = this.before; this.before = null; this.meanwhile.clear(); }
  /** A host broadcast: true when the model shown must load again now. Heard while no model is in: kept for loaded(). */
  heard(update: unknown): boolean {
    if (this.shown) { if (!lidShapeChanged(this.shown, update)) return false; this.before = this.shown; this.shown = null; return true; }
    const key = (update as ChoiceView)?.modelKey;
    if (typeof key === 'string' && key) this.meanwhile.set(key, update);
    return false;
  }
  /** Her model is let go (paused, disposed) without another load yet: nothing to follow. */
  forget(): void { this.shown = this.before = null; }
}

/** What the character page's 闭眼修整 row shows of a load: the blink's reading, or a wink's when the model has only winks. */
export function lidsViewOf(lids: Readonly<Record<LidSlot, LidRead>>, choice: LidShapeChoice,
  slots?: Readonly<{ blink?: number; blinkLeft?: number; blinkRight?: number }>): ModelLidsView {
  // The preview consumes one combined blink, even when the loader can repair each wink separately.
  const winkOnly = slots && slots.blink === undefined && (slots.blinkLeft !== undefined || slots.blinkRight !== undefined);
  const reads = [lids.blink, lids.blinkLeft, lids.blinkRight], shown = reads.find(read => read.why !== 'no-blink') ?? lids.blink;
  return { ...(winkOnly ? { winkOnly: true as const } : {}), modelKey: choice.modelKey, on: choice.on, blinks: reads.some(read => read.why !== 'no-blink'), reshaped: reads.some(read => read.reshaped), point: shown.point,
    shutsAtOne: shown.why === 'shuts-at-one' };
}
