// A store that holds in memory what one of its files says, and writes the whole file from there. To take one character's part out of
// that file (deleting her) or put it back (found in the recycle bin), the change has to run inside the store's own write queue and the
// store's memory has to follow, or its next save writes her back (electron/memory/recycle/character-files.ts). No I/O here.

export interface HeldFile {
  /** Runs `run` (which reads and rewrites the file) as one step of the store's write queue, after any change still waiting to be saved. */
  hold<T>(run: () => Promise<T>): Promise<T>;
  /** The file no longer has `key` (value undefined), or has `value` for it again: memory follows. Called inside `hold`. */
  held(key: string, value: unknown): void;
  /** She is being deleted: whatever is still being made for `key` is thrown away when it arrives. */
  leaving?(key: string): void;
}

/** One queue for a store that had none for this: `queued(run)` runs after everything queued before it. */
export function stepQueue(): <T>(run: () => Promise<T> | T) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T> | T): Promise<T> => {
    const result = tail.then(run, run);
    tail = result.catch(() => undefined);
    return result;
  };
}
