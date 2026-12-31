/**
 * 「她知道你和别的角色聊过」 (I-312 第二步; shared/behaviors/knows-others/README.md): whether there is something she does not know yet, and that she was told.
 *
 * Told means: the sentence was in that turn (or in the prompt of her own opening) and her reply was done. A reply that never carried it (the user was low,
 * a phone call, the other one stood beside her) tells her nothing, so it is still told later. That is a time per character, in memory. Nothing is stored:
 * after a restart every whole reply and every opening of hers from before it counts as told (rather once too few than twice).
 *
 * It sees names, ids and times. There is no way from here to a word that was said: electron/memory/talk-times.ts hands out times only.
 */
import type { TalkTimes } from '../../memory';
import { KNOWS_OTHERS_KNOBS, othersFact, worthTelling, type FactLanguage } from '../../../shared/behaviors/knows-others';
import { wholeName } from '../../../shared/foundation/name-in-prompt';

export interface KnowsOthersPorts {
  /** The archive's own clock (turns are stamped with it). */
  clock(): number;
  on(): boolean;
  /** When the user switched it on again (null: never switched): nothing from before that. */
  from(): number | null;
  /** 「允许记录」: allowed now; since when (null: not known, always); and whether something was said while it was off. */
  recording(): { readonly allowed: boolean; readonly since: number | null; off(at: number, until: number): boolean };
  /** The user is low or in danger, or somebody here is not over it: no time for this (the same question wants-you asks). */
  givesWay(): boolean;
  /** The characters there are now, with the names they have now. */
  characters(): readonly { readonly id: string; readonly name: string }[];
  /** Who is on the full-screen stage now. */
  onStage(): readonly string[];
  times(since: number): ReadonlyMap<string, TalkTimes>;
}
export interface OthersTurn { readonly line: string; done(): void }
const NOTHING: OthersTurn = Object.freeze({ line: '', done: () => undefined });
/** A stretch may have begun before the last day. */
const LOOK_BACK_MS = 2 * KNOWS_OTHERS_KNOBS.oldMs;

interface Given { readonly id: string; readonly at: number; readonly line: string; /** Whom it was about. */ readonly of: readonly string[] }

export class KnowsOthersHost {
  /** Until when she has been told, of whom: "her id, the other one's id" → time. */
  private readonly told = new Map<string, number>();
  /** What she was given for the chance to speak that is open; and for the one that has just ended (the loop ends it first, then files her line). */
  private offered: Given | null = null;
  private ended: Given | null = null;
  private readonly started: number;
  constructor(private readonly ports: KnowsOthersPorts) { this.started = ports.clock(); }

  /** The user said something to her: the line for this turn, and `done` for when her reply has finished. `visitor`: it was not the user. */
  turn(id: string | null | undefined, visitor: boolean, language: FactLanguage): OthersTurn {
    if (!id || visitor) return NOTHING;
    const given = this.given(id, language);
    return given ? { line: given.line, done: () => this.keep(given) } : NOTHING;
  }
  /** She is about to speak first (never asked with someone else at the computer: inner-loop/context.ts forVisitor). */
  opening(id: string, language: FactLanguage): string {
    this.offered = this.given(id, language);
    return this.offered?.line ?? '';
  }
  /** That chance to speak is over, whatever came of it. */
  settled(): void { this.ended = this.offered; this.offered = null; }
  /** And her line was shown: she has been told. */
  spoke(id?: string): void { const given = this.ended; this.ended = null; if (given && (id === undefined || given.id === id)) this.keep(given); }
  /** Switched off: nothing of it stays. */
  drop(): void { this.told.clear(); this.offered = this.ended = null; }

  private keep(given: Given): void { if (this.ports.on()) for (const other of given.of) this.told.set(`${given.id} ${other}`, given.at); }
  private given(id: string, language: FactLanguage): Given | null {
    try {
      const { ports } = this, now = ports.clock();
      if (!ports.on() || ports.givesWay()) return null;
      const recording = ports.recording();
      if (!recording.allowed) return null;
      const from = Math.max(ports.from() ?? 0, recording.since ?? 0), all = ports.times(now - LOOK_BACK_MS), hers = all.get(id), beside = new Set(ports.onStage());
      const before = [...hers?.lines.filter(line => line.answer === 'whole' && !line.guest).map(line => line.at) ?? [], ...hers?.opened ?? []].filter(at => at <= this.started);
      const characters = ports.characters(), own = wholeName(characters.find(card => card.id === id)?.name), heard = new Set(hers?.heard.map(line => `${line.at} ${line.to}`));
      const others = characters.filter(card => card.id !== id && wholeName(card.name) !== own && !(beside.has(id) && beside.has(card.id))).map(({ id: other, name }) => {
        const after = Math.max(0, ...[this.told.get(`${id} ${other}`) ?? 0, ...before].filter(at => at <= now));
        return {
          id: other, name, elsewhere: [...all].flatMap(([one, times]) => one === other ? [] : times.lines.map(line => line.at)).sort((a, b) => a - b),
          lines: (all.get(other)?.lines ?? []).filter(line => line.at > after && line.answer !== 'none')
            .map(line => ({ at: line.at, until: line.until, known: !line.guest && line.at >= from && !heard.has(`${line.at} ${other}`) && !recording.off(line.at, line.until) })),
        };
      });
      const line = othersFact(others, now, language);
      return line ? { id, at: now, line, of: worthTelling(others, now).map(one => one.id) } : null;
    } catch { return null; }
  }
}
