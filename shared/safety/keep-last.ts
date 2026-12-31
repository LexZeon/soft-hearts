/** A list of messages keeps its last `most`; one that still waits for something (`waits`, electron/safety/asks-first.ts `keeps`: one rule for every list that knows of messages) is not pushed out by the ones after it. */
export function keepLast(list: { readonly size: number; keys(): Iterable<string>; delete(id: string): unknown }, most: number, waits: (id: string) => boolean = () => false): void {
  if (list.size <= most) return;
  const all = [...list.keys()], newest = all.pop();
  for (const id of all) if (id !== newest && !waits(id)) { list.delete(id); if (list.size <= most) return; }
}
