// How long one recycle-bin entry stays (docs/claude/2026-12-25-kept-memory.md). Shortening the days never cuts what is already in the bin
// (handbook 「关掉不等于删掉」): each shortening leaves a rule, "entries deleted up to `until` stay at least `days`", kept in settings.json
// beside the days. A rule goes by the time of deletion, so an entry carried inside a deleted character's entry keeps its date too.
// The list stays short: at most one rule for each number of days, and a rule goes once everything it covers has had its time.
// `old`: what an older build promised for its own entries (no `ruled`); it stretches only those (2026-12-26-codex-red-b.md).
// No Electron import.

export const DAY_MS = 86_400_000;
export interface KeptRule { days: number; until: number; old?: true }

/** Rules as settings.json holds them; anything that is not one is left out. */
export function keptRules(value: unknown, maxDays: number): KeptRule[] {
  return (Array.isArray(value) ? value : []).flatMap(rule => {
    const days = (rule as KeptRule)?.days, until = (rule as KeptRule)?.until;
    return Number.isInteger(days) && days >= 1 && days <= maxDays && Number.isSafeInteger(until) && until >= 0 ? [{ days, until, ...((rule as KeptRule).old === true ? { old: true as const } : {}) }] : [];
  });
}

/** The days an entry deleted at `deletedAt` stays: the setting, or longer when it was already in the bin before the setting was shortened. */
export function daysFor(rules: readonly KeptRule[], days: number, deletedAt: number, old = false): number {
  return rules.reduce((longest, rule) => (deletedAt <= rule.until && (old || !rule.old) && rule.days > longest ? rule.days : longest), days);
}

/** The rules after the days go `from` → `to` at `now`. `latest`: the newest deletion in the bin, which is after `now` when the clock was set back. */
export function rulesAfter(rules: readonly KeptRule[], from: number, to: number, now: number, latest = now): KeptRule[] {
  const all = to < from ? [...rules, { days: from, until: Math.max(now, latest) }] : [...rules];
  const live = all.filter(rule => rule.days > to && rule.until + rule.days * DAY_MS >= now).sort((a, b) => b.days - a.days || b.until - a.until);
  // Longest first: one that reaches no later than a longer (or equal) one already kept says nothing.
  return live.reduce<KeptRule[]>((kept, rule) => (kept.some(other => other.until >= rule.until && (!other.old || rule.old)) ? kept : [...kept, rule]), []);
}
