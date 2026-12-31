/**
 * I-197: in a call, from the moment the user's line is handed to her until her VOICE actually starts (text that
 * arrived without a sound yet still counts as not answered), a clear line the user adds is joined to the first one and the two are
 * answered together. This file only keeps that window; electron/voice/voice-chat-host.ts and voice-conversation-session.ts act on it.
 *
 * - `handed` opens the window for one call leg; `voiced` (the reading window's "this sentence is audible", noteReplySpeechHeard
 *   'start') closes it. With no reading in the call (read-aloud off) her first visible character closes it instead.
 * - While it is open there is nothing of hers to interrupt: what the user says goes on with their line, however short (`unanswered`, 2026-12-26,
 *   docs/claude/2026-12-26-help-card-voice.md). Her short filler sound only holds back a clip that sounds like it (echo guard).
 * - The user may go on before their first line is even recognized: a speech-start belongs to the clip cut next (`clip`), and one that came after
 *   the first line's clip is the line on its way.
 * - A reply fully written but not yet sounding is held up to `holdMs` (`hold`): her voice starts (it stands), an add-on comes
 *   (it is dropped: never read, shown or archived), or the time runs out (it stands).
 * - One journal row per add-on: the gap since the first line was handed over, whether its request had been written, how many
 *   characters she wrote that were never voiced. Numbers and a flag only.
 * - Words begun in the moment her voice began were on their way too (2026-12-26, docs/claude/2026-12-26-call-onset.md). The window knows them only a
 *   little later, so for `onsetMs` after her first sound a reply is not settled yet: `onWay(true)` keeps it waiting, 'sure' opens the window again
 *   for that one clip and no other, anything else closes it as before. What the window made of the clip travels with the clip itself (`mark`), so it
 *   can neither be taken for another one nor be forgotten when the call ends meanwhile.
 * Electron-free; tests pass a fake clock and timers.
 */
import { VOICE_CALL_KNOBS } from '../../../shared/behaviors/voice-call/knobs';
import type { OnWayWords } from '../../../shared/behaviors/interrupt/judge';
import type { VoiceCallTimers } from './controller';

export type AddOnHold = 'voiced' | 'add-on' | 'timeout' | 'stopped' | 'none';
export interface AddOnJournalRow { gapMs: number; written: boolean; dropped: number }
export interface CallAddOnPorts {
  now(): number;
  /** A call is on and this window owns it. */
  inCall(owner: string): boolean;
  timers?: VoiceCallTimers;
  journal?(row: AddOnJournalRow): void;
  knobs?: { addOn: { holdMs: number } };
}

interface Reply {
  owner: string; handedAt: number; answered: boolean; asked: boolean; addOnAt: number | null; hold: ((verdict: AddOnHold) => void) | null;
  /** Her voice started while a line the user began earlier was still on its way: the window stays open until that line is settled. */
  deferred: boolean; deferTimer: unknown; joining: boolean;
  /** Her voice has only just begun: what the user had begun by then may still be told of (the timer that ends this). */
  onset: unknown;
  /** The window was closed and is open again for the clip begun as her voice began: whatever else is heard meanwhile is said over her. */
  again: boolean;
  /** Her voice was heard saying it. */
  sounded: boolean;
  /** Her words of it stand in front of the user, though no voice came yet (the sound device sleeps: they stopped waiting for it). */
  readable: boolean;
}
/** What the window says of a clip begun as her voice began (VoicePcmSubmission.onWay), what she was saying then, and in which call. */
export interface OnWayClip extends OnWayWords { readonly call: number }
/** The same, of no call. Unreadable: not sure. */
export function unmarked(value: unknown, herText: string): OnWayClip {
  const said = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { sure: said.sure === true, ...(said.alone === true ? { alone: true } : {}), ...(said.over === true ? { over: true } : {}), ...(said.aside === true ? { aside: true } : {}), ...(said.beside === true ? { beside: true } : {}), ...(said.during === true ? { during: true } : {}), ...(said.clear === true ? { clear: true } : {}), ...(said.talk === 'user' || said.talk === 'unclear' ? { talk: said.talk } : {}),
    herStart: typeof herText === 'string' ? herText : '', call: -1 };
}
/** After her first sound: the user's reaction, the time to know it for words, and their way here. */
const ONSET_MS = 900;
/** Longest those words are waited for once they are known (the window collects at most `onWay.maxMs`). */
const ONSET_WORDS_MS = VOICE_CALL_KNOBS.onWay.maxMs + 1_000;
const LIMIT = 8;
/** Her short sound is still in the room this long after it ended (the speaker's own delay and the room). */
const SHORT_SOUND_TAIL_MS = 300;

