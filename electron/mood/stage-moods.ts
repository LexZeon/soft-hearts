/**
 * I-209 step 2: a live mood for every character on the
 * full-screen stage, not only the active one. The active one keeps MoodHost's own view (get(), the one-second tick, the windows); each
 * other one on stage has her own profile moved on every tick as online (she is there with you), so a turn of hers reads her mood now
 * (MoodHost.chatContext({ characterId })) and an event for her lands on a mood that kept time.
 *
 * Her view names the context it was made in, as the active one's does (shared/mood/mood-context.ts; review of DeepSeek c614): her own token,
 * made when she comes on stage and gone when she leaves, her conversation, and a revision. Without them her page took no view of hers at all
 * (src/mood/mood-view-lifetime.ts): her face did not follow her mood and no touch on her began. A touch in progress ends with its context
 * (stage-touch.ts), and when she leaves (`onLeft`).
 *
 * Who is on stage comes from the brain's turn owners (CompanionService.stage, fed by step 1's presence). Nobody shows these views yet:
 * `onView` is the seam for step 3's per-character UI (her own bubble, her own panel). With nobody else on stage nothing here runs.
 */
import { randomUUID } from 'node:crypto';
import type { MoodParameters } from '../../shared/foundation/mood';
import type { MoodContext } from '../../shared/mood/mood-context';
import type { LiveMood } from './mood';

/** The live mood of someone on stage as her own page reads it: with its context and revision (absent: she is not on stage). */
export type StageMoodView = LiveMood & Partial<MoodContext> & { characterId: string; revision?: number; snacks?: false };

/** What StageMoods needs of MoodHost. */
export interface StageMoodHost {
  readonly activeCharacterId: string;
  liveOf(characterId: string, advance?: { online: boolean }): LiveMood | null;
  /** The context `token` names for her now, at a revision later than every view made before. */
  stampOf(characterId: string, token: string): MoodContext & { revision: number };
  ensure(characterId: string, value?: MoodParameters): void;
  setStageSource(source: (characterId: string) => boolean): void;
}

/** A tick further apart than this (a suspended app, a long pause) moves her on as offline, as MoodHost.refresh does for the active one. */
export const STAGE_MOOD_ONLINE_GAP_MS = 5_000;

export class StageMoods {
  private present: string[] = [];
  private readonly lastTick = new Map<string, number>();
  /** Her mood token on this stay on stage. */
  private readonly tokens = new Map<string, string>();
  private readonly listeners = new Set<(view: StageMoodView) => void>();
  private readonly leftListeners = new Set<(characterId: string) => void>();
  private templateFor: (characterId: string) => MoodParameters | undefined = () => undefined;

  constructor(private readonly host: StageMoodHost, private readonly clock: () => number = Date.now) {
    host.setStageSource(id => this.present.includes(id));
  }

  /** Her card's mood template, for a character who comes on stage without a profile (the wiring reads the card store). */
  setTemplateSource(source: (characterId: string) => MoodParameters | undefined): void { this.templateFor = source; }

  /** Who is on stage besides the active one now (in the order they came). */
  set(ids: readonly string[]): void {
    const next = [...new Set(ids)].filter(id => id && id !== this.host.activeCharacterId);
    for (const id of next) if (!this.present.includes(id)) {
      let template: MoodParameters | undefined;
      try { template = this.templateFor(id); } catch { template = undefined; }
      try { this.host.ensure(id, template); } catch { /* she simply has no live mood yet */ }
      this.tokens.set(id, randomUUID());
    }
    const left = this.present.filter(id => !next.includes(id));
    for (const id of left) { this.lastTick.delete(id); this.tokens.delete(id); }
    this.present = next;
    for (const id of left) for (const listener of [...this.leftListeners]) { try { listener(id); } catch { /* leaving is never blocked */ } }
  }

  ids(): string[] { return [...this.present]; }

  /** The one-second tick (after MoodHost.tick): each one on stage moves on, online when the last tick was recent; listeners hear her view. */
  tick(): void {
    const now = this.clock();
    for (const id of this.present) {
      if (id === this.host.activeCharacterId) continue; // became the active one: MoodHost keeps her time now
      const last = this.lastTick.get(id);
      const online = last !== undefined && now - last >= 0 && now - last <= STAGE_MOOD_ONLINE_GAP_MS;
      this.lastTick.set(id, now);
      let view: StageMoodView | null = null;
      try { view = this.stamped(this.host.liveOf(id, { online })); } catch { view = null; }
      if (view) for (const listener of [...this.listeners]) { try { listener(view); } catch { /* a view never stops her time */ } }
    }
  }

  /** Her live mood now (the active one's too), or null. */
  view(characterId: string): StageMoodView | null {
    try { return this.stamped(this.host.liveOf(characterId)); } catch { return null; }
  }
  /** The active one's view already names its context. */
  private stamped(view: LiveMood | null): StageMoodView | null {
    const token = view && this.tokens.get(view.characterId);
    return view && token && view.characterId !== this.host.activeCharacterId ? { ...view, ...this.host.stampOf(view.characterId, token), snacks: false } : view;
  }

  /** Step 3's seam: each tick's view of everyone on stage besides the active one. */
  onView(listener: (view: StageMoodView) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  /** Told when someone left the stage (or became the active one). */
  onLeft(listener: (characterId: string) => void): () => void {
    this.leftListeners.add(listener);
    return () => { this.leftListeners.delete(listener); };
  }
}
