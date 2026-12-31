/**
 * I-136 (Unbound v1 step 2; step 5 uses it again for pulls): the brain side of touches. electron/main.ts registers `touch` with
 * setTouchSink (electron/mood/touch/sink.ts), gives MoodHost `moodPort` (a pinch began, a pat / pinch / snack was accepted, the face for the
 * view), and wires four readers: the reaction journal tap (`reactionPlayed`), the chat turn's words (`chatWords`), the opening choice's
 * claimant (`claims`) and the inner loop's 'touch' line (`promptLine`). Record: docs/claude/2026-11-15-unbound-v1-step2-touch.md.
 *
 * For each touch (all local, no Claude):
 *  1. merge: the same kind and part within knobs.mergeMs is one thing with a count (shared/behaviors/touch-response/merge.ts);
 *  2. face: a new click / pull / pinch picks her face from her mood numbers and character (face.ts), published in MoodView.touchFace;
 *  3. reaction: a new click / pull asks I-037's reaction host for its top body reaction (blush, shy, tilt, pout…; only while that switch is on);
 *  4. write back: a gentle touch nudges closeness up, poking and hard pulls nudge tension up (mood.ts touchLift → MoodHost.lift);
 *  5. speak?: a little after the last touch of a click / pull / pinch, one roll from her mood values and character (speak.ts); yes →
 *     one speech cue (companion: the usual caps; Unbound: none), which the opening choice hands to the inner loop with the touch as its focus;
 *     one of you is busy this moment → the wish waits a little (wish.ts, room.ts); your next turn hearing of the touch ends the wait;
 *     a touch is answered in the conversation it was made in and while it is fresh: a new conversation or a long sleep lets it go;
 *  6. tell: the next chat turn's "用户刚才……" and that proactive turn's line say what happened and what she showed (words.ts);
 *  7. journal: one 'touch' row per decision: kind, part, place, count, face, reaction, outcome, chance in tenths. Never a word.
 */
import type { MoodContext, MoodValues } from '../../../shared/foundation/mood';
import type { MoodView } from '../../../shared/mood/mood-runtime';
import { isTouchWait } from '../../../shared/behaviors/touch-response/room';
import { sameConversation, type ConversationContext } from '../../../shared/mood/mood-context';
import { CLICK_RULES } from '../../../shared/unbound';
import type { HerContact } from '../../../shared/mood/her-state';
import type { TouchEvent, TouchPart, TouchPlace } from '../../../shared/mood/touch';
import type { Dispositions } from '../../../shared/behaviors/reactions/dispositions';
import type { ReactionDoneMark, ReactionNow, ReactionPick } from '../../../shared/behaviors/reactions/interface';
import type { ReactionJournalInput } from '../reactions/host';
import type { MoodTouchPort, TouchEpisode, TouchFaceEvent, TouchFaceId, TouchFaceView, TouchHeldWhy, TouchJournalRow, TouchSpeakOutcome } from '../../../shared/behaviors/touch-response/interface';
import { TOUCH_RESPONSE_KNOBS, type TouchResponseKnobs } from '../../../shared/behaviors/touch-response/knobs';
import { TouchMerger, noteOfTouch, type TouchNote } from '../../../shared/behaviors/touch-response/merge';
import { pickTouchFace, touchFaceView } from '../../../shared/behaviors/touch-response/face';
import { decideTouchSpeech } from '../../../shared/behaviors/touch-response/speak';
import { hurtNow } from '../../../shared/mood/reading';
import { touchLift } from '../../../shared/behaviors/touch-response/mood';
import { TouchBoredomEase } from '../../../shared/behaviors/touch-response/boredom';
import { touchVerb, touchWords, type TouchTell } from '../../../shared/behaviors/touch-response/words';
import { TouchWish } from './wish';
import type { TouchAnswerCap } from '../../../shared/foundation/mood-touch-answer';
import { readPinchStrength, stepStrength, strengthTenths } from '../../../shared/behaviors/touch-response/strength';

/** The mood host as the brain uses it (electron/mood/mood.ts MoodHost). */
export interface TouchMoodPort {
  get(): MoodView;
  lift(lift: { id: string; delta: Partial<MoodValues>; reason: string; context?: MoodContext; keepReason?: boolean; boredomEase?: number }, characterId?: string): boolean;
  touchAttention(mode: 'capped' | 'free', answer?: TouchAnswerCap): boolean;
  touchFaceChanged(): void;
}
export interface TouchTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }

