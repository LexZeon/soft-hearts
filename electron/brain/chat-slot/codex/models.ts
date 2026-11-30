// I-246 step 7 (soft hearts open, 11-28): which Codex model a turn runs, and the way down when the account cannot use it.
//
// Decided on the I-246 page ("open 用哪个型号聊天", as Codex decided for the old open clone; to be checked with a real Plus account):
// her chat runs Sol (gpt-6.2-sol, the account default online) by default, for the standard "smooth chat on a 20 USD plan, still good":
// warm first word about 1.3 s, 17-180 messages per 5 hours on Plus (Astra: 2.0 s, 6-50; it stays a hand choice in the settings). When the
// account cannot use it (not available on the plan) or has hit its limit (the 5-hour allowance, too many requests), the turn goes on with
// gpt-6.1-terra, then gpt-6-luna, and the app says so once. The names are the ones the online model list shows (11-28; the 6.2 ones are
// not in the catalog the local codex-cli 0.167 ships, they run on default parameters; gpt-6-astra, gpt-6.1-sol and gpt-5.6-terra are
// marked as the previous generation there). Small calls name their own model (Luna) and never move.
// An account whose plan is free (it says so itself) goes straight to Luna.
// A model the user chose in the settings is never replaced either: its failure is said as it is.
import type { ChatFailureKind } from '../contract';
import type { ModelSwitchWhy } from '../../model-switch';

/** The way down for her chat when nothing was chosen. Every name is in the edition file's Codex model table (a test checks). */
export const CODEX_CHAT_FALLBACK = Object.freeze(['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna']);
/** The failures that move a turn to the next model: the model is not available to this account, its allowance is used up, too many requests. */
export const CODEX_FALLBACK_KINDS: ReadonlySet<ChatFailureKind> = new Set(['not-found', 'quota', 'rate-limited']);
/** Plans that can only use the smallest model (the account says so itself: account/updated, account/rateLimits/updated planType): her chat starts there. */
export const CODEX_LUNA_ONLY_PLANS: ReadonlySet<string> = new Set(['free']);
/** How long a model that failed so is skipped before it is tried again (a plan can change; an allowance comes back). */
export const CODEX_SKIP_MS: Readonly<Record<string, number>> = Object.freeze({ 'not-found': 6 * 3_600_000, quota: 3_600_000, 'rate-limited': 10 * 60_000 });

/** The experience journal's closed word for each failure that moves her chat down (electron/brain/model-switch.ts). */
const SWITCH_WHY: Readonly<Record<string, ModelSwitchWhy>> = Object.freeze({ 'not-found': 'unavailable', quota: 'quota', 'rate-limited': 'rate' });

/** One change of her chat model the block made by itself: from, to, why (a model higher on the way down than the one left is going back). */
export interface CodexModelSwitch { readonly from: string; readonly to: string; readonly why: ModelSwitchWhy }

/** The model names this edition offers for Codex (shared/foundation/edition.json agents.codex.models). */
export interface CodexModels { readonly chat: string; readonly small: string; readonly picture: string; readonly choices: Readonly<Record<string, string>> }

/** A turn's models: the ones to try in order, and whether moving down is allowed (nothing was chosen). */
export interface CodexModelPlan { readonly models: readonly string[]; readonly implied: boolean }

/**
 * The models a turn tries. A model of this edition's table named by the caller (the settings, a small call) is the only one. Anything
 * else (empty: nothing chosen; a Claude alias or a name from an older setting; the follow choice) means "nothing was chosen": the way
 * down, without the models skipped for now (all of them skipped: the last one is still tried, so she is never mute for a table).
 * A small call (`role` small) that names no model of the table runs the edition's small model, and never moves.
 */
export function codexModelPlan(requested: string, models: CodexModels | null, skipped: (model: string) => boolean = () => false, role: 'chat' | 'small' = 'chat', planType: string | null = null): CodexModelPlan {
  const wanted = String(requested ?? '').trim();
  if (!models) return { models: [wanted || CODEX_CHAT_FALLBACK[0]!], implied: false };
  const known = new Set([models.chat, models.small, models.picture, ...Object.keys(models.choices)]);
  if (known.has(wanted)) return { models: [wanted], implied: false };
  if (role === 'small') return { models: [models.small], implied: false };
  const way = CODEX_CHAT_FALLBACK.filter(model => known.has(model));
  // An account that can only use the smallest model starts there: no Sol and Terra tried (and skipped for hours) for nothing. The plan changing (it is read again each turn) puts the usual way back.
  if (planType !== null && CODEX_LUNA_ONLY_PLANS.has(planType) && way.length) return { models: [way[way.length - 1]!], implied: true };
  const open = way.filter(model => !skipped(model));
  return { models: open.length ? open : [way[way.length - 1] ?? models.chat], implied: true };
}

/** Remembers which models failed so, until when, and the one the app last told the user about. */
export class CodexModelMemory {
  private readonly until = new Map<string, number>();
  private told: string | null = null;
  private owed: string | null = null;
  private switched: CodexModelSwitch | null = null;
  /** Why the last move down happened (a plan that can only use the smallest model starts there: unavailable). */
  private why: ModelSwitchWhy = 'unavailable';
  constructor(private readonly now: () => number = Date.now) {}

  skipped(model: string): boolean { return (this.until.get(model) ?? 0) > this.now(); }

  /** A turn on `model` failed with `kind`; true when the next model may take over. */
  failed(model: string, kind: ChatFailureKind): boolean {
    if (!CODEX_FALLBACK_KINDS.has(kind)) return false;
    this.until.set(model, this.now() + (CODEX_SKIP_MS[kind] ?? 600_000));
    this.why = SWITCH_WHY[kind] ?? 'unavailable';
    return true;
  }

  /** An implied turn answered on `model` (`first`: the model the way down starts with). The app owes one line when it changed. */
  answered(model: string, first: string): void {
    const before = this.told ?? first;
    if (model !== before) {
      this.owed = model;
      const rank = (name: string) => { const at = CODEX_CHAT_FALLBACK.indexOf(name); return at < 0 ? CODEX_CHAT_FALLBACK.length : at; };
      this.switched = { from: before, to: model, why: rank(model) < rank(before) ? 'back' : this.why };
    }
    this.told = model;
  }

  /** The model to tell the user about, once. */
  takeNotice(): string | null { const owed = this.owed; this.owed = null; return owed; }

  /** The change to report to the experience journal, once (the block reports it as soon as the turn answered: slot.ts). */
  takeSwitch(): CodexModelSwitch | null { const switched = this.switched; this.switched = null; return switched; }
}
