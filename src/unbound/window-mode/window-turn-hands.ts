/**
 * One wrist, one owner (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1734, T-1736, T-1738, then T-1762, T-1763, T-1764, T-1766).
 * Her reply's text may carry a hand beat (边说边演: a hand at her cheek, a V; the arm layer draws it) while the reply's tail, or the judgment
 * that reads the reply afterwards, picks one of her actions that moves the same hand (the bundled hello-wave; the clip layer writes it). The
 * two layers must never write one wrist on the same frame: the hand would end up where neither puts it.
 *
 * One registry per body, the same module for the small window (window-stage.ts, window-face.ts) and for full-screen Unbound (her/out-page.ts,
 * her/out-face.ts, speech-beat-player.ts). It is the only place that says who has a hand, whatever asked for the motion: her action of a reply
 * (`cue.turn`), an action that names none (her own life, an action command, the try button; DeepSeek c627 §4: it used to be left out, and a
 * point took the waving hand), and her wave back at you (`waving`, no clip). A reply only decides order and words (withdrawn by a newer
 * one, its words held back). A hand is held exactly while something still writes it, read live, so an end, an interruption, a hidden
 * window or another model lets it go by itself. The rule:
 *  - A beat's hand is the beat's until it is DOWN: while its request drives the hand, and while the arm layer still draws it coming down
 *    (its own 1 Hz ease, about 2.5 s). The action waits (at most HER_ACTION_KNOBS.turnHandWaitMs, never past the cue's own life less its
 *    loading time) and starts from her hand at rest, fading in as from any rest. So the clip never writes a wrist the arm layer still writes
 *    (Codex T-1762: the wave used to start while the cheek came down, 73 frames of both), and each motion is exactly what it is alone.
 *  - Why wait and not take over from where the hand is drawn: the arm layer's only quicker way down is the let-go a game uses when you let
 *    go of her hand (arm-reach.ts comeDown, 4 m/s²); measured on Gene it brought the cheek down at 1249 mm/s, faster than the beat raised it
 *    (894) or the wave ever moves (789). Handing the drawn arm to the clip instead needs the arm layer to give its pose to another layer
 *    (an arm-reach.ts change) and a model's clip to start where any model's arm happens to be. Waiting reads one thing every model has:
 *    whether anything is drawn.
 *  - The beat is never cut short in its own reply. Its reply gave way (a new or cancelled reply, another character or conversation: Codex
 *    T-1763): the new reply's action lets the old hand come down from where it is now (its request left out, the same ease as any beat's end).
 *  - An action holding a hand: a beat's request on that hand is left out until that request ends, whatever reply it is from (its face, its
 *    head and the other hand play as usual). A beat's hand is a moment tied to its word: waiting would place it after its word.
 *  - Full screen holds her words back for a moment while she turns to you (the opening beat, ≤ 1.1 s): an action of that reply waits for
 *    its words (`wordsHeld`), so her hand does not move before her text starts (Codex T-1764).
 *  - A newer reply withdraws an older reply's action that has not started yet, wherever it is on its way (waiting for a hand or its words,
 *    asking for its clip, loading it): answered busy once, never played late (window-turn-order.ts; Codex T-1822, T-1826, T-1834, T-1863).
 * Pure (no three.js objects): the stage hands in the beats' hand requests each frame and asks before an action starts.
 */
import type { HerActionCue, HerActionSpec } from '../../../shared/actions';
import { HER_ACTION_KNOBS } from '../../../shared/actions';
import type { HandPose, HandTarget, HandTargets } from '../arm-reach-types';
import { HerActionWait, WAIT_LOAD_MARGIN_MS, waitLimitMs } from './window-her-wait';
import { TurnOrder } from './window-turn-order';

export type TurnHand = 'left' | 'right';
const SIDES = ['left', 'right'] as const;
/** A reply as the stage saw it: its id (the host's request id) and the stage's scope then (character and conversation token). */
export interface TurnTag { turn: string; scope: string }
export const sameTurn = (a: TurnTag | null | undefined, b: TurnTag | null | undefined): boolean => !!a && !!b && a.turn === b.turn && a.scope === b.scope;
/** What an action waited for: a hand to come down, or (full screen) her words to come out. */
export type TurnWait = 'hand' | 'words';