export interface TouchBrainPorts {
  mood(): TouchMoodPort | null;
  /** The character's reaction dispositions (electron/mood/reactions/wiring.ts dispositionsFor). */
  dispositions(view: MoodView): Dispositions;
  /** I-037's reaction host (ReactionHost.touched); absent or null: no reaction. */
  reactions?(): { touched(event: 'click' | 'pull', characterId: string, key: string, body: { part?: TouchPart | null; strength?: number }): ReactionPick | null } | null;
  /** Where the old contacts (pat, pinch, snack) happen now: 'unbound' while she is out (default 'pet'). */
  place?(): TouchPlace;
  journal?(row: TouchJournalRow): void;
  /** Why she could not say it right now, for a touch there (electron/wiring/touch-room-wiring.ts; closed words); null or absent: she can. */
  room?(where: TouchPlace): TouchHeldWhy | null;
  /** Right after the cue: the inner loop really took it (absent: claimed is enough). Before, a refusal there was journaled as "asked". */
  taken?(): boolean;
  clock?(): number;
  random?(): number;
  timers?: TouchTimers;
  knobs?: Partial<TouchResponseKnobs>;
  makeId?(): string;
}

interface Extra {
  face: TouchFaceId | null;
  faceView: TouchFaceView | null;
  reactions: string[];
  /** How many touches of it she was already told about (0: none). */
  toldCount: number;
  /** How many of it one of your turns told her (0: none). */
  turnCount: number;
  decisions: number;
  spoke: boolean;
  /** She decided to answer it, and neither her line nor your turn has taken it up yet. */
  owed: boolean;
  timer: unknown;
  reaction: string | null;
  lifts: number;
}

const SLEEPY = new Set(['light-drowsy', 'drowsy', 'falling-asleep']);
const ASLEEP = new Set(['asleep', 'micro-awake']);
/** The conversation her view names now: a touch is answered only in the one it was made in. */
const contextOf = (view: MoodView): ConversationContext => ({ characterId: view.characterId, ...(view.conversation ? { conversation: view.conversation } : {}) });
/** The contact an episode is, by the name the turn's words know it by: a pinch on her hair is its own. */
const contactOf = (episode: TouchEpisode): string => episode.kind === 'pinch' && episode.part === 'hair' ? 'hair' : episode.kind;
const FACE_EVENTS = new Set<string>(['click', 'pull', 'pinch']);
const REACTION_KIND: Readonly<Record<string, TouchEpisode['kind']>> = { click: 'click', pull: 'pull', pat: 'pat', pinch: 'pinch', feed: 'food' };
/** A proactive line's touch is told while its turn is built (it starts at once; a minute is generous). */
const OFFERED_MS = 60_000;

export class TouchBrain {
  private readonly knobs: TouchResponseKnobs;
  private readonly merger: TouchMerger;
  private readonly ease = new TouchBoredomEase(); // I-306: your click or pull eases her boredom a little
  private readonly extras = new Map<string, Extra>();
  /** By session and, for a pinch that went on in another context, by the press it began as: the same entry (one hold, one face). */
  private readonly pinchFaces = new Map<string, { readonly characterId: string; view: TouchFaceView }>();
  private readonly faceMarks = new Map<string, ReactionDoneMark[]>();
  private readonly lastSpoke = new Map<string, number>();
  private pending: { episodeId: string; characterId: string; at: number } | null = null;
  /** The touch her speech cue is about; `count`: how many of it her prompt told (null: not told). It counts as told once her line is out (answered). */
  private offered: { episodeId: string; characterId: string; at: number; cueId: string; count: number | null; lastAt: number } | null = null;
  /** The old contacts (a pinch) she answered with a line of her own: up to when, by character and kind (untold). */
  private readonly answers = new Map<string, number>();
  private readonly wish: TouchWish;
  /** The face picked for a pinch that has not been one yet (a tap on her cheek opens one too). */
  private unproven: { characterId: string; face: string; at: number } | null = null;
  private latestFace: { characterId: string; view: TouchFaceView } | null = null;
  private readonly clock: () => number;
  private readonly timers: TouchTimers;
  private disposed = false;
  /** The last few decisions (memory only; closed values), newest first. */
  private readonly decisions: TouchJournalRow[] = [];

