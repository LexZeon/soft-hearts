/**
 * I-087 牵手、拉钩、击掌, host side (docs/claude/2026-11-11-i087-hands.md). One reach, three uses; each is one click in the companion window.
 *
 *  When she reaches (the host decides; the companion window never starts one by itself):
 *   - 牵手 (hold): your mouse rested near her (the companion window asks, handsRequest) — or she wants to by herself, on one of her own
 *     "small motion" opportunities (a mood cue of kind 'motion': the same cue, the same interval; nothing on top). Both by mood:
 *     O high → more often, N or C high (scared, tense) → more often and a tighter grip (not the relationship stage: rules audit item 15).
 *   - 拉钩 (pinky): you just said a plan she noted (P-001's early look recorded it).
 *   - 击掌 (high five): a rock-paper-scissors match was won, or she wrote ⟪high-five⟫ in her reply (I-309, high-five.ts: the app reads none of your
 *     words for it). Written by her, it has no count, gap or chance; only what cannot be done holds it back.
 *  Never while she is hidden or the user busy (`free`); whether her body is free for it is the one table's answer (I-279,
 *  shared/behaviors/body-hold: asleep, pulled, patted or fed, walking, up to the lens, kissing, a game, an offer… each a row there).
 *  Her reach holds her body from the offer until her hand is back at rest (the page's { id, back } report; a cap guards a quiet page).
 *  Your resting mouse while she walks up waits until she stands (once, with a cap); her own reach over a walk does not happen this time.
 *
 *  Back to her mood: holding → the 'held-hands' moment (O up, C down, E a little; its own cooldown); a high five → 'high-five' (D);
 *  a pinky promise → the plan is marked as promised; not taken / let go → nothing at all (no guilt). The first hold ever is kept as a
 *  keepsake (我们的小东西) only while 「允许记录」 is on. One closed journal line per reach. Never a model call, a capture or the network.
 */
import { randomBytes } from 'node:crypto';
import {
  forgetPromises, handsAllowed, handsLean, noteFirstHold, noteHandsEnd, noteHandsOffer, notePromise, handsToday, useOf,
  type HandsMood, type HandsSource,
} from '../../../shared/behaviors/hands/choose';
import { HANDS_KNOBS, HANDS_MOMENT_KINDS, type HandOutcome, type HandStyle, type HandUse, type HandWhy } from '../../../shared/behaviors/hands/knobs';
import { highFiveLine, highFiveNewsLine, highFiveWritten, type HighFiveNews } from '../../../shared/behaviors/hands/high-five';
import { halfMarkOf, type HalfWhen } from '../../../shared/behaviors/hands/half';
import { readHandsAnswer, readHandsBack, readHandsRefused, readHandsRequest, type HandsEvent, type HandsRefusal } from '../../../shared/behaviors/hands/interface';
import { BodyHoldLedger, type BodyLink } from '../../../shared/actions';
import type { HandsStore } from './store';

export interface HandsJournalInput { type: 'hands'; characterId: string; use: HandUse; outcome: HandOutcome; why: HandWhy[]; first?: true }

export interface HandsHostOptions {
  store: Pick<HandsStore, 'load' | 'loaded' | 'ledger' | 'set' | 'eraseRecorded'>;
  /** 内心循环 and 自动表现 are on (off: she never reaches by herself; your resting mouse, a plan, a game and her reply still may). */
  enabled(): boolean;
  /** She may reach now as far as the app goes: shown, the app not quitting, the user not busy (her body: `body`). */
  free(): boolean;
  /** She is on the screen (what her reply wrote asks only this, never whether you are busy: you just wrote to her). Absent: `free`. */
  here?(): boolean;
  /** Her card's language (the line of a turn). */
  language?(): string | null;
  /** I-279: her body's ledger (the app's one, electron/wiring/body-hold-wiring.ts). Absent: one of its own (only her reaches hold it). */
  body?: BodyLink;
  characterId(): string;
  mood(characterId: string): HandsMood | null;
  /** To the companion window (desk:hands); false when it could not be sent. */
  send(event: HandsEvent): boolean;
  /** The mood moments 'held-hands' / 'high-five' (electron/mood/mood-moments.ts; their own cooldowns). */
  moment(kind: 'held-hands' | 'high-five', characterId: string, key: string): void;
  /** You took her hand (a high five, a pinky too): an answer to what she said before (MoodMoments.answered). */
  answered?(characterId: string): void;
  journal?(entry: HandsJournalInput): void;
  /** The user profile's 「允许记录」: the first hold is kept and pinky promises are marked only then. */
  recording(): boolean;
  /** 我们的小东西: the first time you held hands (electron/initiative/give/host.ts keepFirstHold). */
  keepFirstHold?(characterId: string, at: number): Promise<boolean>;
  /** P-001: ids of the plans noted since `since` (the ones a pinky promise is about). */
  recentPlans?(since: number): readonly string[];
  clock?: () => number;
  random?: () => number;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
}