/**
 * A hand whose request ended is drawn by nothing within this (the arm layer's 1 Hz eased weight from full to below its 1e-4 threshold, about
 * 2.4 s; tests/one-wrist-one-owner-stage.test.ts measures it on the real arm reach). Read only when the arm layer still draws her other
 * hand, so "nothing drawn" cannot tell this one is down.
 */
export const LOWER_DOWN_MS = 2_600;
/**
 * Full screen (Codex T-1805, T-1809): a hand beat the player took starts its hand 0.2 s later (the performer's lead). The hand is the beat's
 * from the moment it is taken, so an action of the same reply that comes in those frames waits for it instead of taking the hand first and
 * leaving the beat out. Held at most this long if its request never comes (a revoked beat).
 */
export const BEAT_CLAIM_MS = 500;
/**
 * The claim counts the animation's own time too (Codex T-1930): a long frame moves the clock far but the beats' animation at most its own cap
 * (100 ms), so a beat taken just before it may not have lifted its hand yet when BEAT_CLAIM_MS of the clock are over. The claim then stays
 * until the animation has run BEAT_CLAIM_MS since the beat was taken (its request comes, the beat is withdrawn, or the cap below). The cap is
 * only so a stopped animation (the page's animation at a standstill while its clock runs) cannot hold a hand for ever: the claim ends once the
 * clock ran this long since the animation last stepped. Round 3D (Codex T-1959): it used to count from the moment the beat was taken, so one
 * stall of 1934 ms or more that ended (the page busy, then going on) ran it out before the beat's request came, and the wave took the hand
 * first; a stall that ends is the animation stepping again, never a stop.
 */
export const BEAT_CLAIM_CAP_MS = 4 * BEAT_CLAIM_MS;

/** The hands a body action moves: an arms action's required wrists (hello-wave: the right one); a head or face action none. */
export function actionHands(spec: Pick<HerActionSpec, 'mode' | 'required'>): TurnHand[] {
  if (spec.mode !== 'arms') return [];
  return SIDES.filter(side => spec.required.includes(side === 'left' ? 'wristLeft' : 'wristRight'));
}

export interface TurnHandsPorts {
  /** The stage's scope now (WindowMotions scopeKey). */
  scope(): string;
  /** This action's clip still holds her arms (playing, fading or yielding). */
  actionLive(id: string): boolean;
  /** The stage's clock (ms). */
  now(): number;
  /** The arm layer draws a hand now, either side (figure.hands.active). Absent: a hand counts as down once its beat stops driving it. */
  armsDrawn?(): boolean;
  /** The arm layer would carry this pose on this hand (figure.hands.can): a request it cannot draw holds nothing. Absent: it can. */
  canDraw?(side: TurnHand, pose: HandPose): boolean;
  /** The hand her wave back at you moves now, on its way down included (window-reactions.ts wavingHand). Absent or null: none. */
  waving?(): TurnHand | null;
  /** Older replies' actions are being withdrawn (`spare` stays; null: none): window-turn-order.ts. */
  withdrawing?(spare: string | null): void;
}
/** A beat's hand left out (the record; tests and diagnostics read it); `turn`: the reply of the action that holds it ('': it names none). */
export interface DroppedBeatHand { turn: string; side: TurnHand; pose: string }

/** One hand as this registry sees it. */
interface HandState {
  /** The reply whose beat put this hand up (null: no beat's hand is up, or it is down again). */
  tag: TurnTag | null;
  /** Its beat's request drives it now (out, positive, not leaving, drawable, not left out). */
  driving: boolean;
  /** The beat's request drove it at least once: it is up, or on its way down. A beat only taken (its claim) never lifted it. */
  lifted: boolean;
  /** Its reply gave way (a new or a cancelled reply): an action waiting for this hand lets it come down at once. */
  stale: boolean;
  /** An action of another reply waits for this hand: its request is left out from the next frame (it comes down from where it is). */
  wanted: boolean;
  /** When it stopped being driven (ms; null: still driven, or no beat's hand). */
  lowering: number | null;
  /** The pose of the beat's request left out; it stays out until that request ends. */
  masked: string | null;
  /** A beat taken for this hand whose request has not come yet holds it until then (ms; null: none). */
  claimUntil: number | null;
  /** The animation's time still to run before the claim may end (ms; counted down by `animated`). */
  claimAnim: number;
  /** When the animation last stepped while the claim waited (clock ms): the cap counts from here. */
  claimStep: number;
}
const freshHand = (): HandState => ({ tag: null, driving: false, lifted: false, stale: false, wanted: false, lowering: null, masked: null, claimUntil: null, claimAnim: 0, claimStep: 0 });
/**
 * A beat taken for this hand has not had its time yet: the clock's, and the animation's own (a long frame passes the first, not the second), as
 * long as the animation still steps (a standstill of BEAT_CLAIM_CAP_MS of the clock ends it).
 */
