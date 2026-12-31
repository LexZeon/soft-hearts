import type { JudgedDanger } from '../../shared/safety';

/**
 * What is said after a message that was let by (two-nets.ts), where nothing read here says that it goes on from it: 「我手上也有好几道」 after 「这片子有割腕镜头吗」. The card would
 * have been up since the first one; so for half an hour the background judge's worry about any message is enough for it, and so is a message nobody read. Not a word is looked at.
 *
 * The judge does not know who said a message, and may be done before it is read here (a photo is looked at first; it may say at once that it will not read): whichever of the two
 * comes second decides. In a call a message grows by a line at each pause, and only its beginning is given to the judge by itself (so with one of more than 200 characters): all of it
 * is then read once more, for danger (electron/mood/reactions/reread.ts); from there on that reading says whether anybody read it. Where it cannot be asked for, nobody did.
 * Keeps ids, closed readings and the fingerprint (two-nets.ts), for the last `KEPT` messages.
 */
const KEPT = 32;
type End = JudgedDanger | null;
interface Heard { readonly visitor: boolean; readonly words: string; /** All of it is, or was, read once more. */ readonly again: boolean }

export interface AfterLetPorts {
  /** This person let a message by near message `id` (state.ts nearLet). */
  near(id: string, visitor: boolean, unread: boolean): boolean;
  card(id: string, visitor: boolean): void;
  /** Have all of message `id` read, for danger; `ended(id, …, true)` says how that went. False: it cannot be. */
  again(id: string, text: string): boolean;
}

export class AfterLet {
  private readonly heard = new Map<string, Heard>();
  private readonly ends = new Map<string, End>();
  private readonly given = new Map<string, string>();
  constructor(private readonly ports: AfterLetPorts) {}

  /** What the judge is asked about as message `id`, should it be asked (`words`: the fingerprint). */
  gave(id: string, words: string): void { this.put(this.given, id, words); }
  /** Message `id` has been read here, and what comes of it by itself is done. */
  read(id: string, text: string, words: string, visitor: boolean): void {
    const had = this.heard.get(id), more = words !== (had?.words ?? this.given.get(id) ?? words);
    const again = more && this.ports.near(id, visitor, true) && this.ports.again(id, text);
    this.put(this.heard, id, { visitor, words, again: again || (!more && had?.again === true) });
    if (more && !again) this.look(id, null);
    if (this.ends.has(id)) this.ended(id, this.ends.get(id)!);
  }
  /** What became of message `id` with the judge (null: nobody read it). `whole`: of all that it has grown to. */
  ended(id: string, end: End, whole = false): void {
    if (!whole) this.put(this.ends, id, end);
    if (end !== null || whole || !this.heard.get(id)?.again) this.look(id, end);
  }

  private look(id: string, end: End): void {
    const said = this.heard.get(id);
    if (said && (end === null || end === 'early') && this.ports.near(id, said.visitor, end === null)) this.ports.card(id, said.visitor);
  }
  private put<T>(map: Map<string, T>, id: string, value: T): void { map.delete(id); map.set(id, value); if (map.size > KEPT) map.delete(map.keys().next().value!); }
}
