/**
 * I-135 when the face check was wrong (docs/claude/2026-12-25-audit-c642-643-turn.md): on a turn taken for a visitor's, what is between her and the user is
 * kept back, and until now it was then gone: the hidden marks she wrote did nothing and nobody told her, and the half sentence the user had cut was
 * taken without being given. Both wait here for the user's next turn with her, and are told once, as facts. Memory only; `scope` is her conversation as
 * the turn was accepted (a new conversation, a deleted chat or another connection is another scope).
 */
const KEPT_MARKS = 8, MARK_CHARS = 200, KEPT_SCOPES = 8;

interface Kept { half: string; marks: readonly string[] }

/** The facts for the user's next turn; '' when nothing waits. */
export function unheardLine(kept: Kept): string {
  return [
    kept.half ? `（应用提示：之前有一句话被应用认成是别人说的，下面这一段是跟着那一句来的，当时没有给你。里面的“上一条”指那句话之前你的那一条回复。）\n${kept.half}` : '',
    kept.marks.length ? `（应用提示：之前有话被应用认成是别人说的。你回那些话时写的记号都没有生效：${kept.marks.map(mark => `「${mark}」`).join('、')}。）` : '',
  ].filter(Boolean).join('\n\n');
}

export interface UnheardTurn {
  /** For this turn's private context, each part after a blank line ('' for nothing). */
  readonly text: string;
  /** Her reply completed. `dropped`: the marks in it that nobody was handed (a visitor's turn). */
  replied(dropped: readonly string[]): void;
}

export class Unheard {
  private readonly kept = new Map<string, Kept>();
  /** What a call's turn was just given, kept until a reply of hers to the user finishes: a failed or dropped leg has told her nothing. */
  private telling: UnheardTurn | null = null;

  /** `half`: the line about her cut-off reply that this message already took (pause-talk), or null. */
  turn(input: { scope: string; visitor: boolean; half: string | null }): UnheardTurn {
    const { scope, visitor, half } = input, before = this.kept.get(scope);
    if (visitor) {
      if (half && scope && !before?.half) this.keep(scope, { half, marks: before?.marks ?? [] });
      return { text: '', replied: dropped => {
        const now = this.kept.get(scope), marks = [...now?.marks ?? [], ...dropped.map(mark => Array.from(mark.replace(/\s+/gu, ' ').trim()).slice(0, MARK_CHARS).join('')).filter(Boolean)].slice(-KEPT_MARKS);
        if (scope && marks.length) this.keep(scope, { half: now?.half ?? '', marks });
      } };
    }
    const text = [before ? unheardLine(before) : '', half ?? ''].filter(Boolean).map(part => '\n\n' + part).join('');
    return { text, replied: () => { if (before && this.kept.get(scope) === before) this.kept.delete(scope); } };
  }

  /**
   * The same for a call, whose turns are read at one place and told at once: `note` is the line about her words cut mid-reading (it is taken either way); the kept part goes once `heard`.
   * With nothing kept, the user's turn gets the note exactly as it came.
   */
  spoken(input: { scope: string; visitor: boolean; note: string }): string {
    const turn = this.turn({ scope: input.scope, visitor: input.visitor, half: input.visitor ? input.note.trim() || null : null });
    if (input.visitor) return '';
    this.telling = turn;
    return turn.text + input.note;
  }
  /** Her spoken reply to the user finished: what that turn was given has been told. */
  heard(): void { this.telling?.replied([]); this.telling = null; }
  /** Her finished spoken reply to someone taken for a visitor: the marks nobody was handed. */
  dropped(scope: string, marks: readonly string[]): void { this.turn({ scope, visitor: true, half: null }).replied(marks); }

  private keep(scope: string, kept: Kept): void {
    this.kept.delete(scope); this.kept.set(scope, kept);
    if (this.kept.size > KEPT_SCOPES) this.kept.delete(this.kept.keys().next().value!);
  }
}

const byCompanion = new WeakMap<object, Unheard>();
/** One for each companion service. */
export function unheardOf(companion: object): Unheard {
  let held = byCompanion.get(companion);
  if (!held) byCompanion.set(companion, held = new Unheard());
  return held;
}
