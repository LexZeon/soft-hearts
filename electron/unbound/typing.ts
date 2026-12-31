/**
 * Unbound v1 step 2, typing to her (docs/claude/2026-11-15-unbound-v1-step2-typing.md): the host side, as ports so tests drive it.
 *
 * A single click on her opens the small input box beside her head (I-194: that is wanting to talk, not a touch). A touch is ONE report
 * (kind 'click', her part and side, where: 'unbound'; electron/mood/touch/sink.ts reportTouch hands it to the brain side) and happens
 * only for a click while the box is already open, or a press held still on her (the page's `hold`). Nothing here is a reaction: what
 * she does about a touch is hers to decide on the brain side. The shortcut opens the same box, and exists only while she is out.
 * Enter sends the line through the chat path the chat boxes use (`say`), the line shows briefly near her, the box closes; Esc,
 * clicking away or her going back to the small window closes it.
 */
import type { UnboundState } from '../../shared/unbound/scene';
import type { HeadSpot, UnboundTouchReport } from '../../shared/unbound/typing';
import { INPUT_BOX_SIZE, INPUT_PANEL_SIZE, placeInputBox } from '../../shared/unbound/typing';
import type { Rect } from '../../shared/unbound/world';
import { joinMarked, readPastedMarks, trimMarked, type PastedMarks } from '../../shared/foundation/pasted-marks';
import { SEND_DROP_HINT, SEND_DROP_KNOBS } from '../../shared/brain';
import type { SayHeard, UnboundSayAcks } from './say-ack';
import type { CardRoom } from '../../shared/unbound/card-room';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
import { globalAccelerator } from '../../shared/foundation/ui-language';

/** Ctrl+Alt+T: not Ctrl+Alt+P (show/hide the companion) or Ctrl+Alt+U (out/back), and not the push-to-talk key. */
export const TYPING_SHORTCUT = globalAccelerator('T'); // Ctrl+Alt+T; ⌃⌥T on macOS (I-272)

/** 'sent': handed to the control window (whether it really went out comes back as an ack, electron/unbound/say-ack.ts). */
export type SayResult = 'sent' | 'unavailable';
export const SUBMIT_HINTS = Object.freeze({
  empty: '', moved: '她不在台上了，这句还没发。再按一次回车发出去。', unavailable: `现在发不出去（${ASSISTANT_NAME} 暂时用不了），过一会儿再试。`, away: '她已经回小窗了。', dropped: SEND_DROP_HINT, long: '这句超过两千字，没发出去。',
});
/** The line's number and its submit time, handed on with it (electron/unbound/say-line.ts). */
export interface SayTag { line: number; sentAt: number; /** 2026-12-26: a sentence you said, not typed. */ spoken?: true; /** I-316: what of the line was pasted into the box. */ pasted?: PastedMarks }
/** A line that did not go out, put back in the box (2026-11-22). */
export interface BoxRefill { text: string; hint: string; /** I-316: what of it was pasted. */ pasted?: PastedMarks; /** The box's words were written to someone else than it is for now. */ moved?: true; /** The box is open now: what is being typed in it stays, after the line. */ keep?: true }

