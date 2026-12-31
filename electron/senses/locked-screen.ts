/**
 * The screen is locked while her microphone is on (a call, 语音输入 left on, listening for her name) or her camera is, with or without the other
 * (and the same for the camera alone).
 *  - The user locked it (Win+L, the Start menu): the microphone and the camera close at once and come back when it is unlocked. Nothing is
 *    hung up, no switch is touched, so what was off (or held by a "别看") is still off afterwards.
 *  - The computer locked itself because nobody touched it (you talk to her while cooking): she goes on hearing and seeing, as before. What is
 *    turned on behind that lock cannot be told from somebody else's doing: everything rests until it is unlocked.
 *  - It cannot be told (also: the computer slept behind its own lock and somebody woke it): as if the user had locked it.
 * How it is told: at the moment of the lock, and only while the microphone or the camera is on, the system is asked ONCE how long ago the keyboard or mouse
 * was touched. That number is compared here and forgotten: never stored, sent, logged or told to her.
 * An "unlocked" the system never sent: while it is locked, the system is asked now and then whether it still is (yes or no, nothing about who
 * touched what). "Not any more" is believed only from a system that said "locked" during this same lock; otherwise it waits for the event.
 * No Electron here: electron/wiring/call-locked-wiring.ts gives the ports.
 */
import type { PresenceView } from '../../shared/behaviors/user-activity/interface';

/** Touched within this many seconds before the lock: the user locked it (the approved plan: 一分钟以内算自己锁的). */
export const OWN_LOCK_WITHIN_S = 60;

/** How often a locked screen is asked whether it still is. */
export const STILL_LOCKED_EVERY_MS = 5000;

/** Not known to be there: her own openings wait (electron/brain/opening-host.ts), a reminder the user set does not. */
const NOT_THERE: PresenceView = Object.freeze({ presence: 'away', interrupt: 'no', source: 'input', why: 'not-known' });
/** Whether the user can be spoken to: nobody while the microphone and the camera rest, also with 「知道你是不是在忙」 off. */
export const presenceWhileLocked = (seen: PresenceView | null, rests: boolean): PresenceView | null => rests && seen?.interrupt !== 'no' ? NOT_THERE : seen;

export type LockEvent = 'lock-screen' | 'unlock-screen' | 'suspend' | 'resume';

/** A stretch in which nothing was heard from the user in a call, or nothing was seen of them (Unix ms). */
export interface UnheardSpan { readonly from: number; readonly to: number }

/**
 * Who locked it. `idleSeconds`: what the system answered (null: no answer). `awakeSeconds`: how long the computer has been awake when it slept
 * before this (null: it did not sleep). Untouched since before the sleep: the number counts the sleep too and tells nothing.
 */
export function lockedBy(idleSeconds: number | null, awakeSeconds: number | null = null): 'user' | 'computer' {
  if (idleSeconds === null || !Number.isFinite(idleSeconds) || idleSeconds <= OWN_LOCK_WITHIN_S) return 'user';
  return awakeSeconds !== null && idleSeconds + 1 >= awakeSeconds ? 'user' : 'computer';
}

export interface LockedScreenPorts {
  on(event: LockEvent, then: () => void): void;
  /** Whole seconds since the last keyboard or mouse input. Asked once per lock, only while `hears()` or `camera()`. */
  idleSeconds(): number;
  /** Is the screen locked now? null: the system does not say. */
  stillLocked?(): boolean | null;
  /** Calls `look` every STILL_LOCKED_EVERY_MS until the returned function is called. */
  every?(look: () => void): () => void;
  /** Her microphone is switched on (a call, 语音输入, listening for her name: all of them are this one switch). */
  hears(): boolean;
  /** What her camera is on for (cameraUses): the switch counts, so also while it is still opening, or held (`cameraHeld`). */
  camera?(): readonly CameraUse[];
  /** She sees the user with it: not only a snapshot, and not held by a "别看". */
  sees?(): boolean;
  /** Which call is on (when it began), or null. */
  call(): number | null;
  /** Close the microphone and the camera (true), or let what is still switched on open again (false). */
  rest(on: boolean): void;
  now(): number;
}

/**
 * Each of them is a thing of its own: 「姿势识别」 stays on this computer, 「发图片」 leaves it. So the one turned on beside the other behind the computer's
 * own lock is new there, though the camera was open already.
 */
export type CameraUse = 'pose' | 'pictures' | 'snapshot';
const ANY_USE: readonly CameraUse[] = ['pose', 'pictures', 'snapshot'];
/** From the switches as they stand. Sharing with neither switch named (older settings) sends pictures. */
export function cameraUses(state: { cameraSharing?: boolean; cameraLocal?: boolean; cameraImages?: boolean } | null | undefined, snapshot: boolean): readonly CameraUse[] {
  const on = state?.cameraSharing === true, pose = on && state.cameraLocal === true;
  return ANY_USE.filter(use => use === 'pose' ? pose : use === 'pictures' ? on && (state.cameraImages === true || !pose) : snapshot);
}

