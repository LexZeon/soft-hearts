/**
 * Her action's clip on its way when its cue's life runs out (DeepSeek c608 2.2, one wrist, one owner third round): the host stops waiting for
 * the stage's answer when the cue expires (HER_ACTION_CUE_MS) and records "no answer"; a stage that only noticed when the slow load came back
 * answered nobody. While asking for and loading the clip, an action is watched here; a little before its life ends it is given up and
 * answered busy (`timeout`) once, so the host hears why, and the load coming back later finds it spent and starts nothing.
 * Pure: the caller ticks it with its clock every frame.
 */

/** Given up this long before the cue's life ends (the answer still has to reach the host before its own timer). */
export const ACTION_LIFE_MARGIN_MS = 250;

export class ActionLife {
  private readonly watched = new Map<string, { expiresAt: number; spend(): void }>();

  /** Watch one action while its clip is on its way; returns the unwatch (call it when the clip came back or the run ended). */
  watch(cueId: string, expiresAt: number, spend: () => void): () => void {
    const entry = { expiresAt, spend };
    this.watched.set(cueId, entry);
    return () => { if (this.watched.get(cueId) === entry) this.watched.delete(cueId); };
  }

  /** Each frame: an action whose life is (nearly) over is spent, once. */
  tick(now: number): void {
    for (const [cueId, entry] of [...this.watched]) {
      if (now < entry.expiresAt - ACTION_LIFE_MARGIN_MS) continue;
      this.watched.delete(cueId);
      entry.spend();
    }
  }

  get size(): number { return this.watched.size; }
}