  constructor(private readonly ports: TouchBrainPorts) {
    this.knobs = { ...TOUCH_RESPONSE_KNOBS, ...ports.knobs, speak: { ...TOUCH_RESPONSE_KNOBS.speak, ...ports.knobs?.speak }, lift: { ...TOUCH_RESPONSE_KNOBS.lift, ...ports.knobs?.lift } };
    this.merger = new TouchMerger(this.knobs, ports.makeId);
    this.clock = ports.clock ?? Date.now;
    this.timers = ports.timers ?? {
      set: (callback, ms) => { const handle = setTimeout(callback, ms); (handle as { unref?: () => void }).unref?.(); return handle; },
      clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    this.wish = new TouchWish({ now: () => this.now(), set: (callback, ms) => this.timers.set(callback, ms), clear: handle => this.timers.clear(handle) }, this.knobs);
  }

  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }
  private now(): number { const at = this.safe(() => this.clock(), Date.now()); return Number.isFinite(at) ? at : Date.now(); }
  private view(): MoodView | null { return this.safe(() => this.ports.mood()?.get() ?? null, null); }
  private extra(id: string): Extra {
    let extra = this.extras.get(id);
    if (!extra) {
      extra = { face: null, faceView: null, reactions: [], toldCount: 0, turnCount: 0, decisions: 0, spoke: false, owed: false, timer: null, reaction: null, lifts: 0 };
      this.extras.set(id, extra);
      while (this.extras.size > 32) {
        const [oldest, old] = this.extras.entries().next().value!;
        if (old.timer !== null) this.timers.clear(old.timer);
        this.extras.delete(oldest);
      }
    }
    return extra;
  }

  /** The tap was that press: its pinch face does not count as one she showed, so the click chooses as if there had been no pinch. */
  private forgetTappedPinch(characterId: string, at: number): void {
    const tapped = this.unproven;
    if (!tapped || tapped.characterId !== characterId || at - tapped.at > CLICK_RULES.maxHoldMs + 250) return;
    this.unproven = null;
    this.faceMarks.set(characterId, (this.faceMarks.get(characterId) ?? []).filter(mark => !(mark.id === tapped.face && mark.at === tapped.at)));
  }

  /** "She at this moment" for the face and the reactions: her mood numbers, character, sleepiness and recent faces. */
  private reactionNow(view: MoodView, at: number, part: TouchPart | null, strength?: number): ReactionNow {
    const phase = view.fatigue?.phase ?? '';
    return { characterId: view.characterId, dispositions: this.safe(() => this.ports.dispositions(view), {} as Dispositions), mood: view.snapshot.primary,
      sleepy: SLEEPY.has(phase), at, recent: [...(this.faceMarks.get(view.characterId) ?? [])],
      values: { ...view.snapshot.values }, baseline: { ...view.parameters.baseline }, evidence: view.parameters.evidence?.level ?? 1,
      boredom: view.snapshot.boredom, longing: view.snapshot.longing, A: typeof view.fatigue?.A === 'number' ? view.fatigue.A : null,
      ...(part ? { part } : {}), ...(strength !== undefined ? { strength } : {}) };
  }

  private pickFace(event: TouchFaceEvent, view: MoodView, episodeId: string, part: TouchPart | null, at: number, strength?: number, session?: string): TouchFaceView {
    const pick = pickTouchFace(event, this.reactionNow(view, at, part, strength), { random: this.ports.random, knobs: this.knobs });
    const marks = [...(this.faceMarks.get(view.characterId) ?? []), { id: pick.face, at }].slice(-16);
    this.faceMarks.set(view.characterId, marks);
    return touchFaceView(`touch-${episodeId}`.slice(0, 160), event, pick.face, at, event === 'pinch' ? this.knobs.pinchFaceMs : this.knobs.faceHoldMs, part, session);
  }