export interface InputBoxPort {
  /**
   * Shows the box at the screen rectangle and gives it the keyboard (a new line each time). Moves it when it is already open. `panel`: with the
   * senses panel open (I-190). `refill` (2026-11-22): a line that did not go out, put back with its hint instead of an empty line.
   */
  open(rect: Rect, panel?: boolean, refill?: BoxRefill): void;
  close(): void;
  /** What stands half typed goes to the small window (she is leaving); true: all the box held went. */
  carry?(): boolean;
  destroy(): void;
  /** Step 4: the box is on screen now (it also hides itself when it loses focus). */
  isOpen?(): boolean;
}
export interface TypingPorts {
  /** electron/mood/touch/sink.ts reportTouch. */
  touch(value: unknown): boolean;
  /** The chat path (electron/main.ts): the same host `chat` request the chat boxes make, through the window that owns the reading. */
  say(text: string, tag?: SayTag): SayResult;
  /** 2026-12-25: she could not answer the last time she was asked (ChatAvailability's state). A line sent then that finds nobody either opens the box again. */
  outage?(): boolean;
  /** 2026-11-22: the control window's word on each line (sent / dropped); without it a handed-on line counts as sent, as before. */
  acks?: UnboundSayAcks;
  /** How long the box waits for that word before it closes anyway (SEND_DROP_KNOBS.unboundAckWaitMs). */
  ackWaitMs?: number;
  shortcut: { register(accelerator: string, run: () => void): boolean; unregister(accelerator: string): void };
  input: InputBoxPort;
  /** T-1991: the help card stands where it is; the box opens out from under it. */
  room?: CardRoom;
  state(): UnboundState;
  /** The Unbound window's rectangle and the work area it covers (screen coordinates); null when she has no window. */
  window(): Rect | null;
  /** Asks the page where her head is now (null: no answer in time, or her head is not on the window). */
  askHead(): Promise<HeadSpot | null>;
  /** I-209: whom a line typed now is for, and turning the box back to that one (null: the first one); absent: only her. */
  addressee?: { get(): string | null; set(id: string | null): void };
  primary?(): string | null;
  /** The line the user sent, shown briefly near the one it was sent to (`to`; null: the first one), whoever you clicked since. */
  said(text: string, to: string | null): void;
  clock(): number;
}

/** 2026-11-23: a key in her box this recently (ms) counts as you typing now (her kiss / hug gate); the box merely open does not. */
export const TYPING_RECENT_MS = 2_000;

/** The longest line her box holds (src/unbound/input.html). */
const LINE_MAX = 2_000;

export class UnboundTyping {
  private registered = false;
  private opening = 0;
  private typedAt = -Infinity;
  /** Whom the box was last opened for (null: the first one), and when. */
  private boxFor: string | null = null;
  private boxAt = 0;
  private boxRect: Rect | null = null;
  /** 2026-12-23: lines that did not go out and are not in the box yet, each with whom it was for. */
  private back: { line: string; pasted?: PastedMarks; to: string | null; hint?: string; home?: () => void }[] = [];
  /** 2026-12-26: spoken sentences standing in her box, and those returned() has just put together for it: each one's way home. */
  private inBox: (() => void)[] = [];
  private taken: (() => void)[] = [];
  /** Lines the box is waiting for now (it shows the last one until it hears). */
  private waiting = 0;
  constructor(private readonly ports: TypingPorts) {}

  /** A click on her. The page has checked that it was a click (shared/unbound/click.ts); the host checks she is out. */
  click(report: UnboundTouchReport, other?: (value: unknown) => unknown): void {
    if (this.ports.state() !== 'unbound') return;
    if (report.menu) { this.openAt(report.head, true); return; } // I-190: a right click opens the senses panel; it is not a touch
    // I-194: a click that opens the box is wanting to talk, not a touch. It is a touch only while the box is already open, or a press held still (`hold`).
    if (report.hold === true || this.boxOpen) (other ?? ((value: unknown) => this.ports.touch(value)))({ kind: 'click', part: report.part, side: report.side, where: 'unbound', at: this.ports.clock() });
    if (report.hold !== true) this.openAt(report.head);
  }

  /** The shortcut: the box, without a click. Only while she is out. */
  async openFromShortcut(): Promise<void> {
    if (this.ports.state() !== 'unbound') return;
    const ticket = ++this.opening;
    let head: HeadSpot | null = null;
    try { head = await this.ports.askHead(); } catch { head = null; }
    if (ticket !== this.opening || this.ports.state() !== 'unbound') return;
    this.openAt(head);
  }