interface Offer {
  readonly id: string; readonly characterId: string; readonly use: HandUse; readonly source: HandsSource | 'half'; readonly why: HandWhy[];
  /** 半个暗号 (half.ts host): who hears how it ended; this host then writes no mood, count or "not taken" of its own for it. */
  readonly half?: HalfReach;
  readonly at: number; readonly planSince: number; timer: unknown; taken: boolean;
}

/** 半个暗号: one reach asked for by electron/initiative/hands/half.ts (which one, how, and who hears how it ended). */
export interface HalfReach {
  readonly characterId: string; readonly use: HandUse; readonly when: HalfWhen; readonly waitMs: number; readonly closeMs: number; readonly low: number; readonly wave?: boolean; readonly style: HandStyle;
  /** `refused`: her hand never moved, and why (this body cannot; not this moment). */
  ended(outcome: HandOutcome, refused?: HandsRefusal): void;
  /** Her hand is back at rest. */
  back(): void;
}

const newId = () => `hands-${randomBytes(9).toString('base64url').replace(/[^A-Za-z0-9_-]/g, '')}`;
/** How long after a won match (her arm comes back from the game first) and after her reply the high five comes (ms). */
export const HANDS_AFTER_MS = Object.freeze({ game: 1_800, reply: 1_200 });
/** Chance she answers a plan with her pinky, and a game with a high five (before the mood factor; at most 1). */
export const HANDS_CHANCE = Object.freeze({ plan: 0.75, game: 0.6 });
/**
 * I-279: how long a reach may hold her body after it ended when her page never says her hand is back (ms; a pinky / high five touch plays first),
 * and how long your resting mouse waits for her walk to end ("走到、站稳了再伸").
 */
export const HANDS_BODY = Object.freeze({ backCapMs: HANDS_KNOBS.touchMs + 3_000, restWaitMs: 15_000, /** What her reply wrote, while something still holds her body (a hug of the same reply). */ replyWaitMs: 10_000, /** While it waits it looks again this often: a state ending (your hand off her, she woke) tells the ledger nothing. */ replyRetryMs: 500, /** 半个暗号: the wave after a closed parting (src/initiative/hand-reach.ts waveS). */ waveMs: 2_000 });

export class HandsHost {
  private offer: Offer | null = null;
  private readonly body: BodyLink;
  /**
   * I-279: your resting mouse while she walked up: tried again once her walk is over (until `until`), for her only (`characterId`).
   * T-704: a cancel (character changed, her switch off, hidden) drops it too; it never reaches out on its own afterwards.
   */
  private restWaiting: { until: number; characterId: string } | null = null;
  /** I-279: reaches that ended, holding her body until her hand is back (their cap timers). */
  private readonly returning = new Map<string, unknown>();
  private readonly halfBack = new Map<string, HalfReach>();
  private readonly unlisten: () => void;
  private readonly decided = new Map<string, boolean>();
  /** The high five her last reply wrote, from the reply's end until her hand is up (or `until`). */
  private high: { until: number; characterId: string } | null = null;
  /** How it went, told her once; `telling`: in the turn that is being answered now. */
  private news: { characterId: string; news: HighFiveNews } | null = null;
  private telling: HandsHost['news'] = null;
  private readonly pendingTimers = new Set<unknown>();
  private disposed = false;
  /** Counts cancels: an offer waiting for the ledger to be read belongs to the context that asked. */
  private cancels = 0;
  readonly stats = { offered: 0, taken: 0, notTaken: 0, interrupted: 0, firstKept: 0, promised: 0 };
  constructor(private readonly options: HandsHostOptions) {
    this.body = options.body ?? new BodyHoldLedger();
    this.unlisten = this.body.onChange(() => { this.restAgain(); this.raise(true); });
  }