  /** The computer's clock was set (MoodHost.onClockMoved, electron/wiring/mood-wiring.ts): a touch of a moment ago is still a moment ago. */
  clockMoved(by: number): void {
    this.merger.clockMoved(by); this.ease.clockMoved(by); this.wish.clockMoved(by);
    const moved = (view: TouchFaceView): TouchFaceView => ({ ...view, at: view.at + by, until: view.until + by });
    for (const [id, marks] of this.faceMarks) this.faceMarks.set(id, marks.map(mark => ({ ...mark, at: mark.at + by })));
    for (const entry of new Set(this.pinchFaces.values())) entry.view = moved(entry.view);
    if (this.latestFace) this.latestFace = { ...this.latestFace, view: moved(this.latestFace.view) };
    if (this.unproven) this.unproven.at += by;
    if (this.offered) { this.offered.at += by; this.offered.lastAt += by; }
    for (const times of [this.lastSpoke, this.answers]) for (const [key, at] of times) times.set(key, at + by);
  }

  // ---------------------------------------------------------------- touches in

  /** The sink (electron/mood/touch/sink.ts): one validated touch from Unbound or the companion window. Never throws. */
  touch(event: TouchEvent): void {
    try { this.take(noteOfTouch(event)); } catch { /* A touch is never a reason for an error. */ }
  }

  private take(note: TouchNote): TouchEpisode | null {
    if (this.disposed) return null;
    const view = this.view();
    if (!view?.characterId) return null;
    const at = this.now(), stamped = { ...note, at: Number.isFinite(note.at) && Math.abs(note.at - at) < 60_000 ? note.at : at };
    if (note.kind === 'click' && note.part === 'face') this.forgetTappedPinch(view.characterId, at);
    const { episode, fresh, counted } = this.merger.note(view.characterId, stamped, contextOf(view));
    const extra = this.extra(episode.id);
    const asleep = ASLEEP.has(view.fatigue?.phase ?? '');
    if ((episode.kind === 'click' || episode.kind === 'pull') && fresh && view.expressions && !asleep) {
      extra.face = null;
      const face = this.pickFace(episode.kind, view, episode.id, episode.part, at, episode.kind === 'pull' ? episode.strength : undefined);
      extra.face = face.face; extra.faceView = face;
      this.latestFace = { characterId: view.characterId, view: face };
      this.safe(() => this.ports.mood()?.touchFaceChanged(), undefined);
      const pick = this.safe(() => this.ports.reactions?.()?.touched(episode.kind as 'click' | 'pull', view.characterId, episode.id, { part: episode.part,
        ...(episode.kind === 'pull' ? { strength: episode.strength } : {}) }) ?? null, null);
      extra.reaction = pick?.id ?? null;
    }
    // Write back (a click or a pull; the old contacts have their own mood events).
    if (!asleep) {
      const lift = touchLift(episode, { fresh, counted }, this.knobs);
      if (lift) {
        extra.lifts++;
        const ease = episode.kind === 'pull' || fresh ? this.ease.take(view.characterId, episode.id, at) : 0;
        this.safe(() => this.ports.mood()?.lift({ id: `touch-${episode.id}-${extra.lifts}`.slice(0, 160), delta: lift.delta, reason: lift.reason, context: 'neutral', keepReason: true, ...(ease ? { boredomEase: ease } : {}) },
          view.characterId), false);
      }
    }
    if (episode.kind === 'click' || episode.kind === 'pull' || episode.kind === 'pinch') this.schedule(episode, extra);
    return episode;
  }

  /** One roll per merged touch, a little after its last report; once more when it keeps going (repeatAt) and she has not spoken. */
  private schedule(episode: TouchEpisode, extra: Extra): void {
    if (extra.spoke || this.wish.episodeId === episode.id) return; // said, or waiting to be said: no second roll
    if (extra.decisions >= 2 || (extra.decisions === 1 && episode.count < this.knobs.repeatAt)) return;
    if (extra.timer !== null) this.timers.clear(extra.timer);
    const at = this.now();
    const due = Math.max(0, Math.min(episode.lastAt + this.knobs.decideAfterMs, episode.firstAt + this.knobs.decideMaxWaitMs + (extra.decisions ? this.knobs.decideAfterMs : 0)) - at);
    extra.timer = this.timers.set(() => { extra.timer = null; this.safe(() => this.decide(episode.id), undefined); }, due);
  }