  /**
   * Enter in the box. `ok: false` keeps the box open and says why. 2026-11-22: the box waits a moment for the control window's word that
   * the line really went out; dropped: the box keeps the line with "没发出去，再试一次" (opened again with it if it closed meanwhile); no word
   * yet: it closes, and a drop that comes later (or no word at all) opens it again with the line (electron/unbound/say-ack.ts).
   * 2026-11-23: the host decides the line's end itself (the request carrying its number was accepted, or it was taken back and is refused
   * from then on), so the box never says "没发出去" about a line that still goes out; still on its way, the line shows near her only once sent.
   */
  async submit(text: unknown, gone: () => boolean = () => false, home?: () => void, marks?: unknown): Promise<{ ok: boolean; hint?: string }> {
    if (this.ports.state() !== 'unbound') { this.close(); return { ok: false, hint: SUBMIT_HINTS.away }; }
    const whole = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
    const { text: line, pasted } = trimMarked(whole, readPastedMarks(marks, whole.length)), part = pasted ? { pasted } : {};
    if (!line) return { ok: false, hint: SUBMIT_HINTS.empty };
    if (line.length > LINE_MAX) return { ok: false, hint: SUBMIT_HINTS.long }; // lines that came back and new words, together too long: nothing is cut off, all stays in the box
    // Spoken sentences standing in the box go out with this line; while it is not sent they are still there, with their way home.
    const mine = home ? [] : this.inBox, stays = () => { this.inBox = [...mine, ...this.inBox]; };
    const way = home ?? (mine.length ? () => { for (const go of mine) go(); } : undefined);
    if (!home) this.inBox = [];
    if (!home) this.typedAt = -Infinity; // 2026-11-23: the keys of the line being sent are not "typing now": her reply to it is never gated by them
    const to = this.recipient();
    // 2026-12-26: written for one who is no longer the one it would go to (she stepped down): not sent on this Enter; the box says whom it is for now.
    if (!home && this.boxRect && this.boxFor !== to) {
      stays(); this.boxFor = to;
      this.ports.input.open(this.boxRect, false, { text: line, hint: SUBMIT_HINTS.moved, moved: true, ...part });
      return { ok: false, hint: SUBMIT_HINTS.moved };
    }
    const outage = this.ports.outage?.() === true;
    const acks = this.ports.acks, tag = acks?.start(heard => this.ended({ line, ...part }, to, heard, way),
      // Sent, but she could not answer (Claude failed): in the box when the user opens it next; nothing opens by itself, she has said why. Known to be out already: she says it once, so this time the box does.
      () => { if (outage) this.refill({ line, ...part }, to, SUBMIT_HINTS.unavailable, way); else if (way && this.ports.state() !== 'unbound') way(); else this.back.push({ line, ...part, to, ...(way ? { home: way } : {}) }); }, !!home);
    let result: SayResult;
    try { result = this.ports.say(line, tag && { ...tag, ...(home ? { spoken: true as const } : {}), ...part }); } catch (error) { if (tag) acks!.forget(tag.line); stays(); throw error; } // the box says it could not send
    if (result === 'unavailable') { if (tag) acks!.forget(tag.line); stays(); return { ok: false, hint: SUBMIT_HINTS.unavailable }; }
    const box = this.opening; // the box as it stands: opened or closed since, its field no longer shows this line
    this.waiting++;
    let heard: SayHeard | null = 'sent';
    try { if (tag) heard = await acks!.wait(tag.line, this.ports.ackWaitMs ?? SEND_DROP_KNOBS.unboundAckWaitMs); } finally { this.waiting--; }
    if (heard && heard !== 'sent') {
      const shows = !gone() && box === this.opening && this.boxOpen && !this.waiting && this.ports.state() === 'unbound';
      if (shows && !this.back.length) { stays(); return { ok: false, hint: SUBMIT_HINTS.dropped }; }
      if (shows) this.close(); // an earlier line came back too: the box opens again with both, in their order
      this.refill({ line, ...part }, to, undefined, way);
      return { ok: false };
    }
    // 2026-11-23: still on its way (null) is not a failure: the box closes, and the line shows near her only once it really went out.
    if (heard === 'sent') this.shown(line, to);
    if (box === this.opening && !gone()) this.close(); // opened again since, or a new page: the next line is being typed in it
    this.giveBack(); // an earlier line came back meanwhile
    return { ok: true };
  }