  private now(): number { return (this.options.clock ?? Date.now)(); }
  private random(): number { return (this.options.random ?? Math.random)(); }
  private get timers() {
    return this.options.timers ?? { set: (callback: () => void, ms: number) => { const handle = setTimeout(callback, ms); handle.unref?.(); return handle; },
      clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  }
  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }

  /** The computer's clock was set (electron/mood/mood-clock.ts): your waiting mouse and the high five she wrote are as fresh as they were. Her counts' times: HandsStore.clockMoved. */
  clockMoved(by: number): void { if (this.restWaiting) this.restWaiting.until += by; if (this.high) this.high.until += by; }

  /** Test seam / diagnostics: the reach going on now. */
  current(): { id: string; use: HandUse; source: HandsSource | 'half'; taken: boolean } | null {
    const o = this.offer;
    return o ? { id: o.id, use: o.use, source: o.source, taken: o.taken } : null;
  }
  get active(): boolean { return this.offer !== null; }

  /**
   * One of her own small-motion opportunities (a mood cue of kind 'motion', from electron/main.ts's mood callback, before the inner
   * loop sees it): she may reach for your hand instead. Decided once per cue id; true = she took this cue (the renderer then shows
   * nothing else for it). Speech cues are never taken.
   */
  claimCue(cue: { id: string; kind: string } | null | undefined): boolean {
    if (!cue || cue.kind !== 'motion' || this.disposed) return false;
    const known = this.decided.get(cue.id);
    if (known !== undefined) return known;
    const taken = this.safe(() => this.options.enabled(), false) && this.tryOffer('own');
    this.decided.set(cue.id, taken);
    while (this.decided.size > 32) this.decided.delete(this.decided.keys().next().value!);
    return taken;
  }

  /** The companion window: your mouse rested within her reach for a moment ({ use: 'hold' }). */
  request(fromPet: boolean, value: unknown): boolean {
    if (fromPet !== true || !readHandsRequest(value) || this.disposed) return false;
    return this.tryOffer('rest');
  }

  /** P-001: a plan was just noted ('early': about two minutes after you said it). Only while recording is on (plans exist only then). */
  planNoted(via: string | undefined): void {
    if (via !== 'early' || this.disposed || !this.safe(() => this.options.recording(), false)) return;
    this.tryOffer('plan');
  }

  /** G1: a match ended with a winner (either of you): a high five a moment later, once her arm is back from the game. */
  gameEnded(result: unknown): void {
    if ((result !== 'her' && result !== 'user') || this.disposed) return;
    this.later(HANDS_AFTER_MS.game, () => this.tryOffer('game'));
  }

  /** Her private line for a turn of yours with her: how an earlier one went (once), and the marker. '' while she is not on the screen or it is someone else's turn. */
  turnLine(owner: string | null): string {
    this.telling = null; // a turn that gets no line confirms nothing an earlier, failed one was told
    const characterId = this.safe(() => this.options.characterId(), '');
    if (this.disposed || !characterId || (owner !== null && owner !== characterId) || !this.here()) return '';
    if (!this.options.store.loaded(characterId)) void this.options.store.load(characterId).catch(() => undefined);
    const language = this.safe(() => this.options.language?.() ?? null, null), now = this.now(), ledger = this.options.store.ledger(characterId);
    const raised = ledger ? handsToday(ledger, now).highFive : 0, ago = ledger ? now - ledger.lastHighFiveAt : -1;
    if (this.news?.characterId === characterId) this.telling = this.news;
    return [this.telling ? highFiveNewsLine(this.telling.news, language) : '', highFiveLine(language, raised, ago < 0 ? undefined : Math.round(ago / 60_000))].filter(Boolean).join('\n');
  }

