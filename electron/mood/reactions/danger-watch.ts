import type { JudgedDanger } from '../../../shared/safety';
import { keepLast, readDangerAnswer } from '../../../shared/safety';
import type { ReactionTimers } from './host-ports';
import { NotYet } from './not-yet';

/** I-313: what was added to a message after 「我现在安全」 was clicked (electron/safety/went-on.ts): asked by itself, under a name of its own. */
export interface AddedWords { readonly id: string; readonly text: string; readonly before: string }
/** `before` stands with what was said lately, the last of it: the judge's rule is that those words were counted already and only explain the new ones. */
export const withBefore = (recent: string, before = ''): string => before.trim() ? `${recent.trim()}\n用户（这条消息的前半，已经算过）：「${before.replace(/\s+/gu, ' ').trim().slice(-200)}」`.trim() : recent;

/** A message whose danger is asked without her reactions: they are not wanted now, or a newer message took them over before it was asked. */
export interface DangerOnly {
  readonly id: string;
  /** The message this is a reading of, where that has an id of its own (reread.ts). */
  readonly of?: string;
  readonly characterId: string;
  readonly text: string;
  /** What the user had said in the same message before that: to understand it by, not to be read again (AddedWords). */
  readonly before?: string;
  readonly openedAt: number;
  firstCharAt: number | null;
}
interface Asked { readonly controller: AbortController; timeout: unknown }

export interface DangerWatchOptions {
  /** The safety part hears of each message exactly once: its reading, or null (it was not read, whatever the reason; it then reads with its own wide net, electron/safety/two-nets.ts). */
  tell(id: string, level: JudgedDanger | null): void;
  /** Nobody has read it `timeoutMs` after the user sent it, whatever stands before it; `tell` still comes (not-yet.ts). Absent: whoever asks keeps that time by itself. */
  late?(id: string): void;
  /** When a message opened at `openedAt` may be asked (beside her reply on a ready process, else after her first character). */
  dueAt(only: DangerOnly): number;
  /** It is due: make the call (`begin` is called with it), or not. */
  ask(only: DangerOnly): void;
  /** The call for `id` is really asked now (true), or has to wait for the process first (false). */
  asking?(id: string, really: boolean): void;
  /** How long one call is waited for, for the danger in it; from when it is really asked, not from when it got into the row (warm-queue.ts). */
  readonly timeoutMs: number;
  readonly clock: () => number;
  readonly timers: ReactionTimers;
}

/**
 * I-117: the danger reading of each message, apart from her reactions to it (docs/claude/2026-12-26-danger-judge-alone.md). It rides on the
 * reactions' one haiku call when there is one; it outlives them (a newer message, or their own shorter wait, ends the reactions, not this); and
 * where they are not asked for at all it has the call to itself. Each message is asked about at most once either way, and the safety part is told once what became of it.
 * It keeps ids and the character; the message only until it is asked. A late reading is told by the message's id: the safety part
 * (shared/safety/state.ts) knows when that was said, and that night's 「我现在安全」 still holds.
 */
export class DangerWatch {
  private readonly due = new Map<string, { only: DangerOnly; timer: unknown }>();
  private readonly asked = new Map<string, Asked>();
  /** Messages the safety part has not heard of yet. */
  private readonly open = new Set<string>();
  private readonly notYet: NotYet | null;
  /** When a message came to the door, while it waits there. */
  private readonly door = new Map<string, number>();
  constructor(private readonly options: DangerWatchOptions) {
    this.notYet = options.late ? new NotYet({ soonMs: options.timeoutMs, clock: options.clock, timers: options.timers, late: id => { options.late!(id); } }) : null;
  }

  /** The user has sent message `id`; it may wait before it is taken (her last reply still ends). */
  came(id: string): void { if (this.door.has(id)) return; this.door.set(id, this.options.clock()); keepLast(this.door, 64); }
  /** A message has come: from here on it ends in one word to the safety part. */
  took(id: string): void { this.open.add(id); this.notYet?.wait(id, this.door.get(id) ?? this.options.clock()); this.door.delete(id); }
  private told(id: string, level: JudgedDanger | null): void { if (this.open.delete(id)) { this.notYet?.stop(id); this.options.tell(id, level); } }

  /** Ask about this message, danger only, as soon as it may be. */
  later(only: DangerOnly): void {
    this.forget(only.id);
    const wait = Math.max(0, this.options.dueAt(only) - this.options.clock());
    this.due.set(only.id, { only, timer: this.options.timers.set(() => {
      this.due.delete(only.id);
      if (this.options.dueAt(only) > this.options.clock()) this.later(only); // the ready process went away meanwhile
      else this.options.ask(only);
    }, wait) });
  }
  /** Her reply to it showed its first character. */
  firstChar(id: string): void {
    const waiting = this.due.get(id)?.only;
    if (!waiting || waiting.firstCharAt !== null) return;
    waiting.firstCharAt = this.options.clock();
    this.later(waiting);
  }

  /** The call for message `id` begins, with the danger question in it. */
  begin(id: string, controller: AbortController): void {
    this.asked.set(id, { controller, timeout: null });
    this.start(id);
  }
  /** It only waits for the process now: no time runs out. */
  wait(id: string): void {
    const asked = this.asked.get(id);
    if (asked && asked.timeout !== null) { this.options.timers.clear(asked.timeout); asked.timeout = null; this.options.asking?.(id, false); }
  }
  /** It is really asked: it has all its time from here. */
  start(id: string): void {
    this.wait(id);
    const asked = this.asked.get(id);
    if (!asked) return;
    asked.timeout = this.options.timers.set(() => { this.lost(id); asked.controller.abort(); }, this.options.timeoutMs);
    this.options.asking?.(id, true);
  }
  /** The call for `id` is still waited for: whoever is done with the rest of it must not stop it. */
  holds(id: string): boolean { return this.asked.has(id); }
  answered(id: string, raw: string): void {
    // Whoever the chat is with by now: it says how the user is, not how a character takes it.
    if (this.over(id)) this.told(id, readDangerAnswer(raw));
  }
  /** No answer will come, or nobody will ask. */
  lost(id: string): void { this.forget(id); this.over(id); this.told(id, null); }
  private over(id: string): Asked | null {
    const asked = this.asked.get(id);
    if (!asked) return null;
    this.asked.delete(id);
    if (asked.timeout !== null) this.options.timers.clear(asked.timeout);
    return asked;
  }
  /** Switched off, or quitting: nothing more is asked, and what is still out is not read. */
  stop(): void {
    for (const [id, { controller }] of [...this.asked]) { this.lost(id); controller.abort(); }
    for (const id of [...this.open, ...this.due.keys()]) this.lost(id);
  }
  /** Not wanted any more, and nobody is told: it is not asked, nor when it only waits for the process; a call that runs is let run (stopping it ends the process), and its answer is nobody's. */
  withdraw(id: string): void {
    this.forget(id);
    this.open.delete(id);
    this.notYet?.stop(id);
    const asked = this.asked.get(id);
    if (asked && asked.timeout === null) { this.asked.delete(id); asked.controller.abort(); }
  }
  private forget(id: string): void {
    const waiting = this.due.get(id);
    if (waiting) this.options.timers.clear(waiting.timer);
    this.due.delete(id);
  }
}