  /**
   * 2026-12-26: a sentence of voice input for `to`, the one you clicked: her turn, exactly as a line typed to her. What stands in the box
   * stays there; a sentence that does not go out comes back in her box like a typed one. `home`: she or the full screen is not there to take
   * it (now, or while it still waits or stands in the box): the words go back to the small window's input box. Nothing you said is lost.
   */
  async spoken(text: string, to: string, home: () => void): Promise<void> {
    if (this.ports.state() !== 'unbound') { home(); return; }
    const at = () => this.ports.addressee?.get() ?? null, was = at();
    try { this.ports.addressee?.set(to); } catch { /* she left the stage */ }
    if (at() !== to) { home(); return; } // she left the stage: never sent to someone else in her place
    const sending = this.submit(text, () => true, home); // reads whom it is for before its first wait
    if (was !== to) try { this.ports.addressee?.set(was); } catch { /* she left the stage */ }
    const result = await sending;
    if (!result.ok && result.hint) this.refill({ line: text }, to, result.hint, home);
  }

  /** How a line ended after the box stopped waiting (electron/unbound/say-ack.ts, exactly once): shown as said, or back in the box. */
  private ended(said: { line: string; pasted?: PastedMarks }, to: string | null, heard: SayHeard, home?: () => void): void { if (heard === 'sent') this.shown(said.line, to); else this.refill(said, to, undefined, home); }

  private shown(line: string, to: string | null): void { try { this.ports.said(line.slice(0, 200), to === this.ports.primary?.() ? null : to); } catch { /* the line is a courtesy */ } }

  /**
   * A line that did not go out comes back in the box with the hint, beside her head. 2026-12-23: it is kept until it stands in the box. Before,
   * another line closing the box, or one coming back a moment later, dropped it without a word. While a line is still being sent the box is
   * that line's; she went home: it is there the next time the box opens.
   */
  private refill(said: { line: string; pasted?: PastedMarks }, to: string | null, hint?: string, home?: () => void): void {
    if (home && this.ports.state() !== 'unbound') { home(); return; }
    this.back.push({ ...said, to, ...(hint ? { hint } : {}), ...(home ? { home } : {}) }); this.giveBack();
  }

  /** The full screen is gone: every spoken sentence still held here goes to the small window. */
  private sendHome(): void {
    if (this.ports.input.carry?.()) this.inBox = []; // the spoken sentences in the box went with it: not a second time
    const homes = [...this.inBox, ...this.back.flatMap(item => item.home ? [item.home] : [])];
    this.inBox = []; this.back = this.back.filter(item => !item.home);
    for (const home of homes) { try { home(); } catch { /* the window is closing */ } }
  }

  // Resolve the stage's first-seat alias before waiting. The next main character shares the seat, never the queue.
  private recipient(): string | null { return this.ports.addressee?.get() ?? this.ports.primary?.() ?? null; }

  private giveBack(): void {
    if (!this.back.length || this.waiting || this.ports.state() !== 'unbound') return;
    void Promise.resolve().then(() => this.ports.askHead()).catch(() => null).then(head => {
      if (this.waiting || this.ports.state() !== 'unbound' || !this.back.length) return;
      // T-1972: a box open for someone else is left as it is (the next Enter would send what stands in it to the line's one); the line waits.
      // (`returned` below takes only the lines of the one the box is for.)
      if (!this.boxOpen) try { this.ports.addressee?.set(this.back[0].to === this.ports.primary?.() ? null : this.back[0].to); } catch { /* she left the stage: the box is the first one's */ }
      const first = this.back[0];
      if (!this.boxOpen && first.home && (this.recipient()) !== first.to) { this.back.shift(); first.home(); this.giveBack(); return; } // she left
      const refill = this.returned();
      if (refill) this.openAt(head, false, refill);
    });
  }