const claimLive = (s: HandState, now: number): boolean => s.claimUntil !== null && (now < s.claimUntil || (s.claimAnim > 0 && now - s.claimStep < BEAT_CLAIM_CAP_MS));

export class TurnHands {
  /** The reply whose beats drive her hands now (the last beat accepted with a reply). */
  private beats: TurnTag | null = null;
  /** The action whose clip holds hands now (`turn`: the reply it names; '': none). */
  private action: { turn: string; id: string; sides: readonly TurnHand[] } | null = null;
  private readonly hands: Record<TurnHand, HandState> = { left: freshHand(), right: freshHand() };
  private readonly wait = new HerActionWait();
  readonly dropped: DroppedBeatHand[] = [];
  /** Full screen: this reply's words are still held back (the opening beat, director/speech-beat.ts holds). Absent: never. */
  wordsHeld: ((turn: string) => boolean) | null = null;

  /** The replies as this stage saw them begin, and her actions of them still on their way (window-turn-order.ts). */
  readonly order: TurnOrder;

  constructor(private readonly ports: TurnHandsPorts) { this.order = new TurnOrder(ports); }

  /** A beat reached the stage (the stage's speechBeat; full screen: the beats player): one it took (`played`) with its reply makes her beats' hands that reply's from now. */
  beat(turn: string | undefined, played: boolean, claim: readonly { side: TurnHand; pose: HandPose }[] = []): void {
    if (!played || !turn) return;
    this.beats = { turn, scope: this.ports.scope() };
    // Full screen: the hand it takes is its own from now (BEAT_CLAIM_MS), before its request reaches the gate; a hand the arm layer cannot
    // draw that pose with (no fingers there) is never claimed, as its request never holds it.
    for (const { side, pose } of claim) {
      if (this.ports.canDraw && !this.ports.canDraw(side, pose)) continue;
      const s = this.hands[side]; const t = this.ports.now(); s.claimUntil = t + BEAT_CLAIM_MS; s.claimAnim = BEAT_CLAIM_MS; s.claimStep = t; if (!s.tag || s.stale) { s.tag = { ...this.beats }; s.stale = false; } }
  }
  /**
   * The arm layer's "can this hand draw this pose" (the canDraw port: figure.hands.can), or null when this stage has none. Finger ownership round 4
   * (docs/claude/2026-12-20-finger-ownership.md「第四轮」; T-1921's full-screen half): the full-screen beats player asks it through beat-hand-side.ts
   * beatOnAHand before a hand beat is handed to the performer, the same question the small window asks (window-beats.ts).
   */
  get canDrawHand(): ((side: TurnHand, pose: HandPose) => boolean) | null {
    const can = this.ports.canDraw;
    return can ? (side, pose) => can(side, pose) : null;
  }
  /** Finger ownership round 4 (Codex T-1957): your gesture switch is off for the model shown (full screen's page sets it from her card): no hand beat. */
  gestureOff: () => boolean = () => false;
  /** The hands her action's clip or her wave back holds now: a beat or a point asks for another (full screen: the lighter hug's arms give way, both together). */
  get holding(): readonly TurnHand[] {
    const sides = this.action && this.ports.actionLive(this.action.id) ? this.action.sides : [], waving = this.ports.waving?.() ?? null;
    return waving && !sides.includes(waving) ? [...sides, waving] : sides;
  }
  /** The hands her beats (a point too) have now, until they are down: her wave back does not start on one of them. */
  get raised(): readonly TurnHand[] { return SIDES.filter(side => this.hands[side].tag); }

