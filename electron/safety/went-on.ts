/**
 * One message that goes on after it was read: in a call the user pauses and says more, and the whole of it is read again under the same id. When
 * 「我现在安全」 was clicked since the last reading, only what was added counts from here on: what stood there before was said before the click, and was
 * answered by it (docs/claude/2026-12-26-i313-not-calm.md, the fifth round). Until such a click everything is read again whole, as it always was.
 *
 * Of a message only its length and a checksum are kept, never a word: enough to know that the new text is the old one with something after it. When it is not
 * (the recognizer thought better of it), it is a new text and is read whole. The last 16 messages; memory only.
 */
export interface Added {
  /** What is to be read: the whole text, or what was added since the click. */
  readonly text: string;
  /** What stood there before (''), to understand the new words by; it is not read again. */
  readonly before: string;
  /** Null: the whole text is read. Else this reading's own name, for the safety state and for the judge (SafetyNote.part). */
  readonly part: string | null;
  /** What stood there before had been danger, and was heard as that. */
  readonly known: boolean;
}
interface Read { readonly visitor: boolean; readonly length: number; readonly sum: number; readonly cut: { readonly length: number; readonly sum: number; readonly known: boolean } | null; readonly name: string }

const MESSAGES = 16;
/** The checksum of the first `length` characters (FNV-1a). */
function sumOf(text: string, length: number): number {
  let sum = 0x811c9dc5;
  for (let i = 0; i < length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 0x01000193);
  return sum >>> 0;
}

export class WentOn {
  private readonly of = new Map<string, Read>();
  private parts = 0;

  /** This message is read now, all of it so far. */
  read(id: string, text: string, visitor = false): Added {
    const cut = this.of.get(id)?.cut ?? null, goesOn = cut !== null && text.length >= cut.length && sumOf(text, cut.length) === cut.sum;
    const part = goesOn ? `${id}+${++this.parts}` : null;
    this.of.delete(id);
    this.of.set(id, { visitor, length: text.length, sum: sumOf(text, text.length), cut: goesOn ? cut : null, name: part ?? id });
    if (this.of.size > MESSAGES) this.of.delete(this.of.keys().next().value!);
    return goesOn ? { text: text.slice(cut.length), before: text.slice(0, cut.length), part, known: cut.known } : { text, before: '', part: null, known: false };
  }
  /** 「我现在安全」, clicked by the user or by somebody else at the computer: what they have said so far is behind it. `heard`: was the reading of this name danger? */
  safe(visitor: boolean, heard: (name: string) => boolean): void {
    for (const [id, one] of this.of) if (one.visitor === visitor) this.of.set(id, { ...one, cut: { length: one.length, sum: one.sum, known: heard(one.name) } });
  }
}
