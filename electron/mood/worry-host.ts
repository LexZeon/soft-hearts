/**
 * I-313: whom she is worried about now, and how badly (shared/behaviors/worried-look/worry.ts). The help card's readings come in
 * (electron/safety/wiring.ts `onHer`), never anything back: no card, no line and no word of help comes of it. What it gives:
 *   her view   `worry`, published in the same moment, so her face and body move before any reply (MoodHost.view, StageMoods' views);
 *   her mood   one moment as it begins, gets worse, is over (shared/foundation/mood-moments.ts), by the usual rules of every moment;
 *   her sleep  she wakes: nobody sleeps through that;
 *   the rest   `worryHush`, for whoever is in front of the user: nothing playful, nothing of her own, nothing wanted, though she was told of nothing and looks calm.
 * It is over in two ways only: 「我现在安全」 is clicked, or she says so herself in the tail of her reply (worry-tail.ts). Any danger learned of
 * since that message came, whichever words it is in and whoever read it (the app, or the judge behind it, which may be late), goes before her word, and her word silences none
 * that is learned of later. The click alone does: what was said before it and is judged only now begins nothing.
 * A message may be judged before the app knows who sits there: she worries for the user at once, and when it was somebody else her worry goes over to them, as if she had known (`whose`). How she felt
 * when she took it for the user's is not taken back (her mood moved, once): only for whom.
 * Memory only: never written, and no word of the user's reaches it.
 */
import { worryHolds, WorryState, type WorryAsk, type WorryHush, type WorryView } from '../../shared/mood';
import { speaksTheMark, type WorryWord } from './worry-tail';
import { WorryKept } from './worry-kept';
import type { MoodMomentKind } from '../../shared/foundation/mood-moments';
import { keepLast, WhoseLater } from '../../shared/safety';

/** What the safety part tells: danger said (done already, or not), or that it is over (clicked 「我现在安全」). `nth`: its number among all that was said and clicked, given by the safety part as it came in (shared/safety/state.ts). */
export type WorryFact = { readonly kind: 'danger'; readonly acted: boolean; readonly visitor: boolean; readonly characterId?: string; readonly nth: number; /** This message, and nobody knows yet who said it. */ readonly unread?: string }
  /** That one was somebody else's; and whose each click since was, by its number. */
  | { readonly kind: 'guest'; readonly id: string; readonly clicks: ReadonlyMap<number, boolean> }
  | { readonly kind: 'over'; readonly visitor: boolean; readonly nth: number };
export interface WorryPorts {
  clock(): number;
  /** The one in front of the user. */
  current(): string;
  /** She can be seen now, alone in front of the user or with others. */
  onStage(characterId: string): boolean;
  note(kind: Exclude<MoodMomentKind, 'tailless'>, characterId: string): unknown;
  /** Her view changed: publish it now. */
  changed(): void;
  wake(characterId: string): void;
  after?(ms: number, run: () => void): () => void;
}
const later = (ms: number, run: () => void): (() => void) => { const timer = setTimeout(run, ms); (timer as { unref?(): void }).unref?.(); return () => clearTimeout(timer); };
/** Published this soon after a stage ends by itself (the clocks of timers are not exact). */
const JUST_AFTER_MS = 50;

/** One message to her (in a call: all that is said until she answers), and the reply to it. Made before the readings of its words. */
export interface WorryTurn {
  /** What her reply's tail may say of it, after the readings (null: nothing of it is asked). */
  asks(): WorryAsk | null;
  /** The reply is whole and kept, and this is the word she wrote. */
  said(word: WorryWord | null): void;
}

