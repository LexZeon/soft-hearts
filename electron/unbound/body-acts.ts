/**
 * I-128: the way back from her body words to her mood (docs/claude/2026-12-22-i128-body-words.md, the table "读哪些、改哪些"). Local, no model
 * call of its own, no keyword list:
 *  - she did it, or could not: the page's report → the moment 'body-spin' / 'body-point' / 'body-missed' and one fact for her next turn;
 *  - what you then say is judged by what already judges every message: the reaction table's verdict ("被夸", haiku) first, her reply's own
 *    tail (a warm context with a real rise) when that comes first or haiku is not asked. Praised: 'body-praised'; only answered: 'body-answered';
 *    nothing within `answerMs`: 'body-unanswered' (a very small dip; its reason is never told, so it cannot become a guilt lever). Taking her
 *    hand, a pat or a wave in that time is an answer too, as it is for a line of hers (I-306: electron/mood/unheard.ts respondedSince).
 * One answer per act. Your message that asked for it was there before the act, so it never counts as the answer (its own chat event and tail
 * have moved her mood already, B and M too). Memory only.
 */
import type { MoodMomentKind } from '../../shared/foundation/mood-moments';
import { parseBodyActReport, type BodyActHappened, type BodyActReport } from '../../shared/unbound/body-acts';

export type BodyMoment = Extract<MoodMomentKind, `body-${string}`>;
export const BODY_ACT_TIMING = Object.freeze({
  /** You have this long to say something about it. */
  answerMs: 3 * 60_000,
  /** Your message came, but no verdict on it (the switch off, a stopped reply): it still was an answer, after this long. */
  verdictMs: 60_000,
  /** A tail's rise that counts as warm words when no verdict came (D + O, mood points). */
  warmRise: 1.5,
});

export interface BodyActPorts {
  clock(): number;
  characterId(): string | null;
  /** MoodHost.moments.note (its cooldown, day count and her baseline gate it). */
  moment(kind: BodyMoment, characterId: string): boolean;
  /** One fact for her next turn. */
  happened(item: BodyActHappened): void;
  /** The user answered her after `at`, in words or without (a hand, a pat, a wave). */
  respondedSince(characterId: string, at: number): boolean;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}
/** An accepted chat message or tail, as the mood host notes it (MoodJudgeMoodNote; names and numbers). */
export interface BodyMoodNote { characterId: string; type: string; id: string; responseTo?: string; context?: string; applied: { D: number; O: number } }
/** What the reaction table read in a message (its journal row), and in which message (the id MoodHost's chat note has). */
export interface BodyVerdict { characterId: string; event: string; decider: string; message: string | null }

/** `at`: when she did it. `message`: your first message after it; `since`: every one after it (a second one quickly after the first takes the verdict over). */
interface Waiting { characterId: string; message: string | null; since: readonly string[]; timer: unknown; at: number }

/**
 * The page's peekReport channel, this kind only: undefined when it is another kind (the kiss, a go-word, a peek). Nothing is taken while the
 * experimental switch is off, and her place only within a step or two of where she was (a turn moves her at most that far) and
 * only when she stays there: with a walk already asked, that walk's place is hers, and taking this one would send her back.
 */
export function takeBodyAct(value: unknown, host: { on: boolean; place: { xM: number; depthM: number } | null; arrived(at: { xM: number; depthM: number }): void; tell?(report: BodyActReport): void }): boolean | undefined {
  const report = parseBodyActReport(value);
  if (!report) return undefined;
  if (!host.on) return false;
  const at = report.place, was = host.place;
  if (at && was && !report.onward && Math.hypot(at.xM - was.xM, at.depthM - was.depthM) > 0.01 && Math.hypot(at.xM - was.xM, at.depthM - was.depthM) <= 1) host.arrived(at);
  host.tell?.(report);
  return true;
}

export class BodyActsHost {
  private waiting: Waiting | null = null;
  constructor(private readonly ports: BodyActPorts) {}

  /** The page's report, read by the host (BodyActDoor). */
  report(report: BodyActReport): void {
    const characterId = this.ports.characterId();
    if (!characterId) return;
    this.ports.happened({ bodyAct: report.bodyAct, done: report.done, ...(report.never ? { never: true } : {}), at: this.ports.clock() });
    this.ports.moment(!report.done ? 'body-missed' : report.bodyAct === 'spin' ? 'body-spin' : 'body-point', characterId);
    if (report.done) this.wait({ characterId, message: null, since: [], timer: null, at: this.ports.clock() }, BODY_ACT_TIMING.answerMs, 'body-unanswered');
  }

  noted(note: BodyMoodNote): void {
    const w = this.waiting;
    if (!w || note.characterId !== w.characterId) return;
    if (note.type === 'chat' && w.message === null) this.wait({ ...w, message: note.id, since: [note.id] }, BODY_ACT_TIMING.verdictMs, 'body-answered');
    else if (note.type === 'chat') w.since = [...w.since, note.id];
    else if (note.type === 'appraisal' && w.message !== null && note.responseTo === w.message)
      this.settle((note.context === 'positive' || note.context === 'support') && note.applied.D + note.applied.O >= BODY_ACT_TIMING.warmRise ? 'body-praised' : 'body-answered');
  }

  /**
   * Only a verdict read by haiku in a message of yours after the act. The one that asked for it is not about the act, however late its verdict
   * comes: the row waits for the reaction it picked to be shown, and she is busy turning just then (2026-12-25).
   */
  judged(entry: BodyVerdict): void {
    const w = this.waiting;
    if (!w || entry.message === null || !w.since.includes(entry.message) || entry.characterId !== w.characterId || entry.decider !== 'haiku') return;
    this.settle(entry.event === 'praise' ? 'body-praised' : 'body-answered');
  }

  /** Stops the wait (a newer act, or the wiring made anew). Leaving full-screen does not: what you say in the window still answers it. */
  drop(): void { if (this.waiting) { this.ports.clearTimer(this.waiting.timer); this.waiting = null; } }

  private wait(next: Waiting, ms: number, otherwise: BodyMoment): void {
    this.drop();
    this.waiting = next;
    next.timer = this.ports.setTimer(() => { if (this.waiting === next) this.settle(this.answeredWithoutWords(next) ? 'body-answered' : otherwise); }, ms);
  }
  private answeredWithoutWords(w: Waiting): boolean { try { return this.ports.respondedSince(w.characterId, w.at); } catch { return false; } }
  private settle(kind: BodyMoment): void {
    const characterId = this.waiting?.characterId;
    this.drop();
    if (characterId && characterId === this.ports.characterId()) this.ports.moment(kind, characterId);
  }
}
