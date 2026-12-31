/**
 * What the inner loop (./inner-loop) takes and hands out: the cue it owns, the line it offers, and everything it needs from the rest of
 * the app, as ports (electron/wiring/initiative-inner-loop-wiring.ts makes the real ones; the tests make fakes). Types only.
 */
import type { MoodParameters } from '../../../shared/foundation/mood';
import type { ProactiveOrigin, ProactiveSpeechLease, ProactiveSpeechOpportunity } from '../../../shared/brain';
import type { InnerLoopCueKind, InnerLoopDiagnostic, InnerLoopFocus, InnerLoopQuiet } from '../../../shared/initiative/inner-loop';
import type { HerLifeActivity, HerLifeSwitchOffer } from '../../../shared/stage';
import type { ProactiveTalk } from '../../../shared/foundation/settings';
import type { InnerLoopDaySource } from './her-day';

/** One accepted mood cue now owned by the inner loop. */
export interface InnerLoopClaim { id: string; kind: InnerLoopCueKind; at: number; characterId: string; saidAt?: number }
/** Same shape as a visual initiative, so it uses the same bubble → presentation → archive → readout path. */
export interface InnerLoopMessage { id: string; text: string; origin: ProactiveOrigin }
export interface InnerLoopUsage { inputTokens: number | null; outputTokens: number | null; costUsd: number | null }