  /**
   * Full screen: her beats' player begins this reply (its first event reached it) and is about to release the last one's (speech-beat-player.ts
   * begin). An action of this reply already waiting for its words is this reply's, not the last one's: the release spares it.
   */
  beginning(turn: string): void { this.turn(turn); this.sparing = turn; }
  private sparing: string | null = null;
  /** The reply the action waiting now names (null: none; a stop or a new reply drops it, as it drops one waiting for a show). */
  private waitTurn: string | null = null;

  /**
   * A reply begins on this page, in the host's order (the small window's chat start; full screen's first piece of it on its way to the
   * bubble; a cue naming it). A reply newer than any seen gives way to nothing older: the hands older replies' beats put up come down
   * for whoever needs them next, and every older action still on its way is withdrawn (answered busy once). An old reply's late piece
   * changes nothing.
   */
  turn(turn: string): void {
    if (!turn || this.order.old(turn) || this.order.newest?.turn === turn) return;
    const scope = this.ports.scope();
    for (const side of SIDES) { const s = this.hands[side]; if (s.tag && !(s.tag.turn === turn && s.tag.scope === scope)) s.stale = true; }
    if (this.wait.pending && this.waitTurn !== turn) this.wait.drop(this.ports.now()); // answers it (its hand or its words): the order's withdrawal then finds it answered
    this.order.see(turn);
  }

  /**
   * Her reply's beats let go (shared/behaviors/speech-beats/interface.ts): a new or cancelled reply leaves the hands its beats put up to
   * whoever needs them next, and every action on its way is withdrawn (never played late), unless it is the reply now beginning's own
   * (`turn`: the reply that begins, when the caller knows it; full screen: the one `beginning` named). Returns that reply (null: none), so
   * the caller's own waits spare it too: a reply never drops its own waiting action, whichever path began it (DeepSeek c612 §1).
   */
  released(reason: 'ended' | 'cancelled' | 'new' | 'line', turn?: string): string | null {
    if (reason === 'new' && turn) { this.sparing = null; this.turn(turn); return turn; }
    const spare = this.sparing;
    this.sparing = null;
    if (reason !== 'new' && reason !== 'cancelled') return null;
    for (const side of SIDES) if (this.hands[side].tag) this.hands[side].stale = true;
    if (this.wait.pending && !(spare !== null && this.waitTurn === spare)) this.wait.drop(this.ports.now());
    this.order.withdrawExcept(spare);
    return spare;
  }

  /**
   * Her action naming its reply reached the stage (before anything else of it). 'old': that reply was replaced already: answer it busy
   * now, it never starts. 'open': it is on its way until `close` (its clip took her body, or it was answered); a newer reply in between
   * withdraws it through `withdraw` (answered there; its run returns silently once `withdrawn`).
   */
  admit(cueId: string, turn: string, withdraw: (waitedMs: number) => void): 'old' | 'open' {
    return this.order.admit(cueId, turn, withdraw); // a reply it never saw begin does not make itself the newest (window-turn-order.ts)
  }
  withdrawn(cueId: string): boolean { return this.order.withdrawn(cueId); }
  close(cueId: string): void { this.order.close(cueId); }

  private drives(side: TurnHand, target: HandTarget): boolean {
    return !target.leaving && target.weight > 0 && (this.ports.canDraw && !target.at ? this.ports.canDraw(side, target.pose) : true); // I-128: a point at a place is asked only of a hand that can (body-acts/port.ts)
  }