  /** A turn that was not the user's: her reply to it confirms nothing the user's last turn was told. */
  notTold(): void { this.telling = null; }

  /** Her reply to you completed (never a stopped or failed one): `marks` the ⟪…⟫ bodies the filter took out of it. She wrote a high five: her hand goes up a moment later. */
  replyDone(marks: readonly string[], owner: string | null): void {
    const characterId = this.safe(() => this.options.characterId(), '');
    if (this.disposed || !characterId || (owner !== null && owner !== characterId)) return;
    if (this.telling && this.news === this.telling) this.news = null;
    this.telling = null;
    if (!highFiveWritten(marks) || halfMarkOf(marks)) return; // one hand a reply: with a half gesture in it (half.ts), that one
    const high = this.high = { characterId, until: this.now() + HANDS_AFTER_MS.reply + HANDS_BODY.replyWaitMs };
    this.later(HANDS_AFTER_MS.reply, () => {
      if (this.high !== high) return;
      this.raise();
      this.lookAgain(high);
    });
  }

  /** Still waiting: looked at again shortly (a probed state ends without telling the ledger), and given up once its time is up. */
  private lookAgain(high: NonNullable<HandsHost['high']>): void {
    if (this.high !== high) return;
    this.later(HANDS_BODY.replyRetryMs, () => {
      if (this.high !== high) return;
      if (this.now() >= high.until) { this.notRaised(high); return; }
      this.raise(true);
      this.lookAgain(high);
    });
  }

  /** What her reply wrote, now if her body is free (`again`: something let go of it); else it waits for that, until its time is up. */
  private raise(again = false): void {
    const high = this.high;
    if (!high || this.disposed || this.offer) return;
    if (again && (this.now() < high.until - HANDS_BODY.replyWaitMs || ['wait', 'refuse'].includes(this.body.ask('hands', 'own').verdict))) return;
    if (this.safe(() => this.options.characterId(), '') !== high.characterId) { this.high = null; return; }
    if (this.now() > high.until) { this.notRaised(high); return; }
    this.high = null; // while it is tried: what gives way for it is heard here too
    if (!this.tryOffer('reply')) this.high = high;
  }
  private notRaised(high: { characterId: string }): void {
    this.high = null;
    this.news = { characterId: high.characterId, news: 'not-done' };
    this.safe(() => { this.options.journal?.({ type: 'hands', characterId: high.characterId, use: 'high-five', outcome: 'interrupted', why: ['reply'] }); }, undefined);
  }
  private here(): boolean { return this.safe(() => (this.options.here ?? this.options.free)(), false); }

  /** The companion window: exactly { id, outcome } for the reach going on now; or { id, back: true } once her hand is back (I-279). */
  answer(fromCompanion: boolean, value: unknown): boolean {
    const back = fromCompanion === true ? readHandsBack(value) : null;
    if (back) return this.handBack(back.id);
    const refused = fromCompanion === true ? readHandsRefused(value) : null;
    if (refused) { const offer = this.offer; if (!offer?.half || offer.id !== refused.id || offer.taken) return false; this.finish(offer, 'interrupted', refused.refused); return true; }
    const answer = readHandsAnswer(value), offer = this.offer;
    if (fromCompanion !== true || !answer || !offer || answer.id !== offer.id) return false;
    if (answer.outcome === 'taken') {
      if (offer.taken) return false;
      this.taken(offer);
      if (offer.use !== 'hold' || offer.half) this.finish(offer, 'taken');
      return true;
    }
    if (answer.outcome === 'let-go' && !offer.taken) return false;
    this.finish(offer, answer.outcome);
    return true;
  }