  private decide(episodeId: string): void {
    if (this.disposed) return;
    const episode = this.merger.get(episodeId), extra = this.extras.get(episodeId);
    if (!episode || !extra) return;
    extra.decisions++;
    const view = this.view();
    if (!view?.characterId || view.characterId !== episode.characterId) return;
    const phase = view.fatigue?.phase ?? '', at = this.now();
    // Not "just now" any more (this timer came late: the computer slept), or made before a new conversation: nothing to answer.
    if (at - episode.lastAt > this.knobs.decideAfterMs + this.knobs.speakWaitMs || !sameConversation(episode.context, contextOf(view))) return;
    let outcome: TouchSpeakOutcome | null, chance: number | undefined; // null: she wants to say something (its outcome comes with the wish's end)
    if (!view.expressions) outcome = 'off';
    else if (ASLEEP.has(phase)) outcome = 'asleep';
    else {
      const since = this.lastSpoke.get(view.characterId);
      const decision = decideTouchSpeech({ kind: episode.kind, part: episode.part, count: episode.count, strength: episode.strength, heldMs: episode.heldMs,
        values: view.snapshot.values, baseline: view.parameters.baseline, evidence: view.parameters.evidence?.level ?? 1, boredom: Math.min(100, view.snapshot.boredom + this.ease.eased(view.characterId, at)),
        longing: view.snapshot.longing, hurt: hurtNow(view.snapshot), dispositions: this.safe(() => this.ports.dispositions(view), {} as Dispositions), sleepy: SLEEPY.has(phase), asleep: false,
        sinceSpokeMs: since !== undefined && at >= since ? at - since : null }, this.ports.random ?? Math.random, this.knobs);
      chance = Math.max(0, Math.min(9, Math.floor(decision.chance * 10)));
      outcome = decision.speak ? null : 'quiet';
    }
    const write = (speak: TouchSpeakOutcome, why: TouchHeldWhy | null) => this.write({ characterId: view.characterId, kind: episode.kind, part: episode.part, where: episode.where, count: episode.count,
      face: extra.face ?? 'none', reaction: extra.reaction, speak, ...(chance !== undefined ? { chance } : {}),
      ...(episode.kind === 'pinch' && strengthTenths(episode.strength) > 0 ? { strength: strengthTenths(episode.strength) } : {}), ...(why ? { why } : {}) });
    if (outcome) { write(outcome, null); return; }
    extra.owed = extra.turnCount < episode.count; // your turn may have told her already
    this.wish.want({ episodeId, characterId: view.characterId,
      room: () => this.room(episode),
      ask: () => this.ask(episode),
      ended: (speak, why) => {
        if (speak === 'asked') { extra.spoke = true; this.lastSpoke.set(episode.characterId, this.now()); }
        write(speak, why);
      } });
  }

  /** Why she cannot say it now. A busy or away user still lets her keep it as something to say later (the opening choice holds the cue, as before). */
  private room(episode: TouchEpisode): TouchHeldWhy | null {
    const view = this.view();
    if (view?.characterId !== episode.characterId) return 'character';
    if (this.extra(episode.id).turnCount >= episode.count) return 'told';
    const why = this.ports.room?.(episode.where) ?? null;
    // Made before a new conversation: nothing of it is asked for here (a real stop still says its own name).
    if (!sameConversation(episode.context, contextOf(view))) return why && !isTouchWait(why) ? why : 'context';
    if (why === 'meeting' || why === 'away' || why === 'unsure') this.ask(episode);
    return why;
  }

  private write(row: TouchJournalRow): void {
    this.decisions.unshift(row);
    this.decisions.length = Math.min(this.decisions.length, 8);
    this.safe(() => this.ports.journal?.(row), undefined);
  }

  /** One speech cue for this touch: the answers' own cap in the companion window (not her own speech's), none in Unbound. The opening choice claims it (claims()). */
  private ask(episode: TouchEpisode): boolean {
    const mood = this.ports.mood();
    if (!mood) return false;
    this.pending = { episodeId: episode.id, characterId: episode.characterId, at: this.now() };
    let ok = false;
    try { ok = mood.touchAttention(episode.where === 'unbound' ? 'free' : 'capped', { gapMs: this.knobs.answerGapMs, perHour: this.knobs.answerPerHour }); } catch { ok = false; }
    // Claimed (claims() took it) means the opening choice handed it on; a cue held for later (you are in a meeting) is not "asked".
    const claimed = this.pending === null;
    this.pending = null;
    return ok && claimed && (this.ports.taken?.() ?? true);
  }

  // ---------------------------------------------------------------- the mood host's port

