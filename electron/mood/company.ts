/**
 * I-306 「被你碰、陪着你，她心里记得」 (docs/claude/2026-12-22-mood-together.md): what keeps her company that her mood did not count yet.
 *  - A watch of 20 minutes or more that ended is a moment ('watched').
 *  - Her own things, once she has been at one for a few minutes, give a little back.
 *  - She sits beside you at her own thing (I-309: she wrote `beside` herself). While she does she is not left alone: her boredom ebbs. When it was quiet as
 *    well, ten real minutes without a word from either of you, and something saying you were there, that is a moment ('quiet-together') and missing you eases. It is counted
 *    by what happened, never by something agreed.
 *  - Her small window flung about startles her, and she looks at you.
 * Owned by MoodHost (one-second tick). Memory only; every write goes through MoodMoments (cooldown, count per day, narrowing).
 */
import { FlingDetector } from '../../shared/behaviors/touch-response/fling';
import type { BesideView } from '../../shared/mood';
import type { MoodMomentKind } from '../../shared/foundation/mood-moments';
import { moveTimes } from '../../shared/foundation/mood-clock';

export interface CompanyNow { watching: boolean }
/**
 * Nothing says the user is at the computer: away, or not known (「知道你是不是在忙」 off and no recent interaction) with the local camera
 * seeing nobody. Time like that is not time together.
 */
export const notThere = (presence: string | undefined, cameraSeesSomebody: boolean): boolean =>
  presence === 'away' || ((presence === undefined || presence === 'unknown') && !cameraSeesSomebody);
export const COMPANY_KNOBS = Object.freeze({
  watchedMs: 20 * 60_000,
  /** A watch off for less than this is the same watch (her window hidden for a moment pauses it). */
  watchGapMs: 3 * 60_000,
  ownThingMs: 3 * 60_000,
  // 用户可能怎么说：她陪我坐了半天，心里一点感觉都没有 / 才坐下就说陪了好久
  // 怎么调：quietMs 是她坐在旁边、你们谁都没说话满多久，心里才算「安静待在一起」一回。
  quietMs: 10 * 60_000,
  // 用户可能怎么说：我让她陪着，她还是越来越无聊 / 一坐下就不无聊了，太快
  // 怎么调：她坐在你旁边时，每分钟退掉多少无聊。
  boredomEases: 2,
  /** How often what was said last is looked up in the archive (once it is long enough ago by everything else). */
  wordsEveryMs: 10_000,
});
type Kind = Exclude<MoodMomentKind, 'tailless'>;
const OWN_THINGS: Readonly<Record<string, Kind>> = { humming: 'own-humming', daydream: 'own-daydream', thinking: 'own-thinking' };

/** What is going on now, from the source the senses have (electron/wiring/senses-listen-wiring.ts). */
export const companyNow = (ports: { watching(): boolean }) => (): CompanyNow => ({ watching: ports.watching() === true });

/** When the last of these chat lines was said, either way; null without one. */
export const lastWordAt = (lines: readonly { readonly createdAt: number }[]): number | null => lines.reduce<number | null>((last, line) => Math.max(last ?? 0, line.createdAt), null);

export class MoodCompany {
  private source: (() => CompanyNow | null) | null = null;
  private watch: { characterId: string; since: number; lastAt: number } | null = null;
  private own: { characterId: string; since: number; seenAt: number; counted: boolean } | null = null;
  constructor(private readonly note: (kind: Kind, characterId: string) => unknown) {}

  from(source: () => CompanyNow | null): void { this.source = source; }
  /** The computer's clock was moved (mood-clock.ts); her own life's `since` and her sitting beside you move by as much (her-life/host.ts, said-words/host.ts). */
  clockMoved(by: number): void { moveTimes(by, this.watch, 'since', 'lastAt'); moveTimes(by, this.own, 'since', 'seenAt'); moveTimes(by, this.broken, 'at', 'lookedUp'); }
  private sitting: (characterId: string) => BesideView | null = () => null;
  private up: (characterId: string) => void = () => {};
  private last = '';
  /** I-309 (electron/wiring/said-words-wiring.ts besideNow, besideOver): she sits beside you, since when; and it is over. */
  besideFrom(source: (characterId: string) => BesideView | null, up?: (characterId: string) => void): void { this.sitting = source; if (up) this.up = up; }
  besideNow(characterId: string): BesideView | null { try { return this.sitting(characterId); } catch { return null; } }
  /** Another character is there now, she fell asleep, or she herself took up something else: she is not sitting there any more. What she keeps of your words stays. */
  getsUp(characterId: string): void { try { this.up(characterId); } catch { /* she sits a while longer */ } }

