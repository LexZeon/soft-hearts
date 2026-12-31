// Unbound's close moments and marker words (docs/claude/2026-12-29-split-wiring.md; moved from unbound-wiring.ts, nothing changed): what her
// arms can do on each model, what she can do now for her turn's marker words, the frames her words wait at, the notice of an interrupted
// kiss / hug, and what her close moments read and write. startUnbound (unbound-wiring.ts) puts them into her host.
// No module-level side effects: nothing here runs on import.
import { FOREHEAD_NOT_COME_FACT } from '../../shared/unbound/close-moments'; // I-309 B18
import { BeatSituation, MAIN_KEY, speakerArms, CloseBeatSequence, CloseCutNotice } from '../unbound';
import { stageHostOf } from './unbound-stage-wiring';
import { speechBeatsFor } from '../brain';
import { bodyHold } from './body-hold-wiring';
import { ArmAbilityNotes } from '../../shared/unbound/arm-ability';
import { needs, unbound, unboundHistory, unboundStage, unboundTyping, type UnboundWiring } from './unbound-wiring';

/** The model check's reads her full-screen face and her marker words ask (connectUnboundCapabilities); null until stage-model-wiring connects them. */
export let capabilityView: (() => Promise<unknown>) | null = null;
let capabilityViewOf: ((modelUrl: string) => Promise<unknown>) | null = null;
/** I-154 follow-up: stage-model-wiring connects the model check's read (getModelCapabilities) once it has made it; her full-screen face reads it. */
export function connectUnboundCapabilities(view: () => Promise<unknown>, viewOf?: (modelUrl: string) => Promise<unknown>): void { capabilityView = view; capabilityViewOf = viewOf ?? null; } // 12-15: viewOf, another model's (someone else on stage)

/**
 * 2026-12-15 (Codex T-1086): what her arms can do on each model a page built (shared/unbound/arm-ability.ts): her full-screen page tells it
 * (herFact 'arm-reach'), the companion and control windows too (noteJournalFact 'arm-reach', memory-handlers-wiring.ts). Read for the model shown now.
 */
let armNotesHost: ArmAbilityNotes | null = null;
const armNotes = () => armNotesHost ??= new ArmAbilityNotes(); // made on first use
export function noteArmAbility(value: unknown): boolean { return armNotes().take(value); }
/** I-185: what she can do now for her turn's marker words (electron/unbound/beat-situation.ts); made once, on first use. */
let beatSituationHost: BeatSituation | null = null;
/** The model someone else on stage shows (null: not on stage or not known). */
const onStageModel = (id: string): string | null => stageHostOf(unboundStage(), id) ? unboundStage()?.modelUrlOf(id) ?? null : null;
export function beatSituation(): BeatSituation {
  beatSituationHost ??= new BeatSituation({
    state: () => unbound?.state ?? 'normal', companionShown: () => needs().store.current.pet.visible !== false, // no-pet-ok: the stored settings field's own name
    view: () => needs().companion?.mood.get() ?? null, asleep: () => needs().peek.asleep(), armsHeld: () => bodyHold().holds('game', 'give', 'hands'), inCall: () => needs().peek.inCall(),
    card: () => capabilityView ? capabilityView() : Promise.resolve(null), mainModel: () => needs().store.current.model?.url ?? null, // T-1957: her card only for the model she shows
    closeNow: () => unboundTyping?.typingNow() ? 'typing' : null, // 2026-11-23
    bodyActs: () => unbound?.bodyActs === true, // I-128, this run only, off by default
    walkBody: () => bodyHold().ask('walk', 'reply'), // I-279: her "go where" words: asleep, a pull, a peek or kiss / hug, a hand reach you asked for or a held hand, a game, an offer
    body: () => bodyHold().ask('close', 'reply'), // I-279: a pull, a peek or kiss / hug still on, a game, an offer: her body's table (what the peek host asks too)
    arms: speaker => speakerArms(speaker, { main: () => needs().store.current.model?.url, onStage: onStageModel, own: id => unboundStage()?.ownArmsConflictOf(id) ? 'conflict' : unboundStage()?.ownArmsOf(id), notes: url => armNotes().forModel(url) }), // the model of the one whose turn it is (c598 item 7); hers: her own page's report first (12-15)
    speakerModel: onStageModel, speakerCard: (_id, url) => capabilityViewOf ? capabilityViewOf(url) : Promise.resolve(null), // 12-15: her own model's check-up and your choice for it, never the first one's
    others: () => (unboundStage()?.keys() ?? []).filter(key => key !== MAIN_KEY),
  });
  return beatSituationHost;
}

