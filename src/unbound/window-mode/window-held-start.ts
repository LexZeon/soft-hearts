/**
 * Her action that took her body but has not started (docs/claude/2026-12-20-one-wrist-one-owner.md 「起手被按住」; the trial of 2026-12-21):
 * while she listens (T-790) her action's clock stands, so a wave can sit just after its start for seconds after her reply. Its first frame is
 * written, so it counted as hers to finish, and a newer reply or 新对话 let the old greeting wave seconds later. A clip held AND still at its
 * start goes back to the newer reply, a stop or a new conversation, from where it is drawn. One that runs, or is further on, is finished.
 */
export interface HeldStartPlayer {
  getState(): { active: boolean; id: string | null; elapsedMs: number; durationMs: number };
  cancel(): void;
}

/**
 * "Still at its start" (the clip's own time): her hand is not up yet. The greeting's arm rises over its first 0.9 s; a clock that listening
 * stops has run about 0.4 s by then (measured 2026-12-21). Never more than a quarter of the clip, so a short one is not taken back half done.
 */
export const HELD_START_MS = 600;

export class HeldStart {
  private begun: { id: string; turn: string; scope: string } | null = null;

  /** The player took the clip of an action naming its reply. */
  began(id: string, turn: string | undefined, scope: string): void { this.begun = turn ? { id, turn, scope } : null; }

  /**
   * Older replies' actions are being withdrawn (`spare`: the reply that stays; null: none does). `held`: listening holds her action's clock
   * now. Returns the cue's id when it is taken back (the caller answers a receipt still waiting for its first frame), else null.
   */
  takeBack(spare: string | null, scope: string, player: HeldStartPlayer, held: boolean): string | null {
    const begun = this.begun;
    if (!begun || !held || (spare !== null && begun.turn === spare && begun.scope === scope)) return null;
    const state = player.getState();
    if (!state.active || state.id !== begun.id || state.elapsedMs >= Math.min(HELD_START_MS, state.durationMs / 4)) return null;
    this.begun = null;
    return begun.id;
  }
}
