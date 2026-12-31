/**
 * One ipcRenderer listener per channel for the whole page, however many places subscribe (2026-12-22, docs/claude/2026-12-22-control-window-leftovers.md).
 * Each panel that shows the current character (cards, the 「最近删除的」 boxes, the day page...) subscribes to `desk:characters` once; with one
 * listener per subscriber there were 11 and Node warned of a leak. A subscriber still gets its own stop function, and the channel's listener
 * goes when the last one stops.
 */
export interface SubscribeTarget {
  on(channel: string, listener: (event: unknown, value: unknown) => void): unknown;
  removeListener(channel: string, listener: (event: unknown, value: unknown) => void): unknown;
}

export function createSubscriber(target: SubscribeTarget) {
  const channels = new Map<string, { callbacks: Set<(value: unknown) => void>; fan: (event: unknown, value: unknown) => void }>();
  return function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
    let entry = channels.get(channel);
    if (!entry) {
      const callbacks = new Set<(value: unknown) => void>();
      const fan = (_event: unknown, value: unknown) => { for (const each of [...callbacks]) each(value); };
      entry = { callbacks, fan };
      channels.set(channel, entry);
      target.on(channel, fan);
    }
    const { callbacks, fan } = entry;
    const own = (value: unknown) => callback(value as T);
    callbacks.add(own);
    return () => {
      // A second call, or one kept from before the channel emptied, must not take the listener of those who came later.
      if (!callbacks.delete(own) || callbacks.size) return;
      channels.delete(channel);
      target.removeListener(channel, fan);
    };
  };
}