  /**
   * Each frame, the beats' hand requests on their way to her body (the stage's hand gate). The same object back unless a hand is left out
   * (an action holds it, or an action of the reply that took over waits for it), so a frame with no such action is exactly what it was.
   */
  gate(hands: HandTargets | null): HandTargets | null {
    const now = this.ports.now();
    if (this.action && !this.ports.actionLive(this.action.id)) this.action = null;
    const holding = this.holding;
    this.gated = true;
    let out = hands;
    const put = (side: TurnHand, value: HandTarget | null) => { out = { ...(out ?? { left: null, right: null }), [side]: value }; };
    for (const side of SIDES) {
      const s = this.hands[side], target: HandTarget | null = hands?.[side] ?? null;
      if (!target) s.masked = null;
      else if (s.masked !== null && s.masked !== target.pose) s.masked = null;
      const drives = !!target && this.drives(side, target);
      // An action holds this hand: a beat's new request on it is left out (a beat that drove it the frame before keeps it: never cut).
      if (target && drives && s.masked === null && !s.driving && holding.includes(side)) {
        s.masked = target.pose;
        this.dropped.push({ turn: this.action?.turn ?? '', side, pose: target.pose });
        if (this.dropped.length > 16) this.dropped.shift();
      }
      if (s.wanted) {
        // An action of the reply that took over waits for this hand: its old request is left out from now, so it comes down from where it
        // is drawn by the same ease as any beat's end (never a let-go's quick drop).
        s.wanted = false;
        if (target) s.masked = target.pose;
      }
      if (target && s.masked !== null) put(side, null);
      const was = s.driving;
      s.driving = drives && s.masked === null;
      if (s.driving) {
        s.claimUntil = null; s.lifted = true; // its request came: it holds the hand by driving it now
        if (!was || !s.tag) { s.tag = this.beats ?? { turn: '', scope: this.ports.scope() }; s.stale = false; }
        s.lowering = null;
      } else if (s.tag && s.lowering === null) s.lowering = now;
    }
    return out;
  }

  /** The beats' animation ran `ms` (its frame's step, capped as the animation caps it): the time a beat's claim counts besides the clock's. */
  animated(ms: number): void {
    if (!(ms > 0)) return; // a standstill: the cap's clock goes on
    const now = this.ports.now();
    for (const side of SIDES) { const s = this.hands[side]; if (s.claimAnim > 0) { s.claimAnim = Math.max(0, s.claimAnim - ms); s.claimStep = now; } }
  }

  /** The gate ran since the last settle (full screen calls it only while her beats play). */
  private gated = false;
  /**
   * Each frame (WindowMotions.frame, both stages): a beat's hand is down once the arm layer draws nothing (or, its other hand still drawn,
   * once LOWER_DOWN_MS has passed since it stopped being driven). No gate since the last frame: the beats hand in nothing any more (their
   * player stopped or gave way), so no request of theirs drives a hand.
   */
  settle(): void {
    const now = this.ports.now(), drawn = this.ports.armsDrawn ? this.ports.armsDrawn() : null;
    for (const side of SIDES) {
      const s = this.hands[side];
      if (!this.gated) { s.driving = false; s.masked = null; if (s.tag && s.lowering === null) s.lowering = now; }
      if (claimLive(s, now)) continue; // a beat taken for it: its request is on its way
      // A claim that ran out with no request left nothing to come down (what the arm layer draws is her other hand).
      if (s.tag && !s.driving && (drawn !== true || !s.lifted || (s.lowering !== null && now - s.lowering >= LOWER_DOWN_MS))) {
        const masked = s.masked; this.hands[side] = freshHand(); this.hands[side].masked = masked; // down: nothing of that beat holds the hand any more
      }
    }
    this.gated = false;
  }

  /** What holds any of these hands for an action of `tag` now: a beat's hand not yet down, her wave back, or (full screen) its own reply's words. */
  private blocks(tag: TurnTag, sides: readonly TurnHand[], lower: boolean): TurnWait | null {
    const waving = this.ports.waving?.() ?? null;
    let hand = waving !== null && sides.includes(waving);
    for (const side of sides) {
      const s = this.hands[side];
      if (!s.tag) continue;
      hand = true;
      // Its reply gave way (or it is another character's, another conversation's): it comes down from where it is now.
      if (lower && s.driving && (s.stale || s.tag.scope !== tag.scope)) s.wanted = true;
    }
    if (hand) return 'hand';
    return tag.turn && this.wordsHeld?.(tag.turn) ? 'words' : null;
  }