  /** The user chose to delete what was recorded: the pinky promises go with the plans, every character's. Resolves when all are written. */
  eraseRecorded(): Promise<void> { return this.options.store.eraseRecorded(); }

  /** The character changed, her switch went off, she was hidden: the reach goes back quietly (nothing is written but the line). */
  cancel(): void {
    this.cancels += 1;
    // A high five still waiting to start belongs to the context that just ended.
    for (const handle of this.pendingTimers) this.timers.clear(handle);
    this.pendingTimers.clear(); this.high = null;
    this.restWaiting = null; // T-704: a mouse that waited for her walk is part of what was cancelled (a fresh rest asks again)
    const offer = this.offer;
    if (!offer) return;
    this.safe(() => this.options.send({ type: 'cancel', id: offer.id }), false);
    this.finish(offer, 'interrupted');
  }

  dispose(): void {
    this.cancel(); this.disposed = true; this.unlisten(); this.restWaiting = null;
    for (const id of [...this.returning.keys()]) this.handBack(id);
    this.decided.clear();
  }

  /** I-279: her hand is back at rest (the page said so, or the cap ran out): her body is free of this reach. */
  private handBack(id: string): boolean {
    if (!this.returning.has(id)) return false;
    this.timers.clear(this.returning.get(id));
    this.returning.delete(id);
    this.body.end(id);
    const half = this.halfBack.get(id);
    if (half) { this.halfBack.delete(id); this.safe(() => half.back(), undefined); }
    return true;
  }

  /** I-279: her walk is over (or anything let go): your resting mouse that waited for it is tried once more, if it is still fresh. */
  private restAgain(): void {
    const waiting = this.restWaiting;
    if (!waiting || this.disposed || this.offer) return;
    if (this.now() > waiting.until) { this.restWaiting = null; return; }
    if (this.body.ask('hands', 'user').verdict === 'wait') return; // still walking
    this.restWaiting = null;
    // T-704: it was your mouse by *her*; another character standing there now does not inherit it (nor its already-won chance).
    if (this.safe(() => this.options.characterId(), '') !== waiting.characterId) return;
    this.tryOffer('rest', true);
  }

  /**
   * 半个暗号 (electron/initiative/hands/half.ts): her half of the gesture at a parting or your return. The same reach, body and page as every
   * other; no count, gap or chance here (hers to write, or already drawn). False: not now (hidden, her body is taken; on your return also when
   * you are deep in something). A parting never asks `free`: you have just said goodbye to her, whatever the keyboard says of the hours before
   * it (real app, 2026-12-23: after a morning of typing you counted as busy, and she never held out her hand); its host asked whether she is shown.
   */
  offerHalf(half: HalfReach): boolean {
    if (this.offer || this.disposed || (half.when === 'return' && !this.safe(() => this.options.free(), false)) || this.safe(() => this.options.characterId(), '') !== half.characterId) return false;
    const { verdict } = this.body.claim('hands', 'own', true);
    if (verdict === 'wait' || verdict === 'refuse') return false;
    const id = newId();
    const offer: Offer = { id, characterId: half.characterId, use: half.use, source: 'half', why: [half.when], half, at: this.now(), planSince: this.now(), timer: null, taken: false };
    if (!this.safe(() => this.options.send({ type: 'offer', id, use: half.use, why: offer.why, waitMs: half.waitMs, style: half.style, half: { closeMs: half.closeMs, low: half.low, ...(half.wave ? { wave: true as const } : {}) } }), false)) return false;
    this.offer = offer;
    this.body.begin({ id, kind: 'hands', source: 'own', yield: () => { if (this.offer === offer) this.cancel(); } });
    this.stats.offered++;
    offer.timer = this.timers.set(() => { if (this.offer === offer && !offer.taken) this.finish(offer, 'not-taken'); }, half.waitMs + HANDS_KNOBS.answerSlackMs);
    return true;
  }

  private later(ms: number, run: () => void): void {
    const handle = this.timers.set(() => { if (this.pendingTimers.delete(handle) && !this.disposed) run(); }, ms);
    this.pendingTimers.add(handle);
  }

