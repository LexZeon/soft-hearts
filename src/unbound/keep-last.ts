/** A record kept for tests and diagnostics on a page that stays open for days: the newest `KEPT` entries, in place. */
export const KEPT = 64;
export function keepLast<T>(list: T[], entry: T): void {
  list.push(entry);
  if (list.length > KEPT) list.splice(0, list.length - KEPT);
}
