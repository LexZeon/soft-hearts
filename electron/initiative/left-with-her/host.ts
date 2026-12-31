// 寄放她这, host side (docs/claude/2026-12-25-night-left-with-her.md): the user writes a few lines, seals them and leaves them with her. The one promise: until the
// user presses 让她也看, the words are in nothing she reads. What the rest of the app can ask is `turn` (facts, and the words of a letter only when it was given to
// her to read) and the page's own calls; no journal line, no diagnostics, no line in the chat archive is made here.
//  - She is told each thing once: it came, it was taken back, she may read it, it was thrown away. Told means: on a reply that finished.
//  - Undone before she was told of it: then for her it never happened, and nothing is said.
//  - Someone else at the computer, or others on the stage with her: she is told nothing then, and it waits.
import { LEFT_WITH_HER_KNOBS, leftFact, readLeftRequest, type LeftEvent, type LeftEventKind, type LeftLetter, type LeftMet, type LeftRequest, type LeftRow, type LeftView } from '../../../shared/initiative/left-with-her';
import { LEFT_FULL, LEFT_NOT_READY, type LeftWithHerStore } from './store';

export interface LeftWithHerPorts {
  /** The switch. */
  on(): boolean;
  /** Whose page it is now. */
  characterId(): string | null;
  /** Her card is an English one. */
  english(characterId: string): boolean;
  /** Nobody else is on the stage with her. */
  alone(): boolean;
  /** The local danger check (shared/safety/detect.ts), which may show the help card. `sealed`: she has not read these words, so only a plain danger sign goes on. */
  danger?(text: string, sealed: boolean): void;
  /** 扔掉, through the app's recycle bin (the copy is written before `remove` runs). Null: there is no bin to go to, and nothing is thrown away. */
  bin: ((characterId: string, id: string, remove: () => Promise<void>) => Promise<void>) | null;
  clock?(): number;
}
export interface LeftTurn { readonly line: string; /** Her reply to it finished. */ done(): void }
const NOTHING: LeftTurn = Object.freeze({ line: '', done: () => undefined });

export class LeftWithHerHost {
  /** Told on a finished reply, whatever the disk said: never told twice in this run. */
  private readonly told = new Set<string>();
  /** Letters named in the last turn she was handed (true: with their words). If that reply is still being written, she knows of them. */
  private telling: ReadonlyMap<string, boolean> = new Map();
  private opening = 0;
  constructor(readonly store: LeftWithHerStore, private readonly ports: LeftWithHerPorts) {}

  /** The switch was flipped: what was being read for before it is not handed over, even when it is on again by then. */
  switched(): void { this.opening++; }

  /** What she reads in this turn. */
  async turn(owner: string | null, visitor: boolean): Promise<LeftTurn> {
    if (!this.on() || !owner || visitor || !this.ask(() => this.ports.alone(), false)) return NOTHING;
    const opening = this.opening;
    await this.store.load();
    if (opening !== this.opening || !this.on()) return NOTHING; // switched off while the file was read
    const row = this.store.row(owner), now = this.now(), english = this.ask(() => this.ports.english(owner), false);
    let shows = 0;
    const events = row.untold.filter(event => !this.told.has(event.id)).map(event => ({ event, words: this.given(event, row) }))
      .filter(({ event, words }) => event.kind !== 'shown' || (words !== null && shows++ < LEFT_WITH_HER_KNOBS.shownPerTurn));
    if (!events.length) return NOTHING;
    this.telling = new Map(events.map(({ event, words }) => [event.letter, words !== null]));
    return { line: events.map(({ event, words }) => leftFact(event, now, english, words)).join('\n'), done: () => { this.finished(owner, events.map(one => one.event)); } };
  }
  /** The only place a letter's words leave for her: the user pressed 让她也看 on this one. */
  private given(event: LeftEvent, row: LeftRow): string | null {
    const letter = row.letters.find(one => one.id === event.letter);
    if (!letter) return null;
    return event.kind === 'shown' && letter.asked !== undefined ? letter.text : null;
  }
  private finished(owner: string, events: readonly LeftEvent[]): void {
    for (const event of events) this.told.add(event.id);
    this.telling = new Map();
    const of = (letter: Pick<LeftLetter, 'id'>) => events.filter(event => event.letter === letter.id);
    // Thrown away before this reply finished: that she knows of it, or read it, is kept by its id until it is found in the recycle bin again.
    const gone = (row: LeftRow): LeftMet[] => [...new Set(events.filter(event => event.kind === 'left' || event.kind === 'shown').map(event => event.letter))].filter(id => !row.letters.some(letter => letter.id === id)).map(id => ({ id, ...(of({ id }).some(event => event.kind === 'shown') || row.met?.some(one => one.id === id && one.seen) ? { seen: true as const } : {}) }));
    void this.store.change(owner, row => ({
      ...(gone(row).length ? { met: [...(row.met ?? []).filter(one => !gone(row).some(({ id }) => id === one.id)), ...gone(row)] } : {}),
      // What became of a letter while this reply was being written: now that it finished, she did read it.
      untold: row.untold.filter(event => !events.some(one => one.id === event.id)).map(event => {
        if (!event.unsure || !of({ id: event.letter }).some(one => one.kind === 'shown')) return event;
        const { unsure: _unsure, ...rest } = event;
        return { ...rest, seen: true as const };
      }),
      letters: row.letters.map(letter => {
        if (!of(letter).length) return letter;
        const { asked, ...rest } = letter, read = of(letter).some(event => event.kind === 'shown');
        return { ...rest, known: true as const, ...(read ? { seen: true as const } : asked === undefined ? {} : { asked }) };
      }),
    })).catch(() => { /* `told` keeps it to once in this run */ });
  }