export interface InnerLoopDependencies {
  gate: { tryAcquire(opportunity: ProactiveSpeechOpportunity, source: 'inner'): ProactiveSpeechLease | null };
  clock?: () => number;
  /** MoodHost.asOf (./inner-cue.ts cueOpen). */
  asOf?(at: number): number;
  createId?: () => string;
  /** App setting `innerLoop` and the existing automatic-expression switch. */
  enabled(focus?: InnerLoopFocus, claimId?: string): boolean;
  /** The line of this cue is a reminder the user set: it is labelled so, not as something she wanted to say. */
  reminds?(claimId: string): boolean;
  /** At the cue: the existing canExpress gate (visible, no typing/chat/speech/drag, gate free) and an idle mood phase. `focus` 'touch' asks the touch's own room (electron/wiring/touch-room-wiring.ts). */
  canStart(focus?: InnerLoopFocus): boolean;
  /** While deciding and delivering: still visible, no typing, no chat, idle, switch on. `focus` 'touch': another touch does not end it. */
  current(focus?: InnerLoopFocus, claimId?: string): boolean;
  /**
   * I-174 item 3: once her line is offered (her bubble is up), what keeps it: she is still here and no message of yours is under way. A press,
   * a touch, typing or her mood leaving 'idle' no longer end it (shared/behaviors/interrupt/own-line.ts). Absent: current().
   */
  holds?(focus?: InnerLoopFocus, claimId?: string, message?: InnerLoopMessage): boolean;
  scope(): { characterId: string; gateScope: string } | null;
  parameters(): MoodParameters;
  quiet(): InnerLoopQuiet;
  /** `focus` (I-020 #10): what the opening choice gave this speech opportunity for; absent for motion and for callers without the choice. */
  prompt(claim: Readonly<InnerLoopClaim>, allowSpeech: boolean, quiet: Readonly<InnerLoopQuiet>, herLife?: Readonly<HerLifeSwitchOffer> | null, play?: boolean,
    focus?: InnerLoopFocus, herDay?: string): string;
  /** I-287 她的一天 (./her-day.ts): extra text and an extra field for this one call, and what is done with the answer. Omitted: nothing is added. */
  herDay?: InnerLoopDaySource;
  /**
   * 她自己的生活 ("换件事做"): on a motion opportunity, what she may switch to (read once, before the one call
   * that already happens); the choice is applied only if the host's offer still stands. Omitted: no option.
   */
  herLife?: {
    offer(claim: Readonly<InnerLoopClaim>): HerLifeSwitchOffer | null;
    switch(claim: Readonly<InnerLoopClaim>, activity: HerLifeActivity): void;
  };
  /**
   * G1 猜拳 ("邀请玩猜拳"): on a speech opportunity that may speak (not the night's rest reminder), whether the host
   * offers the invite option (read once, before the one call that already happens), and the visible, committed
   * invitation line's hand-off (the game's buttons). Omitted: no such option.
   */
  play?: {
    eligible(claim: Readonly<InnerLoopClaim>, quiet: Readonly<InnerLoopQuiet>): boolean;
    invited(claim: Readonly<InnerLoopClaim>): void;
  };
  decide(prompt: string, signal: AbortSignal): Promise<{ text: string; usage?: InnerLoopUsage | null }>;
  /**
   * I-050 她的文件夹: for focus 'keepsake' the one light line about something she left in her folder, already written when it was
   * made (electron/initiative/her-folder/keepsake.ts); null/empty = she says nothing. No model call. Omitted: the focus is refused.
   */
  keepsake?: { line(claim: Readonly<InnerLoopClaim>): string | null };
  /**
   * I-086 她也照顾你 (electron/initiative/give/host.ts): for focus 'give' her line was really shown and committed; the host starts the offer on
   * the stage (a snack in her hand, or the cushion pushed over). Not called for a none / look / motion answer. Omitted: the focus is refused.
   */
  give?: { delivered(claim: Readonly<InnerLoopClaim>, text: string): void };
  /**
   * I-188 (electron/initiative/moments/host.ts): for focus 'moment', the moment this cue carries (null: refused) and, when the opportunity
   * ends, whether her line was delivered. `quietOk` lets her speak in her quiet hours (never asleep); `night` is the rest reminder's night it
   * spends (shared with the old rest reminder: one a night). Omitted: the focus is refused.
   */
  moment?: { current(characterId: string): { kind?: string; quietOk: boolean; night?: string } | null; done(claimId: string, delivered: boolean, said?: string, cut?: boolean): void; silent?(claimId: string): void;
    /** I-304: a moment she answers with the model she talks with (moments/wait-line.ts) instead of this loop's prompt: her line, '' nothing, null unreadable. */
    own?(claim: Readonly<InnerLoopClaim>): ((signal: AbortSignal) => Promise<string | null>) | null };
  /** I-136: how the answer to a touch ended (electron/mood/touch/brain.ts): an unsaid one is told in your next turn instead. */
  /** `byHand`: this cue answers the user's own touch (not something she noticed them do): false keeps the night quiet. */
  touch?: { done(claimId: string, delivered: boolean): void; byHand(claimId: string): boolean };
  /** Present the decided look/motion as a new cue with id `eventId` (MoodHost attention, claimed). */
  realize(claim: Readonly<InnerLoopClaim>, kind: 'look' | 'motion', eventId: string): void;
  /** A speech claim that produced no visible line returns its hourly/unanswered quota. */
  releaseSpeech(claim: Readonly<InnerLoopClaim>): void;
  /** `soft`: read this line quietly (her answer to a touch at night or drowsy). */
  offer(message: InnerLoopMessage, soft?: boolean): boolean | void;
  /** Host-confirmed visible presentation; a renderer append alone is insufficient. */
  present(message: Readonly<InnerLoopMessage>, signal: AbortSignal): Promise<boolean>;
  presentationCurrent(message: Readonly<InnerLoopMessage>): boolean;
  cancelOffer?(id: string): void;
  /** `owner` (I-209 step 2): whose line it was (the claim's character), so it is archived into her memory only. */
  archive(message: InnerLoopMessage, owner?: string, noAnswer?: boolean): Promise<void>;
  /** `characterId`: whose opportunity it was (the 体验记录 needs it; the developer log does not). */
  record?(entry: InnerLoopDiagnostic, characterId: string): void;
  /**
   * while quiet (night or drowsy, never asleep) a speech opportunity may
   * still become one short, gentle rest reminder when the user was evidently awake (a real interaction within
   * min(speechIntervalMs, 30 min)); at most once per night, remembered across restarts.
   */
  restReminder?: {
    /** MoodState.lastInteractionAt: the last chat, pat or feeding. */
    lastInteractionAt(): number | null;
    /** innerLoopNightKey for this moment. */
    nightKey(now: number): string;
    /** Already reminded this night, or not known yet (fail closed). */
    used(nightKey: string): boolean;
    remember(nightKey: string): void;
  };
  /**
   * I-013 L1 rhythm (shared/behaviors/inner-rhythm/): the minimum spacing between two model calls stops being a fixed 2 × motionIntervalMs and
   * becomes that × a random draw × a deep-night factor × a user-away factor (all >= 1, so never earlier than before). Omitted: the old fixed spacing.
   */
  rhythm?: {
    random(): number;
    /** Minutes since the user's last interaction with her (chat, pat, feeding); null if unknown. */
    awayMinutes(): number | null;
    /** The system reads the user as away (locked, long idle: electron/senses/user-activity.ts). */
    userAway(): boolean;
    /** 设置「她主动找你说话」: less stretches the spacing (and the speech chances too), more shortens it but never below today's minimum. Omitted: normal. */
    talk?(): ProactiveTalk;
  };
  /** The opportunity ended (any result): release per-request leases such as the profile context. */
  settled?(claim: Readonly<InnerLoopClaim>): void;
  decideTimeoutMs?: number;
}
