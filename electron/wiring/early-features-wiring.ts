// I-307 早开的新功能, wired. startEarlyFeatures() runs once, before any part's wiring (health-wiring.ts): from then on `earlyOn(id)` is
// true for what this run opens. A part that keeps a switch of its own binds it here (bindEarly), so that the section in the control
// window, the agent channel and the once-only opening of stored settings go through that part's ordinary write path.
// No module-level side effects.
import { app } from 'electron';
import { earlyOn, setEarlyOn, type EarlyFeaturesView } from '../../shared/foundation/early-features';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import { currentChannel } from './channel-gates-wiring';
import type { AlarmSwitch } from '../initiative';
import { alarmsEarlyBinding, momentWaits } from './early-features-stored-wiring';
import { EarlyFeaturesLedger, earlyAccess, earlyWaitsFor, openStored, viewOf, type EarlyBinding } from './early-features-store-wiring';
export type { EarlyBinding } from './early-features-store-wiring';

let ledger: EarlyFeaturesLedger | null = null;
let bindings: Map<string, EarlyBinding> | undefined;
const bound = () => bindings ??= new Map();

export function startEarlyFeatures(): void {
  try {
    ledger = new EarlyFeaturesLedger(app.getPath('userData'), earlyAccess({ channel: currentChannel(), profileDirectory: app.getPath('userData') }));
  } catch { ledger = null; }
  setEarlyOn(ledger?.activeIds() ?? []);
}

/** 「她会受伤、能哄好」 (I-263) as the mood wiring takes it: the developer's variable wins, else the register. */
export function hurtAsked(): boolean {
  const forced = process.env.SOFT_HEARTS_HURT;
  return forced === '1' || (forced !== '0' && earlyOn('hurt'));
}

/** When the user switched this row on again (COUNTS_FROM_ON); null: it never was off. */
export const earlyOnSince = (id: string): number | null => ledger?.onSince(id) ?? null;
export function bindEarly(id: string, binding: EarlyBinding): void { bound().set(id, binding); }
/** Her own alarms and waiting for the answer (initiative-moments-wiring.ts): the alarms' own switch, and that both need her to speak by herself. */
export function bindEarlyMoments(alarms: AlarmSwitch, speaksByHerself: () => boolean): void {
  bindEarly('her-alarms', alarmsEarlyBinding(alarms));
  for (const [id, need] of momentWaits(speaksByHerself)) earlyWaitsFor(id, need);
}

/** The stored rows nobody opened yet (early-features-store-wiring.ts openStored). */
export async function openStoredEarly(): Promise<void> { if (ledger) await openStored(ledger, bound()); }
export function earlyFeaturesView(): EarlyFeaturesView | null { return ledger ? viewOf(ledger, bound()) : null; }

export async function setEarlyFeature(id: unknown, on: unknown): Promise<void> {
  if (!ledger || typeof id !== 'string' || typeof on !== 'boolean') throw new Error('Unknown switch.');
  await ledger.setOff(id, !on);
  setEarlyOn(ledger.activeIds());
  if (id === 'hurt') setHurtFeelings(hurtAsked());
  await bound().get(id)?.write?.(on);
}