  private absent: () => boolean = () => false;
  /** Nothing says you are at the computer (notThere). Without a source you are taken to be there. */
  awayFrom(source: () => boolean): void { this.absent = source; }
  /**
   * Asked on the tick only, and read from here: the app's answer (userActivity.presence) reads her mood, and her mood reads this while it is worked out. Asking
   * from there called itself without end once she sat down, and every level catches its errors: the main process stopped answering.
   */
  private gone = false;
  private away(): boolean { try { return this.absent() === true; } catch { return false; } }
  private words: (characterId: string) => number | null = () => null;
  /** When a word last passed between you two by the chat archive: hers too, also the ones she said on her own. */
  wordsFrom(source: (characterId: string) => number | null): void { this.words = source; }
  /** The last moment that was not "beside you, and quiet": a word, or you were not there. */
  private broken = { characterId: '', at: 0, lookedUp: 0 };
  /** A word passed between you two. */
  spoke(characterId: string, at: number): void {
    if (this.broken.characterId !== characterId) this.broken = { characterId, at, lookedUp: 0 };
    else if (at > this.broken.at) this.broken.at = at;
  }
  /** She sits there, and you do too: she is not left alone, and what boredom there was ebbs. */
  eased<T extends { readonly perMinute: number }>(characterId: string, boredom: T): T { return this.besideNow(characterId) !== null && !this.gone ? { ...boredom, perMinute: -COMPANY_KNOBS.boredomEases } : boredom; }
  private quietTogether(characterId: string, at: number): boolean {
    const beside = this.besideNow(characterId);
    if (!beside) return false;
    if (this.gone) { this.spoke(characterId, at); return false; }
    if (this.broken.characterId !== characterId) this.spoke(characterId, beside.since);
    const long = () => at - Math.max(beside.since, this.broken.at) >= COMPANY_KNOBS.quietMs;
    if (!long() || at - this.broken.lookedUp < COMPANY_KNOBS.wordsEveryMs) return false;
    this.broken.lookedUp = at;
    try { const said = this.words(characterId); if (said !== null && said <= at) this.spoke(characterId, said); } catch { return false; } // the chat cannot be read now: nothing is claimed
    return long();
  }

  /** `life`: what she is doing of her own (the her-life view), or null. `asleep`: she sleeps. */
  tick(characterId: string, at: number, life: { activity: string; since: number } | null | undefined, asleep = false): void {
    if (this.last && this.last !== characterId) { this.getsUp(this.last); this.getsUp(characterId); } // the newcomer starts on her feet too: her words may have been kept while she stood by as a guest
    this.last = characterId;
    if (asleep && this.besideNow(characterId)) this.getsUp(characterId);
    this.gone = this.besideNow(characterId) !== null && this.away();
    let watching = false;
    try { watching = this.source?.()?.watching === true; } catch { /* Not known: not watching. */ }
    let watch = this.watch;
    if (watch && (watch.characterId !== characterId || at - watch.lastAt > COMPANY_KNOBS.watchGapMs)) {
      if (watch.characterId === characterId && watch.lastAt - watch.since >= COMPANY_KNOBS.watchedMs) this.note('watched', characterId);
      watch = this.watch = null;
    }
    if (watching) { if (watch) watch.lastAt = at; else this.watch = { characterId, since: at, lastAt: at }; }
    if (this.quietTogether(characterId, at)) this.note('quiet-together', characterId); // the moment's own cooldown spaces the next ones
    const kind = life ? OWN_THINGS[life.activity] : undefined;
    if (!life || !kind) { this.own = null; return; }
    if (this.own?.characterId !== characterId || this.own.since !== life.since) this.own = { characterId, since: life.since, seenAt: at, counted: false };
    else if (!this.own.counted && at - this.own.seenAt >= COMPANY_KNOBS.ownThingMs) { this.own.counted = true; this.note(kind, characterId); }
  }
}

interface Shakeable { moments: { note(kind: 'shaken'): boolean }; glanceAttention(): boolean }
/** The drag's cursor, watched for a fling (electron/wiring/stage-wiring.ts). The gate allows one per 10 minutes. */
export function flingWatch(mood: () => Shakeable | null | undefined, clock: () => number = Date.now) {
  const detector = new FlingDetector();
  return (operation: string, cursor: { x: number; y: number }): void => {
    if (operation !== 'move' || !detector.see(cursor.x, cursor.y, clock())) return;
    try { const host = mood(); if (host?.moments.note('shaken')) host.glanceAttention(); } catch { /* Dragging her never fails over it. */ }
  };
}