  readonly moodPort: MoodTouchPort = {
    started: (kind, session, characterId, press = session, part) => {
      if (kind !== 'pinch' || typeof session !== 'string' || !session) return;
      const view = this.view();
      if (!view?.characterId || view.characterId !== characterId || !view.expressions) return;
      const at = this.now(), held = this.pinchFaces.get(press);
      const goesOn = held?.characterId === characterId && at < held.view.until ? held : null; // the hand never let go: the face she has for it stays
      const entry = goesOn ?? { characterId, view: this.pickFace('pinch', view, `pinch-${session}`, part ?? 'face', at, undefined, session) };
      entry.view = { ...entry.view, session };
      if (!goesOn) this.unproven = { characterId, face: entry.view.face, at };
      for (const id of [press, session]) { this.pinchFaces.delete(id); this.pinchFaces.set(id, entry); }
      while (this.pinchFaces.size > 8) this.pinchFaces.delete(this.pinchFaces.keys().next().value!);
    },
    contacted: (contact, at, characterId, session, strength) => {
      if (contact !== 'pat' && contact !== 'pinch' && contact !== 'food' && contact !== 'hair') return;
      const kind = contact === 'hair' ? 'pinch' : contact;
      const view = this.view();
      if (!view?.characterId || view.characterId !== characterId) return;
      if (kind === 'pinch') this.unproven = null;
      const place = this.safe(() => this.ports.place?.() ?? 'pet', 'pet' as TouchPlace);
      // How far the held cheek was pulled (a pinch only; the host already cut it to 0–1, checked again here): it rides on the one note.
      const pulled = kind === 'pinch' ? readPinchStrength(strength) : null;
      const episode = this.take({ kind, part: contact === 'hair' ? 'hair' : kind === 'pinch' ? 'face' : kind === 'pat' ? 'head' : null, side: null, where: place === 'unbound' ? 'unbound' : 'pet', at,
        ...(pulled !== null ? { strength: pulled } : {}) });
      if (!episode) return;
      const extra = this.extra(episode.id);
      if (kind === 'pinch' && session) {
        const face = this.pinchFaces.get(session);
        if (face && face.characterId === characterId) extra.face = face.view.face;
        // Her face is whatever she last picked while it was held (the stage showed that one); the release does not pick another.
      }
    },
    stepped: (session, step, characterId) => {
      if (typeof session !== 'string' || !session || (step !== 1 && step !== 2)) return;
      const view = this.view(), face = this.pinchFaces.get(session);
      if (!view?.characterId || view.characterId !== characterId || !view.expressions || !face || face.characterId !== characterId) return;
      this.repickPinch(session, face.view, view, stepStrength(step), this.now());
      this.safe(() => this.ports.mood()?.touchFaceChanged(), undefined); // published: the stage eases to it
    },
    face: (characterId, now, cheek) => {
      if (cheek) {
        const pinch = this.pinchFaces.get(cheek);
        if (pinch && pinch.characterId === characterId && now < pinch.view.until) return pinch.view;
      }
      const latest = this.latestFace;
      return latest && latest.characterId === characterId && now >= latest.view.at - 1_000 && now < latest.view.until ? latest.view : null;
    },
  };

  /**
   * The pinch's face was picked when it began (the cheek had not been pulled yet). While it is held and the pull crosses a step (the host
   * tells each step once), she picks again with that strength, the same scoring (a harder pull leans to 「皱眼躲」, face.ts), and the stage
   * eases to it. The latest pick is the one the stage shows, the journal keeps and she is told (contacted reads it from here). The
   * previous pick's "recently shown" mark is taken back, so one pinch counts as one face at a time.
   */
  private repickPinch(session: string, previous: TouchFaceView, view: MoodView, strength: number, at: number): void {
    const kept = (this.faceMarks.get(view.characterId) ?? []).filter(mark => !(mark.id === previous.face && mark.at === previous.at));
    this.faceMarks.set(view.characterId, kept);
    this.pinchFaces.get(session)!.view = this.pickFace('pinch', view, `pinch-${session}`, previous.part ?? 'face', at, strength, session);
  }

