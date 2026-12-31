// The one-off reminders on the user's page (docs/claude/2026-12-30-notes-things.md): the ones waiting, listed beside the repeating ones,
// with a stop and a way back. A stop is what a "不用提醒了" in chat does (the store's cancel, then the host is told); the same one noted
// under two characters is one row. The repeating ones' occurrences (their own rows) and her alarms are not listed here.
import type { ReminderStore, StoredReminder } from './reminder-store';
import type { RepeatReminders } from './reminder-repeats';

export interface OnceRow { readonly id: string; readonly at: number; readonly what: string }
export type OnceAnswer = 'stopped' | 'back' | 'past' | 'gone';

export class OnceReminders {
  /** The ones stopped together by one row's button (this session): brought back together. */
  private readonly groups = new Map<string, string[]>();
  constructor(private readonly store: () => ReminderStore | undefined, private readonly cancelled: (characterId: string, id: string) => void,
    private readonly repeats: () => RepeatReminders | undefined) {}

  private waiting(): StoredReminder[] {
    const store = this.store();
    if (!store) return [];
    const rules = new Set(this.repeats()?.all().map(rule => rule.id) ?? []);
    return store.theUsers().filter(item => !item.again && !(item.of && rules.has(item.of.rule)));
  }

  list(): OnceRow[] {
    const seen = new Set<string>(), rows: OnceRow[] = [];
    for (const item of this.waiting().sort((a, b) => a.dueAt - b.dueAt)) {
      if (seen.has(item.id)) continue;
      for (const id of this.store()!.alike(item.id)) seen.add(id);
      rows.push({ id: item.id, at: item.dueAt, what: item.what });
    }
    return rows;
  }

  stop(id: string, now: number): OnceAnswer {
    const store = this.store();
    if (!store || !this.waiting().some(item => item.id === id)) return 'gone';
    const ids = [id, ...store.alike(id)];
    let stopped = false;
    for (const one of ids) {
      const item = store.cancel('', one, now);
      if (item) { stopped = true; this.cancelled(item.characterId, item.id); }
    }
    if (stopped) this.groups.set(id, ids);
    return stopped ? 'stopped' : 'gone';
  }

  /** Never says it is back when its time has gone by: nothing is put back then. */
  restore(id: string, now: number): OnceAnswer {
    const store = this.store();
    const items = (this.groups.get(id) ?? [id]).map(one => store?.find(one)).filter((item): item is StoredReminder => !!item);
    if (!store || !items.length || items.every(item => item.state === 'fired' || item.state === 'missed')) return 'gone';
    if (items.every(item => item.dueAt <= now)) return 'past';
    for (const item of items) if (item.state === 'cancelled') store.restore('', item.id, now);
    return 'back';
  }
}
