// Finding her back adds her reminders to what she has by then (character-files.ts addingPort). What the two files must still agree on afterwards:
// a daily one asked again while hers were in the bin gives way to the one she had, and with it its waiting time (nothing would stop or move it
// otherwise); what the user skipped, on either of the two, stays skipped. When in doubt a reminder rings once more, never not at all.
// No Electron import.
import { sameData } from './safe-steps';

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
/** Two rows of one file that are the same reminder: the same id, or what `fields` say of them. */
const alike = (fields: readonly string[]) => (kept: unknown, there: unknown): boolean => isRow(kept) && isRow(there)
  && (kept.id === there.id || fields.every(name => sameData(kept[name], there[name])));
export const sameReminder = alike(['what', 'dueAt', 'state']);
export const sameRepeat = alike(['what', 'hour', 'minute', 'days']);

const list = (value: unknown): string[] => Array.isArray(value) ? value.filter((day): day is string => typeof day === 'string') : [];
/** The kept rule is there: the same one, with every day of it the user had skipped. */
export const repeatIsBack = (kept: unknown, there: unknown): boolean => sameRepeat(kept, there) && list((kept as Row).skips).every(day => list((there as Row).skips).includes(day));

const dayKey = (at: unknown): string => { const d = new Date(Number(at)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const text = (value: unknown): string => typeof value === 'string' ? value : '';

/**
 * Both files as they will be written, changed in place. `gaveWay`: her rules that were there and were replaced by a kept one; `keptIds`: the ids
 * of the kept single times. `items` are reminders.json's rows, `rules` reminder-repeats.json's.
 */
export function settleReminders(items: unknown[], rules: unknown[], gaveWay: readonly unknown[], keptIds: ReadonlySet<unknown>): void {
  for (const gone of gaveWay.filter(isRow)) {
    const rule = rules.find(there => isRow(there) && there.characterId === gone.characterId && sameRepeat(there, gone)) as Row | undefined;
    if (!rule) continue;
    const skips = [...new Set([...list(rule.skips), ...list(gone.skips)])].sort().slice(-10);
    if (skips.length) rule.skips = skips;
    if (text(gone.done) > text(rule.done)) rule.done = gone.done; // said, or "not today"
    if (text(gone.start) < text(rule.start)) rule.start = gone.start;
    const orphan = items.findIndex(item => isRow(item) && item.id === gone.itemId && item.state === 'due' && item.id !== rule.itemId && !keptIds.has(item.id));
    if (orphan >= 0) items.splice(orphan, 1); // the rule puts its own next one in
    passOver(items, rule);
  }
  // Kept under another character too: that one went on standing while she was away, so hers stands as it does now (a day skipped, or brought back).
  for (const rule of rules.filter(row => isRow(row) && keptIds.has(row.id)) as Row[]) {
    const living = rules.find(there => isRow(there) && there.characterId !== rule.characterId && !keptIds.has(there.id) && sameRepeat(there, rule)) as Row | undefined;
    if (!living) continue;
    const skips = list(living.skips);
    if (skips.length) rule.skips = [...skips]; else delete rule.skips;
    rule.done = living.done;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (isRow(item) && item.state === 'due' && isRow(item.of) && item.of.rule === rule.id && !skips.includes(text(item.of.day))) items.splice(i, 1); // moved then, and taken back since
    }
    passOver(items, rule);
  }
}

/** Its waiting one, on a day that is skipped or said already, is over. */
function passOver(items: unknown[], rule: Row): void {
  const waiting = items.find(item => isRow(item) && item.id === rule.itemId && item.state === 'due') as Row | undefined;
  if (waiting && (list(rule.skips).includes(dayKey(waiting.dueAt)) || dayKey(waiting.dueAt) <= text(rule.done))) Object.assign(waiting, { state: 'missed', endedAt: Date.now() });
}