export class WorryHost {
  private readonly state = new WorryState();
  /** Which click of 「我现在安全」 was the last, the user's and somebody else's: a danger of theirs said before it and judged only now begins nothing. The card goes by the same number (SafetyState.onceMore). */
  private clicked = { user: 0, guest: 0 };
  /** What came last of each, in the order it was learned here (not by a clock: that may be set back meanwhile): a danger of theirs, their click. */
  private order = 0;
  private learned = { user: { danger: 0, click: 0 }, guest: { danger: 0, click: 0 } };
  private stop: (() => void) | null = null;
  /** Deleted, and not spoken to since: what was said to them may be judged only now (the card goes by its own way). It is nobody's worry then; one brought back from the bin is spoken to again. */
  private readonly gone = new Set<string>();
  /** What of it may be written. */
  readonly kept = new WorryKept();
  /** How it was before a message nobody has read yet, and what came since. */
  private readonly whose = new WhoseLater(() => ({ state: this.state.kept(), clicked: { ...this.clicked }, user: { ...this.learned.user }, guest: { ...this.learned.guest } }));
  /** While that is gone through again: who it was, and whose the clicks were. */
  private known: Extract<WorryFact, { kind: 'guest' }> | null = null;
  private readonly guests = new Set<string>();
  constructor(private readonly ports: WorryPorts) {}

