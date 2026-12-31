// A message whose reply never came is handed back to the box and sent again (docs/claude/2026-12-26-reminders.md): "十分钟后提醒我喝水" would then
// be noted twice, a few minutes apart. What a turn noted is kept, by its words, until her reply to it is complete; the same words again before that
// replace it. Memory only.
import type { ReminderStore } from './reminder-store';

const KEEP = 8;

export class SentAgain {
  private readonly unanswered = new Map<string, readonly string[]>();
  private latest = '';

  constructor(private readonly reminders: () => ReminderStore | undefined, private readonly now: () => number) {}

  /** `read` the typed message `text`; what an unanswered turn with the same words noted goes first. */
  turn(text: unknown, read: () => string): string {
    const reminders = this.reminders(), key = typeof text === 'string' ? text.replace(/\s+/gu, '') : '';
    this.latest = key;
    if (!reminders || !key) return read();
    const now = this.now(), gone = (this.unanswered.get(key) ?? []).filter(id => reminders.theUsers().some(item => item.id === id && item.dueAt > now) && !!reminders.cancel('', id, now));
    const before = new Set(reminders.theUsers().map(item => item.id));
    const line = read();
    const noted = reminders.theUsers().filter(item => !before.has(item.id)).map(item => item.id);
    // Read otherwise this time (the hour has turned): what was noted stays.
    if (!noted.length) for (const id of gone) reminders.restore('', id, now);
    this.unanswered.delete(key);
    const kept = noted.length ? noted : gone;
    if (kept.length) this.unanswered.set(key, kept);
    for (const old of this.unanswered.keys()) { if (this.unanswered.size <= KEEP) break; this.unanswered.delete(old); }
    return line;
  }

  /** Her reply to the latest message is complete. */
  answered(): void { this.unanswered.delete(this.latest); }
}