export class CallAddOn {
  private readonly replies = new Map<string, Reply>();
  private fillerOn = false;
  /** When her last short sound began, and ended. */
  private fillerFrom = -Infinity;
  private fillerTo = -Infinity;
  /** When the user last began to talk (the window's verified speech-start), not yet cut as a clip; null: nobody talks. */
  private speechAt: number | null = null;
  /** When the user began the clip being recognized now. */
  private clipAt: number | null = null;
  /** The clip being recognized now was begun as her voice began. */
  private way: OnWayClip | null = null;
  /** Which call it is: a clip of one that was hung up, or left at a character switch, is nothing of the next. */
  private calls = 0;
  private readonly timers: VoiceCallTimers;
  constructor(private readonly ports: CallAddOnPorts) {
    this.timers = ports.timers ?? { set: (callback, ms) => { const handle = setTimeout(callback, ms); (handle as { unref?: () => void }).unref?.(); return handle; }, clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  }

  /** A call leg's line was handed to her (the voice host's dispatch began). Outside a call nothing opens. */
  handed(replyId: string, owner: string): void {
    if (!this.call(owner)) return;
    this.replies.set(replyId, { owner, handedAt: this.ports.now(), answered: false, asked: false, addOnAt: null, hold: null, deferred: false, deferTimer: null, joining: false, onset: null, again: false, sounded: false, readable: false });
    if (this.replies.size > LIMIT) this.done(this.replies.keys().next().value!);
  }
  /**
   * The user began to talk (verified speech-start in the call's window): a line begun before her voice started belongs to the add-on even
   * if it is recognized after her first sound (dev journal 2026-11-23 22:29), also when it began before the line before it was handed to her.
   */
  speechStart(): void { this.speechAt = this.ports.now(); }
  /** What the user began to say was cut and is being recognized. `way`: it was begun as her voice began. */
  clip(way: OnWayClip | null = null): void { this.clipAt = this.speechAt; this.speechAt = null; this.way = way; }
  /** A clip arrives with the window's word that it was begun as her voice began (`herText`: what she is saying). Null: no such word. */
  mark(value: unknown, herText: string): OnWayClip | null {
    return value && typeof value === 'object' ? { ...unmarked(value, herText), call: this.calls } : null;
  }
  /** The call such a clip was said in is still on: without it nothing in it is the user's word to her. */
  stands(way: OnWayClip, owner: string): boolean { return way.call === this.calls && this.call(owner); }
  /**
   * The call's window about words that may have been begun as her voice began: true, some; false, nothing; 'sure' / 'unsure', whose they are (their clip
   * follows, and says so itself: `mark`).
   */
  onWay(value: unknown): boolean {
    if (value !== true && value !== false && value !== 'sure' && value !== 'unsure') return false;
    for (const [id, reply] of this.replies) {
      if (reply.onset === null) continue;
      if (value === true) { this.timers.clear(reply.onset); reply.onset = this.timers.set(() => this.settleOnset(reply), ONSET_WORDS_MS); continue; }
      if (value === 'sure') { this.timers.clear(reply.onset); reply.onset = null; reply.answered = false; reply.again = true; this.defer(id, reply); continue; }
      this.settleOnset(reply);
    }
    return true;
  }
  /** It was recognized and goes on as the user's words (`heard` when it joins a line): it is not on its way any more. */
  words(): void {
    if (this.way?.sure) for (const reply of this.replies.values()) reply.again = false; // the line the window was opened for: it joins
    this.clipAt = this.way = null;
  }
  /**
   * What the user began to say came to nothing as a line (no words, noise, a held clip, a voiceprint refusal): her voice that started
   * meanwhile now counts, as if it had started then.
   */
  settled(): void {
    const sure = this.way?.sure === true;
    this.way = null;
    if (this.clipAt !== null) this.clipAt = null; else this.speechAt = null;
    for (const [id, reply] of this.replies) if (reply.deferred && ((sure && reply.again) || !this.waiting(reply))) this.release(id, reply);
  }
  /** Her first visible character of this leg: answered only when the call does not read it aloud (no voice to wait for). */
  firstChar(replyId: string, reading: boolean): void { if (!reading) this.answer(replyId, 'voiced'); }
  /** The reading window says a sentence of this reply is audible now: her voice started, the window closes. */
  voiced(replyId: unknown): void {
    const reply = typeof replyId === 'string' ? this.replies.get(replyId) : undefined;
    if (reply) reply.sounded = true;
    if (!reply || reply.answered || reply.deferred) return;
    if (this.waiting(reply)) { this.defer(replyId as string, reply); return; }
    reply.answered = true;
    reply.onset = this.timers.set(() => this.settleOnset(reply), ONSET_MS);
  }
  /** Her words of this reply do not wait for her voice any more: the user can read them. The window stays as it is (a line now still joins); they count as said. */
  readable(replyId: unknown): void { const reply = typeof replyId === 'string' ? this.replies.get(replyId) : undefined; if (reply) reply.readable = true; }
  /** Her short filler sound ("嗯……") is sounding or stopped: while the window is open only it counts as her voice. */
  filler(on: boolean): void {
    if (on === true && !this.fillerOn) this.fillerFrom = this.ports.now(); else if (on !== true && this.fillerOn) this.fillerTo = this.ports.now();
    this.fillerOn = on === true;
  }

  /** The window is open for this leg: in a call, handed over, voice not started yet. */
  open(replyId: string): boolean {
    const reply = this.replies.get(replyId);
    return !!reply && !reply.answered && (!reply.again || this.way?.sure === true) && this.call(reply.owner);
  }
  /** Her voice has only just begun for this leg: words the user had begun by then may still join. */
  beginning(replyId: string): boolean { const reply = this.replies.get(replyId); return !!reply && (reply.onset !== null || reply.again); }
  /** Some call leg is still unanswered: her reply's voice is silent now. */
  silent(): boolean { for (const id of this.replies.keys()) if (this.open(id)) return true; return false; }
  /**
   * For the interruption gate: her reply has not begun, so nothing the user says interrupts it (null: it has, or no call). `short`: the clip can have
   * her short sound in it; `sounding`: her voice did begin, after the user had started to talk.
   */
  unanswered(): { short: boolean; sounding: boolean } | null {
    if (!this.silent()) return null;
    const at = this.clipAt;
    return { short: this.fillerOn || (at !== null && at >= this.fillerFrom && at <= this.fillerTo + SHORT_SOUND_TAIL_MS), sounding: [...this.replies.values()].some(reply => reply.deferred) };
  }
  /** Whether anything of hers can be heard: while her reply is silent, only her filler sound. */
  herVoice(otherwise: () => boolean): boolean {
    if (this.silent()) return this.fillerOn;
    try { return otherwise() === true; } catch { return false; }
  }

  /**
   * An add-on was heard for this leg (the session asks to merge it). True when the leg is in its window; the leg is then dropped
   * when its stream ends (a written-but-silent reply waiting in `hold` is released at once).
   */
  request(replyId: string): boolean {
    const reply = this.replies.get(replyId);
    if (!reply || !this.open(replyId)) return false;
    reply.asked = true; reply.addOnAt ??= this.ports.now();
    reply.hold?.('add-on');
    return true;
  }
  /** A line was heard for this leg: true (and its arrival noted for the journal) when the leg is in its window. */
  heard(replyId: string): boolean {
    const reply = this.replies.get(replyId);
    if (!reply || !this.open(replyId)) return false;
    reply.addOnAt ??= this.ports.now();
    reply.joining = true; // the line is here: her voice may not close the window before the merge is requested
    return true;
  }
  /** The add-on joined the request before it was written (no drop). */
  absorbed(replyId: string): void { const reply = this.replies.get(replyId); if (reply) reply.joining = false; this.join(replyId, false, 0); }
  /** An add-on was asked for this leg. */
  asked(replyId: string): boolean { return this.replies.get(replyId)?.asked === true; }

  /**
   * The leg's stream ended. Not in the window: 'none'. An add-on was asked: 'add-on' at once. Not read aloud: 'none'. Otherwise
   * wait for her voice ('voiced'), an add-on ('add-on'), the stop of the leg ('stopped') or `holdMs` ('timeout').
   */
  hold(replyId: string, signal: AbortSignal, reading: boolean): Promise<AddOnHold> {
    const reply = this.replies.get(replyId);
    if (!reply || (!(reply.again && this.call(reply.owner)) && !this.open(replyId) && reply.onset === null)) return Promise.resolve('none');
    if (reply.asked) return Promise.resolve('add-on');
    if (!reading) return Promise.resolve('none');
    if (signal.aborted) return Promise.resolve('stopped');
    const ms = Math.max(0, (this.ports.knobs ?? VOICE_CALL_KNOBS).addOn.holdMs);
    return new Promise<AddOnHold>(resolve => {
      let timer: unknown = null;
      const finish = (verdict: AddOnHold) => {
        if (reply.hold !== finish) return;
        reply.hold = null; signal.removeEventListener('abort', stop);
        if (timer !== null) this.timers.clear(timer);
        resolve(verdict);
      };
      const stop = () => finish('stopped');
      reply.hold = finish;
      signal.addEventListener('abort', stop, { once: true });
      // Once her voice started with a line still on its way, the window ends with that line's own wait (`defer`), not with this one.
      timer = this.timers.set(() => { if (!reply.deferred) finish('timeout'); }, ms); // (an onset ends by its own timer)
    });
  }

  /** Her voice has said some of it, and nothing the user said asked for more: hung up now, it counts as said. */
  said(replyId: string): boolean { return this.replies.has(replyId) && !this.unsaid(replyId); }
  /** The other way about, for a leg of a call only: she has written, but you have neither heard nor been shown any of it yet (or you asked for more). */
  unsaid(replyId: string): boolean { const reply = this.replies.get(replyId); return !!reply && (!(reply.sounded || reply.readable) || reply.asked); }

  /** The leg was dropped for an add-on after its request was written: one journal row. */
  dropped(replyId: string, chars: number): void { this.join(replyId, true, chars); }
  /** The leg ended: its window is gone. */
  done(replyId: string): void {
    const reply = this.replies.get(replyId);
    if (reply?.deferTimer != null) this.timers.clear(reply.deferTimer);
    if (reply && reply.onset !== null) { this.timers.clear(reply.onset); reply.onset = null; }
    reply?.hold?.('stopped'); this.replies.delete(replyId);
  }
  /** Hang-up: nothing carries over. */
  clear(): void { for (const id of [...this.replies.keys()]) this.done(id); this.calls++; this.fillerOn = false; this.speechAt = this.clipAt = this.way = null; this.fillerFrom = this.fillerTo = -Infinity; }

  private join(replyId: string, written: boolean, dropped: number): void {
    const reply = this.replies.get(replyId);
    if (!reply) return;
    const at = reply.addOnAt ?? this.ports.now();
    try { this.ports.journal?.({ gapMs: Math.max(0, Math.round(at - reply.handedAt)), written, dropped: Math.max(0, Math.floor(dropped)) }); } catch { /* a record only */ }
  }
  private answer(replyId: string, verdict: AddOnHold): void {
    const reply = this.replies.get(replyId);
    if (!reply || reply.answered || reply.deferred) return;
    if (this.waiting(reply)) { this.defer(replyId, reply); return; }
    reply.answered = true;
    reply.hold?.(verdict);
  }
  /** A line is on its way for this leg: the user began it before her voice started (and not long ago), or it is already joined. */
  private waiting(reply: Reply): boolean {
    if (reply.asked) return false;
    if (reply.joining) return true;
    const at = this.speechAt ?? this.clipAt; // the first line's own clip is over when it is handed (`words`): this one came after it
    return at !== null && this.ports.now() - at < Math.max(0, (this.ports.knobs ?? VOICE_CALL_KNOBS).addOn.holdMs);
  }
  /** Her voice started but the window stays open; it ends by the line's arrival, its settling, or the same wait as a silent written reply. */
  private defer(replyId: string, reply: Reply): void {
    reply.deferred = true;
    const ms = Math.max(0, (this.ports.knobs ?? VOICE_CALL_KNOBS).addOn.holdMs);
    reply.deferTimer = this.timers.set(() => { reply.deferTimer = null; this.release(replyId, reply); }, ms);
  }
  /** Nothing was on its way as her voice began: her reply stands from its first sound. */
  private settleOnset(reply: Reply): void {
    if (reply.onset === null) return;
    this.timers.clear(reply.onset); reply.onset = null;
    reply.hold?.('voiced');
  }
  private release(replyId: string, reply: Reply): void {
    if (reply.deferTimer != null) { this.timers.clear(reply.deferTimer); reply.deferTimer = null; }
    reply.deferred = reply.joining = reply.again = false;
    if (this.replies.get(replyId) !== reply || reply.answered) return;
    reply.answered = true;
    reply.hold?.('voiced');
  }
  private call(owner: string): boolean { try { return this.ports.inCall(owner) === true; } catch { return false; } }
}