  /** The lines that came back for the one the box is for now, in the order they were sent; none: undefined. */
  private returned(): BoxRefill | undefined {
    const to = this.recipient(), mine: typeof this.back = [];
    let room = LINE_MAX;
    for (const item of this.back) { if (item.to !== to) continue; room -= item.line.length + 1; if (mine.length && room < 0) break; mine.push(item); } // more than one box holds: the rest next time
    if (!mine.length) return undefined;
    this.back = this.back.filter(item => !mine.includes(item));
    this.taken = mine.flatMap(item => item.home ? [item.home] : []);
    return { ...joinMarked(mine.map(item => ({ text: item.line, pasted: item.pasted })), ' '), hint: mine.find(item => item.hint)?.hint ?? SUBMIT_HINTS.dropped, ...(this.boxOpen && !(this.boxFor !== to && this.typedAt >= this.boxAt) ? { keep: true as const } : {}) }; // T-1972: words typed for someone else do not go along
  }

  /** Esc. A line that waited while the box was someone else's comes up now. */
  cancel(): void {
    const was = this.recipient();
    this.inBox = []; // Esc: you dropped what stood there
    this.close();
    if (this.back.some(item => item.to !== was)) this.giveBack();
  }

  /** Every change of state: the shortcut lives exactly while she is out; the box never outlives her. */
  modeChanged(state: UnboundState): void {
    if (state === 'unbound') {
      if (!this.registered) this.registered = this.ports.shortcut.register(TYPING_SHORTCUT, () => { void this.openFromShortcut(); });
      return;
    }
    this.sendHome();
    if (this.registered || state === 'normal') { try { this.ports.shortcut.unregister(TYPING_SHORTCUT); } catch { /* already gone */ } this.registered = false; }
    this.close();
    if (state === 'normal') this.ports.input.destroy();
  }

  get shortcutActive(): boolean { return this.registered; }
  /** Step 4: her input box is open (you are typing to her): her own life yields to you. */
  get boxOpen(): boolean { try { return this.ports.input.isOpen?.() === true; } catch { return false; } }
  /** 2026-11-23 (the box had come back open with a line that had not gone out, and nobody typed): a key went in just now. */
  typed(emptied = false): void { this.typedAt = this.ports.clock(); if (emptied) this.inBox = []; } // deleted by you: it goes nowhere
  /** You are typing to her now: the box is open and a key went in within TYPING_RECENT_MS. */
  get typingNow(): boolean { return this.typedWithin(TYPING_RECENT_MS); }
  /** The box is open and a key went in within `ms` (her answer to a touch waits longer than her kiss does: knobs boxTypingMs). */
  typedWithin(ms: number): boolean { const now = this.ports.clock(); return this.boxOpen && now >= this.typedAt && now - this.typedAt < ms; }

  quit(): void {
    this.sendHome();
    try { this.ports.shortcut.unregister(TYPING_SHORTCUT); } catch { /* quitting */ }
    this.registered = false;
    this.ports.input.destroy();
  }

  private close(): void { this.boxRect = null; this.opening++; try { this.ports.input.close(); } catch { /* a closing window */ } }

  private openAt(head: HeadSpot | null, panel = false, refill?: BoxRefill): void {
    const window = this.ports.window();
    if (!window) {
      const homes = this.taken; this.taken = [];
      if (refill) this.back.unshift({ line: refill.text, ...(refill.pasted ? { pasted: refill.pasted } : {}), to: this.recipient(), ...(homes.length ? { home: () => { for (const home of homes) home(); } } : {}) });
      return;
    }
    refill ??= this.returned(); // whatever opens the box, a line that came back is in it
    const homes = this.taken; this.taken = [];
    this.inBox.push(...homes);
    const spot = head ? { x: window.x + head.x, y: window.y + head.y, r: head.r } : null;
    const beside = placeInputBox(spot, window, panel ? INPUT_PANEL_SIZE : INPUT_BOX_SIZE);
    const rect = this.ports.room?.place('box', beside, window, spot) ?? beside;
    this.opening++;
    this.boxFor = this.recipient();
    this.boxAt = this.ports.clock();
    const at = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    this.boxRect = at;
    if (refill) this.ports.input.open(at, panel, refill);
    else if (panel) this.ports.input.open(at, true);
    else this.ports.input.open(at);
  }
}