  /**
   * The first need of a character reads her ledger. A plan, a game or what her reply wrote is then offered once it is read (2026-12-21: it was thrown
   * away, so the first high five after every start never came). Her own wish and your resting mouse ask again by themselves.
   */
  private afterLoad(characterId: string, source: HandsSource): void {
    const asked = this.cancels;
    void this.options.store.load(characterId).then(() => {
      if (source === 'own' || source === 'rest' || this.disposed || asked !== this.cancels || !this.options.store.loaded(characterId)) return;
      if (this.safe(() => this.options.characterId(), '') === characterId) { if (source === 'reply') this.raise(); else this.tryOffer(source); }
    }).catch(() => {});
  }

  /**
   * Counts, gaps, her mood's chance, her body (the one table, I-279), then the offer itself. True when an offer went to the companion window.
   * `wanted`: your resting mouse that already won her mood's chance and waited for her walk to end (it is not rolled again).
   */
  private tryOffer(source: HandsSource, wanted = false): boolean {
    if (this.offer || this.disposed || !(source === 'reply' ? this.here() : this.safe(() => this.options.free(), false))) return false;
    const characterId = this.safe(() => this.options.characterId(), '');
    if (!characterId) return false;
    if (!this.options.store.loaded(characterId)) { this.afterLoad(characterId, source); return false; }
    const now = this.now(), ledger = this.options.store.ledger(characterId); // the time first: reading her clock may move the ledger's times
    if (!ledger || !handsAllowed(ledger, source, now)) return false;
    const mood = this.safe(() => this.options.mood(characterId), null);
    if (!mood) return false;
    const lean = handsLean(mood);
    const base = source === 'own' ? HANDS_KNOBS.own.chance : source === 'rest' ? HANDS_KNOBS.rest.chance : source === 'reply' ? 1 : HANDS_CHANCE[source];
    // A plan, a game: her mood leans it, gently (she is glad with you either way); her own wish and your resting mouse: fully.
    const factor = source === 'own' || source === 'rest' ? lean.factor : Math.min(1.3, Math.max(0.6, lean.factor));
    if (!wanted && source !== 'reply' && !(this.random() < Math.min(1, base * factor))) return false;
    // I-279: she wants to; may her body start it now? A walk: your mouse waits until she stands, her own wish is not this time.
    const body = this.body.claim('hands', source === 'rest' ? 'user' : 'own', true);
    if (body.verdict === 'wait' && source === 'rest') this.restWaiting = { until: now + HANDS_BODY.restWaitMs, characterId };
    if (body.verdict === 'wait' || body.verdict === 'refuse') return false;
    const use = useOf(source);
    const why: HandWhy[] = source === 'rest' ? ['rest', ...lean.why] : source === 'own' ? (lean.why.length ? [...lean.why] : ['herself'])
      : [source, ...lean.why.filter(w => w === 'shy')];
    const id = newId(), waitMs = Math.round(HANDS_KNOBS.waitMs[use] * (use === 'hold' ? lean.wait : 1));
    const offer: Offer = { id, characterId, use, source, why: [...new Set(why)], at: now, planSince: now - 60_000, timer: null, taken: false };
    const sent = this.safe(() => this.options.send({ type: 'offer', id, use, why: offer.why, waitMs, style: lean.style }), false);
    if (!sent) return false;
    this.offer = offer;
    this.body.begin({ id, kind: 'hands', source: source === 'rest' ? 'user' : 'own', yield: () => { if (this.offer === offer) this.cancel(); } }); // I-279: her reach holds her body
    this.stats.offered++;
    void this.options.store.set(characterId, noteHandsOffer(ledger, source, now)).catch(() => false);
    offer.timer = this.timers.set(() => { if (this.offer === offer && !offer.taken) this.finish(offer, 'not-taken'); }, waitMs + HANDS_KNOBS.answerSlackMs);
    return true;
  }

