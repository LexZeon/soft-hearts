/**
 * I-306 (docs/claude/2026-12-22-mood-together.md): your click or pull eases her boredom a little. Each new merged touch counts once (a click
 * when it begins, a pull when it ends), and one hour gives at most `perHour` points, so tapping all afternoon is a few small eases. Only B:
 * not a full interaction (longing, the interaction clock and familiarity stay). Pure, memory only.
 */
export const TOUCH_BOREDOM_EASE = Object.freeze({ each: 3, perHour: 20 });
const HOUR = 3_600_000, KEPT = 64;

export class TouchBoredomEase {
  private readonly given = new Map<string, { at: number; amount: number }[]>();
  private readonly counted: string[] = [];

  /** The B points this touch eases (0: this episode was counted, or the hour is full). */
  take(characterId: string, episodeId: string, now: number): number {
    if (this.counted.includes(episodeId)) return 0;
    this.counted.push(episodeId);
    if (this.counted.length > KEPT) this.counted.shift();
    const hour = (this.given.get(characterId) ?? []).filter(row => now - row.at < HOUR && now >= row.at);
    const amount = Math.max(0, Math.min(TOUCH_BOREDOM_EASE.each, TOUCH_BOREDOM_EASE.perHour - hour.reduce((sum, row) => sum + row.amount, 0)));
    if (amount > 0) hour.push({ at: now, amount });
    this.given.set(characterId, hour);
    return amount;
  }

  clockMoved(by: number): void { for (const rows of this.given.values()) for (const row of rows) row.at += by; }

  /** What the last hour's touches took off: whether she answers a touch reads her boredom without it (touching her must not make her say less, R48). */
  eased(characterId: string, now: number): number {
    return (this.given.get(characterId) ?? []).reduce((sum, row) => now - row.at < HOUR && now >= row.at ? sum + row.amount : sum, 0);
  }
}