  /**
   * Before her action takes her hands (before it loads, and again just before its clip starts). false: it may start now.
   * true: a hand it needs is not down yet (a beat's, her wave back's), or its words are held back: it waits (`resume(waitedMs, what)` runs
   * it again once free; `busy` answers it when it waited too long or was dropped, with how and what it waited for), or, with no time left
   * to wait, `busy()` is answered now.
   */
  held(cue: HerActionCue, spec: Pick<HerActionSpec, 'mode' | 'required'>, arrived: number, now: number, resume: (waitedMs: number, what: TurnWait) => void,
    busy: (how: { how: 'timeout' | 'dropped'; waitedMs: number } | undefined, what: TurnWait) => void): boolean {
    const sides = actionHands(spec);
    if (!sides.length) return false;
    const tag = { turn: cue.turn ?? '', scope: this.ports.scope() };
    const first = this.blocks(tag, sides, false);
    if (!first) return false;
    const limitMs = waitLimitMs(cue, arrived, HER_ACTION_KNOBS.turnHandWaitMs);
    if (limitMs <= 0) { busy(undefined, first); return true; } // no time to wait: answered now, and no hand is brought down for it
    // DeepSeek c608 2.1: what it waited for last is what it is told it waited for (a wait that moved from a hand to her words is 'words').
    // Third round (Codex T-1809, and 3A's cheek then V): the knob counts only the time a hand kept it waiting without doing a gesture (coming
    // down, held empty). The time her reply's gesture is really up (the hand drives, or a beat's claim is live) and the time her words are held
    // back by the opening come on top, never past the cue's own life less its loading time.
    const clock = () => this.ports.now(), life = Math.max(0, cue.expiresAt - arrived - WAIT_LOAD_MARGIN_MS);
    const performing = () => sides.some(side => { const s = this.hands[side]; return s.driving || claimLive(s, clock()) || this.ports.waving?.() === side; });
    let what: TurnWait = first, aside = 0, asideSince: number | null = first === 'words' || performing() ? now : null;
    const blocked = () => {
      const reason = this.blocks(tag, sides, true), t = clock(), off = reason === 'words' || (reason === 'hand' && performing());
      if (asideSince !== null && !off) { aside += t - asideSince; asideSince = null; } else if (asideSince === null && off) asideSince = t;
      if (reason) what = reason;
      return !!reason;
    };
    blocked(); // an old reply's hand it waits for comes down from now (the next frame)
    this.waitTurn = cue.turn ?? null;
    this.wait.hold({ cue, since: arrived, get limitMs() { return Math.min(life, limitMs + aside + (asideSince === null ? 0 : clock() - asideSince)); },
      resume: ms => resume(ms, what), giveUp: (how, waitedMs) => busy({ how, waitedMs }, what), blocked }, now);
    return true;
  }

  /** Her action's clip took these hands (after the player accepted it). */
  began(cue: HerActionCue, spec: Pick<HerActionSpec, 'mode' | 'required'>): void {
    const sides = actionHands(spec);
    this.action = sides.length ? { turn: cue.turn ?? '', id: cue.id, sides } : null;
    this.order.close(cue.id); // hers to finish now: a newer reply no longer withdraws it
  }

  get waiting(): boolean { return this.wait.pending; }
  /** Each frame (WindowMotions.frame): the waiting action starts once free, or gives up (too long, hidden, asleep). */
  tick(now: number, shown: boolean, asleep: boolean): void {
    if (!this.wait.pending) return;
    this.wait.tick({ now, showing: true, shown, asleep }); // `showing` is not read: the held action's own `blocked` says whether it is still held
  }
  /** The wait is void (stop, a cancelled or new reply, another character or conversation, the model gone, hidden): never played late. */
  drop(now: number): void { this.wait.drop(now); }
  /**
   * Round 3D (Codex T-1962, T-1961): the stage is in another character or conversation now. An action belongs to the conversation that asked
   * for it: every one of the last scope's replies still on its way (waiting, asking for its clip, loading) is withdrawn now, answered busy once,
   * and never starts here. (A clip that took her body and has not written a frame yet is the caller's: WindowMotions.leave.)
   */
  left(): void {
    this.sparing = null;
    if (this.wait.pending) this.wait.drop(this.ports.now());
    this.order.withdrawExcept(null);
  }
  /** Another model: nothing of the last one's hands carries over. */
  reset(now: number): void {
    this.drop(now); this.action = null; this.beats = null; this.order.reset();
    for (const side of SIDES) this.hands[side] = freshHand();
  }
}
