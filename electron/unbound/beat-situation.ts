/**
 * I-185 第 3 条 (docs/claude/2026-11-22-i185-words-kiss-hug.md): what she can do right now, for her turn's one short line about the marker
 * words she cannot use (shared/behaviors/speech-beats/availability.ts). The wiring (electron/wiring/unbound-wiring.ts) gives the readers;
 * each turn reads them once (electron/brain/speech-beats/host.ts situate). Only "possible now" and "this model can": never her character.
 *
 * The capability card is read in the background (the model check's read is async) and kept: a turn uses the last card read, and the first
 * turn before any read leaves nothing out for the model.
 *
 * 2026-12-15 (docs/claude/2026-12-15-company-arm-hints.md): a turn of someone else on stage reads HER model's card (its check-up and your choice
 * for that model, kept per id and model URL) and her own page's arm report (`speakerArms`); not known is not known, never the first one's.
 */
import { deriveModelCapabilities, type ModelCapabilityView } from '../../shared/stage';
import { speechBeatSituationOf, type SituationCard, type SituationView, type SpeechBeatSituation, type SpeechBeatWord } from '../../shared/brain';
import type { BodyAnswer } from '../../shared/actions';
import { SPEECH_BEAT_ARM_POSES, armWordsCannot, type ArmAbilityReport } from '../../shared/unbound/arm-ability';

export interface BeatSituationReads {
  /** 'unbound' while she is out in full-screen. */
  state(): string;
  /** The companion window's 显示桌宠 (out in full-screen she is always shown: a full-screen program never hides her, I-199). */
  companionShown(): boolean;
  view(): SituationView | null;
  asleep(): boolean;
  /** A game, an offer or her reach holds her arms. */
  armsHeld(): boolean;
  inCall(): boolean;
  /** The model check's read for the current model (async). */
  card?(): Promise<unknown>;
  /**
   * Finger ownership round 4 (Codex T-1957): the model the first one shows now (its URL; null: not known). Her card is used only when it was
   * read for this model: on the first turn after a model change the card of the model before is not hers (it could leave out what she can do,
   * or offer what you switched off). Absent: the card is used as read (as before).
   */
  mainModel?(): string | null | undefined;
  /** 2026-11-23: full-screen only, why a kiss / hug could not walk up right now for what is not her body ('typing'), or null. */
  closeNow?(): unknown;
  /** I-279: full-screen only, her body's one table on a kiss / hug of her reply now (column close.reply): what the peek host will ask too. */
  body?(): Pick<BodyAnswer, 'verdict' | 'why'> | null;
  /** I-279: full-screen only, the same table on a walk her reply writes now (column walk.reply): what the life host's goAsk will ask too. */
  walkBody?(): Pick<BodyAnswer, 'verdict' | 'why'> | null;
  /** I-128: the experimental "her body does it" switch is on (spin, point). Absent or false: her sentence is as it was. */
  bodyActs?(): boolean;
  /**
   * 2026-12-15 (Codex T-1086): what her arm layer reported for the model of the one whose turn this is (shared/unbound/arm-ability.ts
   * ArmAbilityNotes.forModel of that model's URL, `speakerModelUrl`); null: no report for that model (unknown: nothing is left out for it).
   * `speaker`: null for the first one (the current character), else the id of someone else on stage whose turn it is (`BeatSituation.speaking`).
   */
  arms?(speaker: string | null): ArmAbilityReport | null;
  /**
   * 2026-12-15 (docs/claude/2026-12-15-company-arm-hints.md; Codex T-1238, T-1241, T-1242): someone else on stage, the URL of the model she
   * shows now (null: not known). Her turn reads her own model's check-up (`speakerCard`), never the first one's card.
   */
  speakerModel?(speaker: string): string | null;
  /** The check-up read of that model (ModelCapabilityView of HER model: its profile, haiku's matches, the user's choice for it); null: not known. */
  speakerCard?(speaker: string, modelUrl: string): Promise<unknown>;
  /** The others on stage now (their ids): each turn reads their cards too, so her first turn after anyone's finds hers read. */
  others?(): readonly string[];
}

/**
 * 2026-12-15: the arm report a turn reads. The first one (no speaker): the notes' report for the model shown now. Someone else on stage: the report
 * her own page made on this entry (`own`, company/own-arms.ts) when it is for the model she shows, else the notes' report for her model's URL (the
 * same model measured in another window); a report of another model is never taken (stale: an earlier model or entry).
 */
export function speakerArms(speaker: string | null, reads: { main(): string | null | undefined; onStage(id: string): string | null | undefined;
  own(id: string): ArmAbilityReport | null | undefined | 'conflict'; notes(modelUrl: string): ArmAbilityReport | null | undefined }): ArmAbilityReport | null {
  const url = speakerModelUrl(speaker, reads);
  if (!url) return null;
  if (speaker !== null) {
    const own = safe(() => reads.own(speaker) ?? null, null);
    if (own === 'conflict') return null; // c600 (T-1314): her own reports disagreed on this entry: unknown, not the shared record's
    if (own && own.modelUrl === url) return own;
  }
  return safe(() => reads.notes(url) ?? null, null);
}

