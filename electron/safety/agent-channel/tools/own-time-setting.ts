// I-247 step 2 她自己的时间 through the channel (docs/claude/2026-11-27-i247-step2-ledger-quota.md): set_setting her_own_time_quota and
// list_settings' read-only `ownTime`. Pure. Opening the quota or a bigger tier spends the user's Claude usage, so only that needs the
// user's words and the dialog (the catalog's consent "spending"); smaller or off is direct. Withdrawing one of her pieces is not open
// here: the user does it on the page.
import { OWN_TIME_QUOTAS, quotaRaises, type OwnTimeQuota, type OwnTimeView } from '../../../../shared/initiative';

export function ownTimeQuotaOf(value: unknown): OwnTimeQuota {
  return (OWN_TIME_QUOTAS as readonly unknown[]).includes(value) ? value as OwnTimeQuota : 'off';
}

/** Only a raise needs consent. Not knowing the value now counts as off, so any value but off then asks (never less careful). */
export function ownTimeQuotaNeedsConsent(shown: unknown, value: unknown): boolean {
  return quotaRaises(shown === null || shown === undefined ? 'off' : ownTimeQuotaOf(shown), ownTimeQuotaOf(value));
}

/** The newest pieces an agent sees: with twenty, and the user's dozen characters, the whole list was over the result limit. */
export const OWN_TIME_PIECES_LISTED = 10;
/** list_settings' `ownTime`: the quota, this week, and each piece by name, who started it, how it ended, her mark and its letters. */
export function ownTimeChannelView(view: OwnTimeView | null) {
  if (!view) return null;
  return {
    quota: view.quota, paused: view.paused, letters: view.scope.letters,
    week: { lettersLeft: view.week.remaining, lettersInAll: view.week.available, carried: view.week.carried, resetsAt: new Date(view.week.resetsAt).toISOString(), followsSubscription: view.week.source === 'subscription' },
    subscriptionUsed: view.subscription ? view.subscription.used : null,
    lastSkip: view.lastSkip?.reason ?? null,
    piecesInAll: view.rows.length,
    pieces: view.rows.slice(0, OWN_TIME_PIECES_LISTED).map(row => ({ at: new Date(row.at).toISOString(), kind: row.kind, name: row.name, by: row.by === 'you' ? 'user-asked' : row.special ? 'special-day' : 'her',
      status: row.status, ...(row.why ? { why: row.why } : {}), ...(row.disposition ? { mark: row.disposition } : {}), letters: row.letters, ...(row.estimated ? { estimated: true } : {}),
      ...(row.withdrawn ? { withdrawn: true } : {}) })),
    how: '额度用 set_setting 的 her_own_time_quota 改：打开和调大要用户原话，会弹窗；调小和关掉直接改。暂停、范围和收回某一件只能用户自己在控制窗口「她自己的时间」里点。',
  };
}
