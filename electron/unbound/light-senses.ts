/**
 * What the light near her shows (docs/claude/2026-12-30-fullscreen-call.md): the host's senses, plus the computer's sound as every other
 * page judges it (shared/senses): switched on it is lit, and when none of it comes in the legend says so. It hears the same broadcasts.
 */
import { soundLost, whatIsOn, type WhatIsOnFacts } from '../../shared/senses';
import { NO_SENSES, parseSenses, sameSenses, type UnboundSenses } from '../../shared/unbound/senses';

export class UnboundLightSenses {
  private base: UnboundSenses | null = null;
  private facts: WhatIsOnFacts = { runtime: null };
  private shown: UnboundSenses | null = null;
  /** As it is now (null: nothing was ever said). */
  get now(): UnboundSenses | null { return this.shown; }
  /** The host's word on the four senses. True: what is shown changed. */
  set(next: unknown): boolean {
    const value = parseSenses(next);
    if (!value) return false;
    this.base = value;
    return this.compose();
  }
  /** Every broadcast; only the two about the computer's sound are read. True: what is shown changed. */
  heard(channel: string, value: unknown): boolean {
    if (!value || typeof value !== 'object') return false;
    if (channel === 'desk:audio-capture-state') this.facts = { ...this.facts, capture: value as WhatIsOnFacts['capture'] };
    else if (channel === 'desk:audio-reading-view') this.facts = { ...this.facts, view: value as WhatIsOnFacts['view'] };
    else return false;
    return this.compose();
  }
  private compose(): boolean {
    const on = whatIsOn(this.facts).includes('systemAudio');
    if (!this.base && !on && !this.shown) return false;
    const base = this.base ?? NO_SENSES;
    const next: UnboundSenses = { ...base, audio: base.audio || on, ...(soundLost(this.facts) ? { audioLost: true as const } : {}) };
    if (sameSenses(next, this.shown)) return false;
    this.shown = next;
    return true;
  }
}