/** c600 (T-1244 points 9, 10): a choice for a model changed (the gesture switch): her next turn's cards are read again now. */
export function beatChoiceChanged(): void { beatSituationHost?.choiceChanged(); }

/** DeepSeek c598 item 7: her beats' turn of someone else on stage reads her own arms (null or the first one's id: as before). */
export function beatTurnSpeaking<T>(speaker: string | null | undefined, run: () => T): T { return beatSituationHost ? beatSituationHost.speaking(speaker, run) : run(); }

/**
 * 2026-11-23 / I-203: her words wait only at the frames she placed (electron/unbound/close-sequence.ts); one for the app, made on first use. A kiss's
 * contact pauses her bubble's follow clocks; an interrupted kiss / hug of her reply stops her bubble and her reading of it ('interrupt').
 */
let closeSequenceHost: CloseBeatSequence | null = null;
export const closeSequence = () => closeSequenceHost ??= new CloseBeatSequence({ setTimer: (run, ms) => { const timer = setTimeout(run, ms); timer.unref?.(); return timer; },
  clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  capped: kind => { if (kind) try { needs().appJournal.record({ type: 'close-beat-skipped', characterId: needs().companion?.mood.get().characterId ?? null, kind, block: 'waited' }); } catch { /* the journal never holds her words */ } },
  contact: on => { if (on) unbound?.bubbleHold.pause(); else unbound?.bubbleHold.resume(); },
  cut: () => { const shown = unbound?.bubbleHold.cut() ?? null; needs().cancelCompletedReply(undefined, 'interrupt'); return shown; } });
/** I-203: an interrupted kiss / hug of her reply: its facts for one immediate turn (the moments' path) or her next chat turn; made on first use. */
export let closeCutHost: CloseCutNotice | null = null;
export const closeCutNotice = (): CloseCutNotice => closeCutHost ??= new CloseCutNotice({ language: owner => speechBeatsFor(needs().store.directory).cardLanguage(owner), told: owner => { if (!owner || owner === needs().companion?.mood.get().characterId) unboundHistory?.toldCut(); } });

/**
 * I-184: what her close moments read (her mood view and stage, you typing, a game) and write (the mood moment, her next turn's line). 2026-11-23:
 * a kiss / hug she wrote that did not walk up and an action you ended each write one journal row and one line for her next turn.
 */
export function closeMomentWiring(): NonNullable<UnboundWiring['close']> {
  const mood = () => needs().companion?.mood, characterId = () => mood()?.get().characterId ?? null;
  return {
    view: () => mood()?.get() ?? null,
    typing: () => unboundTyping?.typingNow() ?? false, // keystrokes now, not the box being open (I-279: a pull, a game, her hand: her body's ledger)
    moment: kind => mood()?.moments.note(kind) ?? false, happened: item => unboundHistory?.closeMoment(item),
    notCome: () => unboundHistory?.bodyFact(FOREHEAD_NOT_COME_FACT), // I-309 B18
    notes: {
      missed: (kind, block) => { unboundHistory?.closeMissed({ kind, block, at: Date.now() }); }, // its journal row: `outcome` (2026-11-25)
      outcome: fate => { needs().appJournal.record({ type: 'close-beat', characterId: characterId(), ...fate }); }, // 2026-11-25: one row per kiss / hug she wrote
      notReached: kind => { needs().appJournal.record({ type: 'close-beat-skipped', characterId: characterId(), kind, block: 'unreached' }); unboundHistory?.closeMissed({ kind, block: 'unreached', at: Date.now() }); },
      interrupted: (action, by) => { needs().appJournal.record({ type: 'action-interrupted', characterId: characterId(), action, by }); unboundHistory?.interrupted({ action, by, at: Date.now() }); },
    },
    sequence: closeSequence(),
  };
}