  /** The page's part of her folder's view; undefined while the switch is off. */
  async view(): Promise<LeftView | undefined> {
    const who = this.ask(() => this.ports.characterId(), null);
    if (!this.on() || !who) return undefined;
    await this.store.load();
    if (!this.on()) return undefined;
    const items = this.store.row(who).letters.map(({ id, at, hers, asked, seen }) => ({ id, at, hers, ...(asked === undefined ? {} : { waiting: true as const }), ...(seen ? { seen } : {}) })).reverse();
    return { who, max: LEFT_WITH_HER_KNOBS.perCharacter, chars: LEFT_WITH_HER_KNOBS.chars, items, ...(this.store.ready ? {} : { broken: true as const }) };
  }

  /** A request of the page (null: not one of ours, or the switch is off). Resolves to the words when they were asked for. */
  control(value: unknown): Promise<LeftView['open'] | undefined> | null {
    const request = this.on() ? readLeftRequest(value) : null;
    return request && this.act(request);
  }
  private async act(request: LeftRequest): Promise<LeftView['open'] | undefined> {
    const who = this.ask(() => this.ports.characterId(), null);
    if (!who || request.who !== who) throw new Error('现在在的是另一位了，这次什么都没改。');
    await this.store.load();
    if (!this.store.ready) throw new Error(LEFT_NOT_READY);
    if (request.left === 'seal') { await this.seal(who, request.text); return undefined; }
    const letter = this.store.row(who).letters.find(one => one.id === request.id);
    if (!letter) throw new Error('这一封已经不在了。');
    if (request.left === 'read') { await this.takeBack(who, letter.id); return { id: letter.id, text: letter.text }; }
    if (request.left === 'show') await this.show(who, letter.id); else await this.throwAway(who, letter.id);
    return undefined;
  }

  private async seal(who: string, typed: string): Promise<void> {
    const text = typed.replace(/\r\n?/gu, '\n').trim();
    if (!text) throw new Error('还没写字。');
    if (text.length > LEFT_WITH_HER_KNOBS.chars) throw new Error('太长了，封不进一封信里。');
    this.ask(() => this.ports.danger?.(text, true), undefined); // also when it cannot be kept: the words were written
    const at = this.now(), id = this.store.newId();
    await this.store.change(who, row => {
      if (row.letters.length >= LEFT_WITH_HER_KNOBS.perCharacter) throw new Error(LEFT_FULL);
      const letter: LeftLetter = { id, at, text, hers: true };
      return { letters: [...row.letters, letter], untold: [...row.untold, this.event('left', letter, at)] };
    });
  }
  /** 拿回来看. One waiting to be shown to her is not shown any more. One already with the user is only read again. */
  private takeBack(who: string, id: string): Promise<void> {
    return this.each(who, id, (letter, row) => {
      if (!letter.hers && letter.asked === undefined) return row;
      const { asked: _asked, ...rest } = letter, untold = row.untold.filter(event => event.letter !== id || (event.kind !== 'left' && event.kind !== 'shown'));
      return { letters: row.letters.map(one => one.id === id ? { ...rest, hers: false } : one), untold: letter.hers && this.knows(letter) ? [...untold, this.event('back', letter)] : untold };
    });
  }
  /** 让她也看: from now on, and only for this letter, the next turn carries its words. */
  private async show(who: string, id: string): Promise<void> {
    let words: string | null = null;
    await this.each(who, id, (letter, row) => {
      if (letter.asked !== undefined || letter.seen) return row;
      words = letter.text;
      const at = this.now(); // this one line also says when it was sealed: that it came is not told apart from it
      return { letters: row.letters.map(one => one.id === id ? { ...letter, asked: at } : one), untold: [...row.untold.filter(event => event.letter !== id || event.kind !== 'left'), this.event('shown', letter, at)] };
    });
    if (words !== null) this.ask(() => this.ports.danger?.(words!, false), undefined);
  }
  private async throwAway(who: string, id: string): Promise<void> {
    if (!this.ports.bin) throw new Error('回收站还没接上，这一封没有扔。');
    await this.ports.bin(who, id, () => this.each(who, id, (letter, row) => {
      const untold = row.untold.filter(event => event.letter !== id);
      return { letters: row.letters.filter(one => one.id !== id), untold: this.knows(letter) ? [...untold, this.event('gone', letter)] : untold };
    }));
  }

  private each(who: string, id: string, next: (letter: LeftLetter, row: LeftRow) => LeftRow): Promise<void> {
    return this.store.change(who, row => { const letter = row.letters.find(one => one.id === id); return letter ? next(letter, row) : row; });
  }
  private knows(letter: LeftLetter): boolean { return letter.known === true || this.telling.has(letter.id); }
  private event(kind: LeftEventKind, letter: LeftLetter, at = this.now()): LeftEvent {
    return { id: this.store.newId(), kind, letter: letter.id, at, sealedAt: letter.at, ...(letter.seen ? { seen: true as const } : this.telling.get(letter.id) === true ? { unsure: true as const } : {}) }; // its words are in a reply not finished: it may never be
  }
  private on(): boolean { return this.ask(() => this.ports.on() === true, false); }
  private ask<T>(get: () => T, fallback: T): T { try { return get(); } catch { return fallback; } }
  private now(): number { return (this.ports.clock ?? Date.now)(); }
}