/**
 * DeepSeek c598 item 7: the model whose arms her turn line speaks of. The first one (no speaker): the model shown now. Someone else on stage
 * (I-209 step 3: her own turn, her own page and arms): her own model; null when it is not known (unknown: nothing is left out, never the
 * first one's report in her place).
 */
export function speakerModelUrl(speaker: string | null, reads: { main(): string | null | undefined; onStage(id: string): string | null | undefined }): string | null {
  try { return (speaker === null ? reads.main() : reads.onStage(speaker)) || null; } catch { return null; }
}

/**
 * I-279: the table's answer as this turn's word for her kiss and hug (null: they may walk up, a hand reach of hers giving way). Asleep is the
 * situation's own (every word); a walk of hers gives way to them.
 */
export function closeNowOfBody(answer: Pick<BodyAnswer, 'verdict' | 'why'> | null | undefined): 'pulled' | 'busy' | 'arms' | null {
  if (!answer || answer.verdict === 'start' || answer.verdict === 'yield') return null;
  switch (answer.why) {
    case 'pulled': return 'pulled';
    case 'peek': case 'close': return 'busy';
    case 'game': case 'give': case 'hands': return 'arms';
    default: return null;
  }
}

/**
 * I-279: the table's answer on a walk her reply writes, as this turn's reason for her "go where" words (null: they may walk; a walk that waits,
 * or one that makes her own reach go back first, is not a no). A touch never stops a walk she writes, nor does a walk of hers (the table).
 */
export function goNowOfBody(answer: Pick<BodyAnswer, 'verdict' | 'why'> | null | undefined): 'asleep' | 'pulled' | 'close' | 'hands' | 'game' | 'give' | null {
  if (!answer || answer.verdict !== 'refuse') return null;
  switch (answer.why) {
    case 'asleep': case 'pulled': case 'hands': case 'game': case 'give': return answer.why;
    case 'peek': case 'close': return 'close';
    default: return null;
  }
}

/**
 * The card as this reads it: "能做手势" (her arm bones, and the user's choice). No profile yet: null (not known; nothing left out), except the
 * user's own "off" for this model (2026-12-15: a choice the user really set holds even before the bones are read).
 */
export function beatCardOf(value: unknown): BeatCard | null {
  const view = value as Partial<ModelCapabilityView> | null | undefined;
  if (!view || typeof view !== 'object') return null;
  if (!view.profile) return view.record?.choices?.gesture === 'off' ? { gesture: { enabled: false } } : null;
  try {
    const card = deriveModelCapabilities(view.profile, view.record?.choices ?? {}, view.record?.haiku ?? {});
    // Finger ownership round 3: the card's gesture is on with one whole arm (T-1916). Round 4 (T-1921's full-screen half): both stages give her
    // hand words to a hand the arm layer can draw (beat-hand-side.ts beatOnAHand: the right, else the left), so one whole arm is enough here too;
    // with the right arm out the words wait for this model's own arm report (armWordsNow).
    const enabled = card.gesture.enabled === true;
    return enabled && card.gesture.sideOut?.side === 'right' ? { gesture: { enabled }, rightOutFor: typeof view.modelUrl === 'string' ? view.modelUrl : '' } : { gesture: { enabled } };
  } catch { return null; }
}

/** The card as this keeps it: round 4 adds the model whose right arm is out, so her hand words wait for that model's report of her left hand. */
export type BeatCard = SituationCard & { rightOutFor?: string };

/**
 * The arm words her turn leaves out (finger ownership round 4; Codex T-1948, T-1951): those neither hand can play by the arm layer's report
 * (armWordsCannot: the right, else the left). With her right arm out, all of them until a report of that same model says her left can: a left
 * hand is never inferred, and an unknown ability keeps the limit the card had.
 */
export function armWordsNow(card: BeatCard | null, report: ArmAbilityReport | null): SpeechBeatWord[] {
  if (card?.rightOutFor !== undefined && (!report || report.modelUrl !== card.rightOutFor)) return Object.keys(SPEECH_BEAT_ARM_POSES) as SpeechBeatWord[];
  return armWordsCannot(report);
}

const safe = <T>(read: () => T, fallback: T): T => { try { const value = read(); return value ?? fallback; } catch { return fallback; } };

/** How many others' cards are kept (one per character on stage; the stage holds three). */
const SPEAKER_CARDS_KEEP = 8;

export class BeatSituation {
  private card: BeatCard | null = null;
  /** The model the first one's card was read for (its view's URL; null: the view named none). */
  private cardModel: string | null = null;
  /** 2026-12-15: someone else's card on stage, by her id, with the model URL it was read for (a card of another model is never used). */
  private readonly cards = new Map<string, { modelUrl: string; card: BeatCard | null }>();
  /** The latest read asked per id: an older read that answers late does not overwrite a newer one. */
  private readonly asked = new Map<string, number>();
  private reads_ = 0;
  private mainReads = 0;
  /** Whose turn `now()` is read for (null: the first one's). Set only around one synchronous begin (`speaking`). */
  private speaker: string | null = null;
  constructor(private readonly reads: BeatSituationReads) {}