  /** The reaction journal tap (electron/mood/reactions/wiring.ts played): what she really showed for a body event. */
  reactionPlayed(entry: ReactionJournalInput): void {
    try {
      const kind = REACTION_KIND[entry.event as string];
      if (!kind) return;
      const done = entry.picks.filter(pick => pick.done).map(pick => pick.id);
      if (!done.length) return;
      const episode = this.merger.recent(entry.characterId, this.now() - this.knobs.recentMs).find(item => item.kind === kind);
      if (!episode) return;
      const extra = this.extra(episode.id);
      for (const id of done) if (!extra.reactions.includes(id)) extra.reactions.push(id);
    } catch { /* Remembering never changes a reaction. */ }
  }

  // ---------------------------------------------------------------- telling her

  private tellOf(episode: TouchEpisode): TouchTell {
    const extra = this.extras.get(episode.id);
    return { kind: episode.kind, part: episode.part, count: episode.count, strength: episode.strength, heldMs: episode.heldMs, ended: episode.ended,
      response: episode.response ?? null, steps: episode.steps ?? 0,
      face: extra?.face ?? null, reactions: [...(extra?.reactions ?? [])] };
  }

  /**
   * The chat turn's "用户刚才……" (electron/mood/her-state-host.ts body): the clicks and pulls she was not told about yet (a moment ago), and
   * the pat / pinch / snack the turn tells (`contacts`, already chosen there) with what she showed. '' when there is nothing beyond the
   * contacts' own words (the line is then exactly as before). Only what these words say counts as told.
   */
  chatWords(contacts: readonly HerContact[], food?: string): string {
    try {
      const view = this.view();
      if (!view?.characterId) return '';
      const now = this.now(), recent = this.merger.recent(view.characterId, now - this.knobs.recentMs);
      const items: { tell: TouchTell; at: number; episode: TouchEpisode | null }[] = [];
      let extraInfo = false;
      for (const episode of recent) {
        if (episode.kind !== 'click' && episode.kind !== 'pull') continue;
        const extra = this.extra(episode.id);
        if (extra.toldCount >= episode.count) continue;
        items.push({ tell: this.tellOf(episode), at: episode.lastAt, episode });
        extraInfo = true;
      }
      for (const contact of contacts) {
        const episode = recent.find(item => contactOf(item) === contact) ?? null;
        const count = this.sinceTold(recent, contact), several = contact !== 'pat' && count >= 2;
        const tell: TouchTell = episode ? { ...this.tellOf(episode), count } : contact === 'hair' ? { kind: 'pinch', part: 'hair' } : { kind: contact };
        for (const one of recent) if (contactOf(one) === contact) this.toldInTurn(one);
        if (several || tell.face || tell.reactions?.length) extraInfo = true;
        items.push({ tell, at: episode?.lastAt ?? 0, episode: null });
      }
      if (!extraInfo) return '';
      items.sort((a, b) => b.at - a.at);
      const line = touchWords(items.map(item => item.tell), food, this.knobs);
      for (const item of items) if (item.episode) { this.extra(item.episode.id).toldCount = item.episode.count; this.toldInTurn(item.episode); }
      return line;
    } catch { return ''; }
  }

  /** How many of this contact were made a moment ago and not told yet (in your turn, or by a line of hers). */
  private sinceTold(recent: readonly TouchEpisode[], contact: HerContact): number {
    return recent.filter(one => contactOf(one) === contact).reduce((sum, one) => { const extra = this.extra(one.id); return sum + Math.max(0, one.count - Math.max(extra.toldCount, extra.turnCount)); }, 0);
  }

  /** 暗号: these taps were one of your signals and she answered it (or is told of it as one): no line of hers follows, and they are not told again as pokes. */
  answeredLocally(characterId: string): void {
    try {
      const episode = this.merger.recent(characterId, this.now() - this.knobs.recentMs).find(one => one.kind === 'click');
      if (!episode) return;
      const extra = this.extra(episode.id);
      if (extra.timer !== null) { this.timers.clear(extra.timer); extra.timer = null; }
      if (this.wish.episodeId === episode.id) this.wish.drop('told');
      extra.spoke = true; extra.owed = false; extra.toldCount = extra.turnCount = episode.count;
    } catch { /* Her answer to the signal goes on. */ }
  }