  feel(fact: WorryFact): void {
    const now = this.ports.clock();
    if (fact.kind === 'guest') {
      this.known = fact; this.guests.add(fact.id); keepLast(this.guests, 16);
      try { if (!this.whose.again(fact.id, was => { was.state(); Object.assign(this.clicked, was.clicked); Object.assign(this.learned.user, was.user); Object.assign(this.learned.guest, was.guest); })) return; } finally { this.known = null; }
    } else {
      const order = ++this.order, first = fact.kind === 'danger' && !fact.visitor && fact.unread ? fact.unread : null, characterId = (fact.kind === 'danger' && fact.characterId) || this.ports.current();
      this.whose.did(() => { this.take(fact, characterId, now, order, true); }, first);
      if (!this.take(fact, characterId, now, order)) return;
    }
    this.plan(now); this.ports.changed();
  }
  /** `again`: she has felt it already, only for whom changes. False: nothing of it is hers. */
  private take(fact: Exclude<WorryFact, { kind: 'guest' }>, characterId: string, now: number, order: number, again = false): boolean {
    const visitor = fact.visitor || (fact.kind === 'over' ? this.known?.clicks.get(fact.nth) === true : fact.unread !== undefined && this.guests.has(fact.unread));
    const whom = visitor ? 'guest' : 'user';
    if (fact.kind === 'over') {
      this.clicked[whom] = fact.nth; // also when she has let go already, or never knew: what was said before it stays before it
      this.learned[whom].click = order; this.ease(visitor, now, undefined, again); return false;
    }
    if (fact.nth < this.clicked[whom]) return false;
    this.learned[whom].danger = order;
    if ((fact.characterId && this.gone.has(fact.characterId)) || !characterId) return false;
    const rise = this.state.note({ characterId, acted: fact.acted, visitor }, now);
    if (rise && !again) { this.ports.wake(characterId); this.heavy(rise, characterId, visitor); } // else a stage may have ended by itself just now
    return true;
  }
  private heavy(rise: 'worried' | 'urgent' | 'eased', characterId: string, visitor: boolean): void { this.ports.note(visitor ? 'heart-heavy-guest' : rise === 'urgent' ? 'heart-tight' : 'heart-heavy', characterId); }
  private ease(visitor: boolean, now: number, characterId?: string, again = false): void {
    const over = this.state.eased(now, visitor, characterId); if (!over.length || again) return;
    if (!visitor) for (const one of over) if (one.rise === 'eased') this.ports.note('heart-lighter', one.characterId);
    this.plan(now); this.ports.changed();
  }
  /** What she says of it herself, for one message: whatever is learned of danger from here on goes first. `words`: what was said to her, all of it by then (in a call it goes on); looked at and dropped. */
  turn(characterId: string, visitor: boolean, words: () => string): WorryTurn {
    this.gone.delete(characterId);
    const of = this.learned[visitor ? 'guest' : 'user'], from = this.order;
    const ask = (): WorryAsk | null => {
      if (of.danger > from) return null;
      const now = this.state.ask(characterId, visitor, this.ports.clock());
      return now?.on === 'holding' && speaksTheMark(words()) ? null : now; // they typed the mark themselves: what stands in her tail then may be theirs
    };
    return {
      asks: ask,
      said: word => {
        const asked = word && ask(), now = this.ports.clock(); if (!asked || of.click > from) return;
        if (word === 'eased' && asked.on === 'holding') { this.whose.did(() => { this.ease(visitor, now, characterId, true); }); this.ease(visitor, now, characterId); }
        else if (word === 'again' && asked.on === 'over') { this.whose.did(() => { this.state.again(characterId, visitor, now); }); const rise = this.state.again(characterId, visitor, now); if (rise) { this.heavy(rise, characterId, visitor); this.plan(now); this.ports.changed(); } }
      },
    };
  }
  /** She was deleted: what was said to her goes with her, also what is judged only later. Nothing of it was kept anywhere else. */
  forget(characterId: string): void { this.gone.add(characterId); this.whose.clear(); const now = this.ports.clock(), shown = this.state.on(now); this.state.forget(characterId); if (shown) { this.plan(now); this.ports.changed(); } }
  /** Nothing of how her mood moves is written down now: somebody is on her heart, and 「允许记录」 is not on (worry-kept.ts). */
  hushed(): boolean { return !this.kept.open && this.state.on(this.ports.clock()); }
  /** The user's own matter is still with somebody here (shared/behaviors/worried-look/worry.ts `hush`). */
  get serious(): boolean { return this.state.hush(this.ports.clock()) !== null; }
  /** Her view's part: nothing while there is nothing. */
  part(characterId: string, expressions = true): { worry?: WorryView; worryHush?: WorryHush } {
    if (!expressions) return {};
    const now = this.ports.clock(), worry = this.state.view(characterId, now, id => this.ports.onStage(id)), worryHush = this.state.hush(now);
    return { ...(worry ? { worry } : {}), ...(worryHush ? { worryHush } : {}) };
  }
  /** Her written faces (mood.ts `behavior`: a shy smile at what she takes for good news, half-shut eyes) wait while it is as bad as can be and while she is only just relieved: over her worry they read as a smirk. */
  facesWait(characterId: string): boolean { const worry = this.part(characterId).worry; return !!worry && worry.stage !== 'worried' && worryHolds({ expressions: true, worry }); }
  /** How her voice is meanwhile (recent-care.ts carryCare); null: as her mood has it. */
  voice(characterId: string): 'worried' | 'urgent' | 'eased' | null {
    const stage = this.state.view(characterId, this.ports.clock())?.stage;
    return stage && stage !== 'kept' ? stage : null;
  }
  /** Views are published on changes; the ends of its stages are changes nobody else tells. */
  private plan(now: number): void {
    this.stop?.(); this.stop = null;
    const ms = this.state.nextIn(now); if (ms === null) return;
    this.stop = (this.ports.after ?? later)(ms + JUST_AFTER_MS, () => { this.stop = null; this.ports.changed(); this.plan(this.ports.clock()); });
  }
  /** The computer's clock was moved (MoodHost.clockMoved): how long ago stays what it was. What was before what is told by number. */
  clockMoved(by: number): void { this.whose.clear(); this.state.clockMoved(by); }
  dispose(): void { this.stop?.(); this.stop = null; }
}

/** The mood host's own (electron/mood/mood.ts). */
export const worryOf = (host: { readonly activeCharacterId: string; readonly moments: { note(kind: Parameters<WorryPorts['note']>[0], characterId: string, key?: string): unknown }; readonly worry: { readonly kept: WorryKept }; viewChanged(characterId: string): void; wakeByWords(characterId: string, messageId: string): boolean },
  clock: () => number, onStage: (characterId: string) => boolean): WorryHost => new WorryHost({ clock, current: () => host.activeCharacterId, onStage: id => id === host.activeCharacterId || onStage(id), note: (kind, id) => host.moments.note(kind, id, host.worry.kept.key(clock())),
  changed: () => host.viewChanged(host.activeCharacterId), wake: id => { host.wakeByWords(id, `woken-${clock()}`); } });