  /**
   * DeepSeek c598 item 7 (I-209 step 3): a turn of someone else on stage reads her own arms. The chat turn begins her beats inside this
   * (the turn reads `now()` once, synchronously, as it begins: electron/brain/speech-beats/host.ts begin); null or the first one's id: as before.
   */
  speaking<T>(speaker: string | null | undefined, run: () => T): T {
    const before = this.speaker;
    this.speaker = typeof speaker === 'string' && speaker ? speaker : null;
    try { return run(); } finally { this.speaker = before; }
  }

  /** Starts a read of the card (kept for the next turn). An older read that answers after a newer one was asked is dropped (c600). */
  refresh(): void {
    const read = this.reads.card;
    if (!read) return;
    const asked = ++this.mainReads;
    try {
      void Promise.resolve(read()).then(value => {
        if (asked !== this.mainReads) return;
        const url = (value as { modelUrl?: unknown } | null)?.modelUrl;
        this.card = beatCardOf(value); this.cardModel = typeof url === 'string' && url ? url : null;
      }, () => {});
    } catch { /* the model check is not ready */ }
  }

  /**
   * c600 (Codex T-1244 points 9, 10): the user changed a choice for a model (the gesture switch). Reads the cards again now, the first one's and
   * everyone else's on stage, so her next turn already uses what was set, without waiting for someone to speak first. The cards kept stay in use
   * until the new read answers (a read asked earlier no longer overwrites it).
   */
  choiceChanged(): void {
    this.refresh();
    for (const id of safe(() => this.reads.others?.() ?? [], [] as readonly string[])) if (typeof id === 'string' && id) this.speakerCard(id);
  }

  /**
   * 2026-12-15 (docs/claude/2026-12-15-company-arm-hints.md): someone else's turn reads the card of HER model: the last one read for the model
   * she shows now, and a fresh read for her next turn. Her model not known, or not read yet for it: null (unknown, nothing left out for it), never
   * the first one's card in its place.
   */
  private speakerCard(speaker: string): BeatCard | null {
    const modelUrl = this.reads.speakerModel ? safe(() => this.reads.speakerModel!(speaker), null) : null;
    if (!modelUrl || !this.reads.speakerCard) { this.cards.delete(speaker); return null; }
    const asked = ++this.reads_;
    this.asked.set(speaker, asked);
    try {
      void Promise.resolve(this.reads.speakerCard(speaker, modelUrl)).then(value => {
        if (this.asked.get(speaker) !== asked) return;
        const view = value as { modelUrl?: unknown } | null;
        // A view of another model (the read resolved another URL) is not hers: not known.
        const card = view && typeof view === 'object' && view.modelUrl !== undefined && view.modelUrl !== modelUrl ? null : beatCardOf(value);
        this.cards.delete(speaker); this.cards.set(speaker, { modelUrl, card });
        while (this.cards.size > SPEAKER_CARDS_KEEP) this.cards.delete(this.cards.keys().next().value!);
      }, () => {});
    } catch { /* the model check is not ready */ }
    const kept = this.cards.get(speaker);
    return kept && kept.modelUrl === modelUrl ? kept.card : null;
  }

  /**
   * The first one's card for the model she shows now (Codex T-1957): a card read for another model is not known (null: nothing is left out by it;
   * your switch "off" still stops her hands on the stage, beat-hand-side.ts handBeatsOff). No mainModel read: the card as read.
   */
  private mainCard(): BeatCard | null {
    if (!this.reads.mainModel) return this.card;
    const now = safe(() => this.reads.mainModel!() ?? null, null);
    return now && this.cardModel === now ? this.card : null;
  }

  /** Now (and a fresh read of the card for the next turn). */
  now(): SpeechBeatSituation {
    this.refresh();
    const card = this.speaker === null ? this.mainCard() : this.speakerCard(this.speaker);
    for (const id of safe(() => this.reads.others?.() ?? [], [] as readonly string[])) if (typeof id === 'string' && id && id !== this.speaker) this.speakerCard(id);
    const full = safe(() => this.reads.state(), 'normal') === 'unbound';
    const body = full && this.reads.body ? safe(() => this.reads.body!(), null) : null;
    const walk = full && this.reads.walkBody ? safe(() => this.reads.walkBody!(), null) : null;
    return speechBeatSituationOf({
      surface: full ? 'full' : 'window',
      shown: full || safe(() => this.reads.companionShown(), true),
      view: safe(() => this.reads.view(), null), asleep: safe(() => this.reads.asleep(), false),
      armsHeld: safe(() => this.reads.armsHeld(), false), inCall: safe(() => this.reads.inCall(), false), card,
      closeNow: full ? closeNowOfBody(body) ?? safe(() => this.reads.closeNow?.() ?? null, null) : null, closeByBody: !!body,
      goNow: goNowOfBody(walk), bodyActs: full && safe(() => this.reads.bodyActs?.() === true, false), // I-128
      armsCannot: armWordsNow(card, this.reads.arms ? safe(() => this.reads.arms!(this.speaker), null) : null),
    });
  }
}