  /** I-304: your pokes and pulls of a moment ago in words, whether or not she was told (she waits for your answer: a touch is told with it). The times are on the clock as it stands (`clockMoved`): not `MoodHost.asOf` again. */
  pokesAndPulls(characterId: string): { kind: string; words: string; at: number }[] {
    try {
      return this.merger.recent(characterId, this.now() - this.knobs.recentMs).filter(one => one.kind === 'click' || one.kind === 'pull')
        .map(one => ({ kind: one.kind, words: touchVerb(this.tellOf(one), undefined, this.knobs), at: one.lastAt })).filter(one => one.words);
    } catch { return []; }
  }

  /** Your turn told her of it: her reply takes it up, and she does not say it again by herself, decided already or not yet (room). */
  private toldInTurn(episode: TouchEpisode | null | undefined): void { if (episode) { const extra = this.extra(episode.id); extra.turnCount = episode.count; extra.owed = false; } }

  /** The opening choice's claimant: this speech cue is the one she just asked for to answer a touch. */
  claims(cue: { id?: unknown; kind?: unknown; at?: unknown; source?: unknown } | null | undefined): boolean {
    const pending = this.pending;
    if (!pending || !cue || cue.kind !== 'speech' || cue.source !== undefined) return false;
    this.pending = null;
    this.offered = { ...pending, at: this.now(), cueId: typeof cue.id === 'string' ? cue.id : '', count: null, lastAt: 0 };
    return true;
  }

  /** The speech cue `cueId` answers your own touch: at night or drowsy it may still be said, softly (shared/behaviors/touch-response/night.ts). */
  answersHand(cueId: string): boolean { return cueId !== '' && this.offered?.cueId === cueId; }

  /** The inner loop's 'touch' focus line: what just happened and what she showed (one short sentence; '' when there is none). */
  promptLine(characterId: string): string {
    try {
      const offered = this.offered;
      if (!offered || offered.characterId !== characterId || this.now() - offered.at > OFFERED_MS) return '';
      const episode = this.merger.get(offered.episodeId);
      if (!episode) return '';
      offered.count = episode.count; offered.lastAt = episode.lastAt;
      return touchWords([this.tellOf(episode)], undefined, this.knobs);
    } catch { return ''; }
  }

  /**
   * How her answer ended (the inner loop's touch.done). Out: this touch counts as told, so your next turn does not tell her again what she
   * just answered. Not out (you spoke first, she chose silence): it stays untold and your next turn takes it up.
   */
  answered(cueId: string, delivered: boolean): void {
    const offered = this.offered;
    if (!offered || offered.cueId !== cueId) return;
    this.offered = null;
    const episode = this.merger.get(offered.episodeId);
    if (!delivered || !episode || offered.count === null) return;
    const extra = this.extra(episode.id);
    extra.toldCount = offered.count; extra.owed = false;
    this.answers.set(`${offered.characterId}:${contactOf(episode)}`, offered.lastAt);
  }

  /**
   * The contacts your next turn may tell: not the ones she already answered with a line of her own (a later one is told). `owed`: she decided
   * to answer it and could not yet, or is about to decide; the turn says it in words even when the mood note names it as a cause
   * (shared/mood/her-state.ts contactsToTell), so your reply takes the pinch up as it does a click or a pull.
   */
  untold<T extends { readonly kind: HerContact; readonly at: number }>(contacts: readonly T[] = []): (T & { readonly owed?: boolean })[] {
    const id = this.view()?.characterId;
    if (!id) return [...contacts];
    const recent = this.merger.recent(id, this.now() - this.knobs.recentMs);
    return contacts.filter(item => { const upTo = this.answers.get(`${id}:${item.kind}`); return upTo === undefined || item.at > upTo; }).map(item => {
      const episode = recent.find(one => contactOf(one) === item.kind), extra = episode && this.extras.get(episode.id);
      // Several of them are said in words too: the mood note names one.
      const several = item.kind !== 'pat' && this.sinceTold(recent, item.kind as HerContact) >= 2;
      return several || extra && (extra.owed || extra.timer !== null) ? { ...item, owed: true } : item;
    });
  }

  /** The last few decisions, newest first (memory only). */
  recent(): readonly TouchJournalRow[] { return this.decisions.map(row => ({ ...row })); }

  dispose(): void {
    this.disposed = true;
    this.wish.dispose();
    for (const extra of this.extras.values()) if (extra.timer !== null) { this.timers.clear(extra.timer); extra.timer = null; }
  }
}

export function createTouchBrain(ports: TouchBrainPorts): TouchBrain { return new TouchBrain(ports); }