type Sense = 'microphone' | CameraUse;

export class LockedScreen {
  private locked = false;
  /** Who locked it; null: not locked, or it was locked while nothing heard (then nobody was asked). */
  private who: 'user' | 'computer' | null = null;
  private closed = false;
  /** The system itself said "locked" since this lock began: its later "no" means something. */
  private saidLocked = false;
  private stopLooking: (() => void) | null = null;
  private asleep = false;
  private wokeAt: number | null = null;
  private began: { at: number; call: number | null; seen: boolean } | null = null;
  private span: (UnheardSpan & { call: number }) | null = null;
  private blind: UnheardSpan | null = null;
  /** What was on when `who` was told. */
  private about: readonly Sense[] = [];

  constructor(private readonly ports: LockedScreenPorts) {
    ports.on('lock-screen', () => this.lock());
    ports.on('unlock-screen', () => this.unlock());
    ports.on('suspend', () => { this.asleep = true; });
    ports.on('resume', () => { this.asleep = false; this.wokeAt = ports.now(); this.woke(); });
  }

  /** The microphone and the camera are closed because the user locked the screen. */
  get resting(): boolean { return this.closed; }

  private lock(): void {
    this.locked = true;
    this.saidLocked = false; // a lock begins: what the system said before it counts for nothing
    this.stopLooking ??= this.ports.every?.(() => this.look()) ?? null;
    this.look();
    if (this.closed) return; // closed already, and it stays so: also when an "unlocked" was missed in between
    this.who = null; this.about = this.on();
    if (!this.about.length) return; // nothing hears or sees: the system is not asked
    this.who = this.asleep ? 'user' : lockedBy(this.idle(), this.wokeAt === null ? null : (this.ports.now() - this.wokeAt) / 1000);
    if (this.who === 'user') this.close();
  }

  /** A switch may have changed: a microphone or a camera turned on behind a locked screen stays closed until it is unlocked, whoever locked it. */
  switched(): void {
    if (!this.locked || this.closed) return;
    const on = this.on();
    if (on.length && (this.who === null || on.some(sense => !this.about.includes(sense)))) { this.close(); return; }
    this.about = on; // what was told about this lock was about what was on: turned off and on again, it is new
  }

  /** Awake again behind the computer's own lock: who woke it cannot be told. */
  private woke(): void { if (this.who === 'computer') { this.who = null; this.switched(); } }

  private look(): void {
    if (!this.locked) return;
    const now = this.still();
    if (now === true) this.saidLocked = true;
    else if (now === false && this.saidLocked) this.unlock();
  }

  private unlock(): void {
    this.locked = false; this.who = null; this.wokeAt = null; this.saidLocked = false;
    this.stopLooking?.(); this.stopLooking = null;
    if (!this.closed) return;
    this.closed = false;
    const began = this.began, to = this.ports.now(); this.began = null;
    if (began && began.call !== null && began.call === this.call()) this.span = { from: this.span?.call === began.call ? this.span.from : began.at, to, call: began.call };
    if (began?.seen && this.sees()) this.blind = { from: began.at, to };
    this.ports.rest(false);
  }

  private close(): void { this.closed = true; this.began = { at: this.ports.now(), call: this.call(), seen: this.sees() }; this.ports.rest(true); }

  /** Told once, on the call's next turn: from when to when nothing was heard. Another call has nothing of it. */
  takeUnheard(): UnheardSpan | null {
    const span = this.span; this.span = null;
    return span && span.call === this.call() ? { from: span.from, to: span.to } : null;
  }

  /** For the user's next turn, spoken or typed: the last stretch in which nothing was seen of them. A camera off or held by now: nothing to tell, now or later. */
  unseen(): UnheardSpan | null {
    if (this.blind && !this.sees()) this.blind = null;
    return this.blind;
  }
  /** She was told of it: never again. A stretch that came after it waits for its own turn. */
  toldUnseen(span: UnheardSpan | null): void { if (span && this.blind === span) this.blind = null; }

  private on(): readonly Sense[] { return [...this.hears() ? ['microphone' as const] : [], ...this.camera()]; }
  private camera(): readonly CameraUse[] { try { return this.ports.camera?.() ?? []; } catch { return ANY_USE; } }
  private sees(): boolean { try { return this.ports.sees?.() === true; } catch { return false; } }
  private hears(): boolean { try { return this.ports.hears() === true; } catch { return true; } }
  private idle(): number | null { try { return this.ports.idleSeconds(); } catch { return null; } }
  private still(): boolean | null { try { return this.ports.stillLocked?.() ?? null; } catch { return null; } }
  private call(): number | null { try { return this.ports.call(); } catch { return null; } }
}
