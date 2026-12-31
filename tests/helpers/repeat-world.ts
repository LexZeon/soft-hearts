// Real reminder stores and the real host's chat turn, with a disk that can stop taking writes (I-317).
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../electron/foundation/atomic-file';
import { AlarmStore, MomentHost, RepeatReminders, type MomentHostPorts } from '../../electron/initiative';

export const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
export const when = (ms: number) => { const d = new Date(ms); return `${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

export async function world(t: import('node:test').TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-repeat-world-'));
  let store!: AlarmStore, repeats!: RepeatReminders, host!: MomentHost, ids = 0;
  const lose = { items: false, rules: false }, deleted = new Set<string>();
  const writer = (which: 'items' | 'rules'): AtomicFileWriter => async (file, data) => { if (!lose[which]) await atomicWriteFile(file, data as string); };
  const w = {
    dir, now: at(28, 7), lose, deleted, who: 'gene',
    get store() { return store; }, get repeats() { return repeats; }, get host() { return host; },
    async boot() {
      store = new AlarmStore(() => path.join(dir, 'reminders.json'), writer('items'), undefined, () => `i${++ids}`);
      repeats = new RepeatReminders(() => path.join(dir, 'reminder-repeats.json'), () => store, writer('rules'), undefined, () => `r${++ids}`, id => !deleted.has(id));
      await store.load(); await repeats.load();
      host = new MomentHost({ clock: () => w.now, characterId: () => w.who, reminders: store, repeats, call: () => false, journal: () => {}, cancelled: () => {}, noted: () => {} } as Partial<MomentHostPorts> as MomentHostPorts);
    },
    async flush() { await store.flush(); await repeats.flush(); },
    async restart() { await w.flush(); await w.boot(); },
    /** A rule as the app puts one in: every day, unless days are given. */
    daily: (what: string, hour: number, days: readonly number[] = [0, 1, 2, 3, 4, 5, 6]) => repeats.add('gene', { days, hour, minute: 0, what, guessed: false, startTomorrow: false }, w.now),
    id: (what: string) => repeats.all().find(rule => rule.what === what)!.id,
    /** The one-second clock until nothing more is due: what she says now. */
    speak(): string[] {
      const out: string[] = [];
      for (let i = 0; i < 6; i++) { repeats.tick(w.now); const { item } = store.due('x', w.now); if (!item) break; store.fired(item.id, w.now); out.push(item.what); }
      repeats.tick(w.now);
      return out;
    },
    rules: () => repeats.all().map(rule => rule.what),
    waiting: () => store.theUsers().map(item => `${when(item.dueAt)} ${item.what}`),
  };
  t.after(async () => { await w.flush(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  await w.boot();
  return w;
}
