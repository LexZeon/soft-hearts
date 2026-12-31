import { joinMarked, type PastedMarks } from '../../shared/foundation/pasted-marks';
import { fillMarked, pastedIn } from '../foundation/pasted-words';
import { uiText } from '../foundation/ui-language';

interface Box { value: string; setRangeText?(text: string, start: number, end: number, mode: 'preserve'): void }

/** Own only text this recovery path placed into the existing input. Different
 * groups and manually edited drafts always keep their separate visible copy. */
export class VoiceDraftInput {
  private key = '';
  private text = '';
  /** I-298: what was given back so far, by capture, and the whole box while it holds nothing else. */
  private readonly given = new Map<string, string>();
  private back = '';
  /** What this path put into the box from words that were not sent: while one of them is still there, the box holds unsent speech. */
  private unsentLines: string[] = [];
  holds(input: { value: string }): boolean { return this.unsentLines.some(line => input.value.includes(line)); }
  private note(line: string): void { if (line) this.unsentLines = [...this.unsentLines.slice(-7), line]; }
  place(input: { value: string }, key: string, text: string): boolean {
    if (input.value && (this.key !== key || input.value !== this.text)) return false;
    input.value = text; this.key = key; this.text = text; this.note(text.trim());
    return true;
  }
  /** The chat is cleared: the draft placed above goes with it. Words given back stay, as typed words do: they went to nobody yet. */
  clear(input: { value: string }): void {
    if (this.key && input.value === this.text) input.value = '';
    this.key = ''; this.text = '';
  }
  /**
   * I-298: said before a character switch, so it went to nobody. It joins whatever the box holds, on a line of its own; `text` is
   * everything of that capture so far, and only what is new is added.
   */
  giveBack(input: Box, key: string, text: string, pasted?: PastedMarks): void {
    const before = this.given.get(key) ?? '', fresh = (text.startsWith(before) ? text.slice(before.length) : text).trim();
    this.given.set(key, text);
    if (this.given.size > 8) this.given.delete(this.given.keys().next().value!);
    if (!fresh) return;
    this.note(fresh);
    const typed = input.value.trim() !== '', alone = !typed || this.returned(input) !== '';
    if (pasted !== undefined) { // I-316: a typed line with pasted words: they stay marked, and it is sent by hand, never said for you in a call
      const stands = typed ? [{ text: input.value, pasted: pastedIn(input, input.value) }] : [];
      fillMarked(input, joinMarked([...stands, { text: fresh, pasted }], '\n')); this.back = '';
      return;
    }
    if (typed && input.setRangeText) input.setRangeText('\n' + fresh, input.value.length, input.value.length, 'preserve'); // the caret stays where the user is typing
    else input.value = typed ? input.value + '\n' + fresh : fresh;
    this.back = alone ? input.value : '';
  }
  /** The box, when it holds words given back and nothing else, unchanged; '' otherwise. */
  returned(input: { value: string }): string { return this.back && input.value === this.back ? this.back : ''; }
  /** Words that had left the box and were not taken. */
  putBack(input: Box, text: string): void { this.given.delete('put-back'); this.giveBack(input, 'put-back', text); }
  /** The words given back leave the box. */
  take(input: { value: string }): void { input.value = ''; this.back = ''; }
}

export interface GivenBackCall { inCall(): boolean; say(text: string): Promise<boolean>; refused(): void }
/**
 * I-298: the user sends what a character switch gave back. In a call it is a line said to the one who is there now, so the call goes on
 * (a message the user types ends it, as before). True: dealt with; false: an ordinary message.
 */
export async function sayGivenBack(input: Box, drafts: VoiceDraftInput, call: GivenBackCall): Promise<boolean> {
  const text = drafts.returned(input);
  if (!text || !call.inCall()) return false;
  drafts.take(input); // at once: a second press finds an empty box
  if (await call.say(text).catch(() => false)) return true;
  drafts.putBack(input, text);
  call.refused();
  return true;
}
/** 2026-12-26: a sentence that was not sent and is in the input box; `meant`: whom it was for, when that was someone else on stage. */
export function unsentSentenceNotice(meant?: string): string {
  return meant ? uiText('这句原本是说给{0}的，没有发出去，放在输入框里了。', meant) : uiText('这句话没有发出去，放在输入框里了。');
}