  private taken(offer: Offer): void {
    offer.taken = true;
    this.body.took(offer.id); // I-279: it is more than hers now (your hand in hers, a pinky, a high five)
    this.stats.taken++;
    const now = this.now(), characterId = offer.characterId;
    this.safe(() => this.options.answered?.(characterId), undefined);
    if (offer.source === 'reply') this.news = { characterId, news: 'met' };
    let first = false;
    if (offer.half) { this.record(offer, 'taken', false); return; } // its own host writes her mood and what the two of you do
    if (offer.use === 'hold') {
      // Holding: stays until let go (the companion window says so); the host's own limit only guards a window that went silent.
      this.timers.clear(offer.timer);
      offer.timer = this.timers.set(() => { if (this.offer === offer) this.finish(offer, 'let-go'); }, HANDS_KNOBS.holdLimitMs);
      this.safe(() => this.options.moment(HANDS_MOMENT_KINDS.hold, characterId, offer.id), undefined);
      const ledger = this.options.store.ledger(characterId);
      if (ledger) {
        const recording = this.safe(() => this.options.recording(), false), next = noteFirstHold(ledger, recording);
        if (next.ledger !== ledger) void this.options.store.set(characterId, next.ledger).catch(() => false);
        if (next.keep) {
          first = true;
          void Promise.resolve(this.options.keepFirstHold?.(characterId, now)).then(kept => { if (kept) this.stats.firstKept++; }).catch(() => false);
        }
      }
    } else if (offer.use === 'high-five') {
      this.safe(() => this.options.moment(HANDS_MOMENT_KINDS['high-five'], characterId, offer.id), undefined);
    } else if (this.safe(() => this.options.recording(), false)) {
      // The pinky promise: the plans noted just before are marked (her plan memory reminds later through its own path).
      const plans = this.safe(() => this.options.recentPlans?.(offer.planSince) ?? [], [] as readonly string[]);
      const ledger = this.options.store.ledger(characterId);
      if (ledger && plans.length) {
        const next = notePromise(ledger, plans, now);
        if (next !== ledger) { this.stats.promised += next.promises.length - ledger.promises.length; void this.options.store.set(characterId, next).catch(() => false); }
      }
    }
    this.record(offer, 'taken', first);
  }

  private finish(offer: Offer, outcome: HandOutcome, refused?: HandsRefusal): void {
    if (this.offer !== offer) return;
    this.offer = null;
    this.timers.clear(offer.timer);
    // I-279: her hand is still on its way back: her body stays held until the page says it is back (a cap guards a quiet page).
    this.body.releasing(offer.id);
    this.returning.set(offer.id, this.timers.set(() => { this.handBack(offer.id); }, HANDS_BODY.backCapMs + (offer.half ? offer.half.closeMs + (offer.half.wave ? HANDS_BODY.waveMs : 0) : 0)));
    if (outcome === 'not-taken') this.stats.notTaken++;
    else if (outcome === 'interrupted' && !offer.taken) this.stats.interrupted++;
    if (offer.source === 'reply' && !offer.taken && outcome === 'interrupted') this.news = { characterId: offer.characterId, news: 'not-done' };
    if (offer.half) { this.halfBack.set(offer.id, offer.half); this.safe(() => offer.half!.ended(outcome, refused), undefined); return; } // not taken: nothing is written anywhere
    const now = this.now(), ledger = this.options.store.ledger(offer.characterId);
    if (ledger) { const next = noteHandsEnd(ledger, outcome, now); if (next !== ledger) void this.options.store.set(offer.characterId, next).catch(() => false); }
    // One line per reach: the taken line was written at the touch; otherwise how it ended (not taken, interrupted before any touch).
    if (!offer.taken) this.record(offer, outcome === 'let-go' ? 'interrupted' : outcome, false);
  }

  private record(offer: Offer, outcome: HandOutcome, first: boolean): void {
    try { this.options.journal?.({ type: 'hands', characterId: offer.characterId, use: offer.use, outcome, why: [...offer.why], ...(first ? { first: true as const } : {}) }); }
    catch { /* A record never changes what she does. */ }
  }
}
