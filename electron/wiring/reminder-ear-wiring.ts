// I-317: 提醒让小模型来听 (electron/initiative/moments/by-ear/), wired to the app. initiative-moments-wiring.ts starts it once with the moments; the chat
// turn hands it the user's own words (brain-chat-wiring.ts), her turn's line is asked for with the other facts (brain-turn-facts-wiring.ts), a call's
// words come through initiative-moments-wiring.ts. With the switch off (早开的新功能 'reminder-by-ear') every answer here is "not mine": nothing is asked,
// no process is started, and the sentence is read as before. No module-level side effects.
import type { EarNote } from '../../shared/foundation/reminder-ear-view';
import { settleWithin } from '../foundation/settle-within';
import { SAVED_LINE, UNSAVED_LINE } from '../initiative/moments/by-ear/words';
import { speaksOfReminders } from '../initiative/moments/by-ear/mention';
import type { PastedMarks } from '../../shared/foundation/pasted-marks';
import { earlyOn } from '../../shared/foundation/early-features';
import { ownWords } from '../brain/she-hears/own-words';
import { ByEar } from '../initiative/moments/by-ear/ear';
import { listReminders } from '../initiative/moments/by-ear/apply';
import { deafLine } from '../initiative/moments/by-ear/deaf';
import { ByEarModel } from '../initiative/moments/by-ear/model';
import type { MomentHost } from '../initiative';
import type { ReminderStore } from '../initiative/moments/reminder-store';
import type { RepeatReminders } from '../initiative/moments/reminder-repeats';

export interface ByEarNeeds {
  readonly host: MomentHost;
  readonly reminders: ReminderStore;
  readonly repeats: RepeatReminders;
  characterId(): string | null;
  /** 「允许记录」. */
  recording(): boolean;
  /** The help card is up or may come, or a danger sign is fresh. */
  danger(): boolean;
  claude(): boolean;
  chatBusy(): boolean;
  onTurnsRemoved(listener: (turnIds: ReadonlySet<string>) => void): void;
  /** A window with no list of messages (the companion's): no line can be written there. */
  noLine?(sender: number): boolean;
  /** Whether an alarm of her own is waiting. */
  herAlarms?(): boolean;
  /** Tests only. */
  on?(): boolean;
  ask?(prompt: string, signal: AbortSignal, whose: string): Promise<string>;
  waitMs?: number;
}

/** How long a reminder just noted is still the one short words are about (ear.ts LATELY_MS). */
const LATELY_MS = 10 * 60_000;
let ear: ByEar | null = null, model: ByEarModel | null = null, needs: ByEarNeeds | null = null, watching = false;
const on = (): boolean => needs?.on?.() ?? earlyOn('reminder-by-ear');
const safe = <T>(read: () => T, fallback: T): T => { try { return read(); } catch { return fallback; } };

export function wireByEar(given: ByEarNeeds): ByEar {
  needs = given; watching = false; toldBy = new Map(); inCall = NO_FACT;
  model = given.ask ? null : new ByEarModel({ allowed: () => on() && safe(() => given.claude(), false), whose: () => given.characterId(), busy: () => given.chatBusy(),
    log: line => { try { console.info('[soft hearts] reminder-by-ear', line); } catch { /* Best effort. */ } } });
  ear = new ByEar({
    on, allowed: () => given.recording() && !given.danger() && given.claude(),
    characterId: () => given.characterId(), now: () => given.host.time(), rangLately: () => given.host.rangLately(),
    ask: (prompt, signal, whose) => given.ask ? given.ask(prompt, signal, whose) : model!.ask(prompt, signal, whose),
    reminders: () => given.reminders, repeats: () => given.repeats,
    ...(given.herAlarms ? { herAlarms: () => given.herAlarms!() } : {}),
    cancelled: (characterId, id) => given.host.userCancelled(characterId, id), noted: characterId => given.host.userNoted(characterId),
    notedLine: (done, to) => given.host.notedLine(done.item!, to),
    get waitMs() { return given.waitMs; }, // read at each use
  });
  return ear;
}

/** A chat turn with the user is beginning: a process is made ready for a sentence about a reminder (no usage). */
export function byEarWant(): void { if (on()) safe(() => model?.want(), undefined); }

/** Why a turn's message is not the user speaking: somebody else is, a line the app wrote, a command of the app's, an answer by a nod. */
export interface NotTheUsers { readonly visitor?: unknown; readonly readout?: unknown; readonly command?: unknown; readonly nodded?: unknown }
/** The typed message of turn `turnId`. Only what the user typed, or said by dictation, is read. */
export function byEarHear(turnId: string, text: unknown, pasted: PastedMarks | undefined, owner: string | null, note: (note: EarNote) => void, not: NotTheUsers = {}, sender?: number): void {
  if (not.visitor || not.readout || not.command || not.nodded || !on() || !ear) return;
  safe(() => {
    watch();
    ear!.hear(turnId, ownWords(text, pasted).own, { owner, ...(sender !== undefined && needs?.noLine?.(sender) ? {} : { note }) });
  }, undefined);
}

function watch(): void {
  if (watching) return;
  needs?.onTurnsRemoved(turns => ear?.dropTurns(turns));
  watching = true;
}

export interface EarTurn { /** null: not the small model's sentence. */ readonly line: string | null; /** The fact for a stop that did not get through, when nothing else acted on it. */ readonly unheard?: string; readonly owed: string }
/** For her turn's facts (null: the switch is off). Waits for the read no longer than the ear does. */
export async function byEarTurn(turnId: string | undefined): Promise<EarTurn | null> {
  if (!on() || !ear || !turnId) return null;
  try { return { line: await ear.line(turnId), owed: ear.owed(turnId), unheard: ear.unheardOf(turnId) }; } catch { return null; }
}

/**
 * A call's or push-to-talk words, as they are kept: true when they are the small model's, so the app does not read them by itself. Read at once,
 * not when she answers: hanging up loses nothing.
 */
export function byEarHeard(turnId: string, said: string): boolean { return on() && !!ear && safe(() => { watch(); return ear!.hear(turnId, joined(said)); }, false); }
const joined = (said: string): string => said.split('\n').map(part => part.trim()).filter(Boolean).join('，');
/** Her line for a spoken turn, at once: the read goes on, and the next turn has what came of it. */
/** 「允许记录」 off: nothing listens, so a sentence about a reminder that the app did nothing with gets the fact (by-ear/deaf.ts). */
export function byEarDeaf(text: unknown, owner: string | null = null): string {
  const given = needs;
  if (!given || typeof text !== 'string') return '';
  return safe(() => {
    if (given.recording() || given.danger()) return '';
    const to = owner && owner !== given.characterId() ? owner : null, now = given.host.time();
    const listed = listReminders({ reminders: () => given.reminders, repeats: () => given.repeats } as Parameters<typeof listReminders>[0], to);
    const recent = given.host.rangLately() || [...given.reminders.theUsers(), ...given.repeats.all()].some(one => now - one.createdAt <= LATELY_MS);
    return deafLine(text, listed, recent, now);
  }, '');
}

export function byEarSpoken(turnId: string, said: string | undefined, acted = false, owner: string | null = null): string {
  inCall = saveFact(said ?? '', owner);
  const deaf = acted ? '' : byEarDeaf(said, owner);
  if (!on() || !ear) return [deaf, inCall.line].filter(Boolean).join('\n');
  return safe(() => {
    watch();
    // What the app already noted by itself from these words is not sent to be read again.
    if (said && !needs?.host.spoken.acted(turnId)) ear!.hear(turnId, joined(said));
    const own = ear!.lineNow(turnId) ?? (acted ? '' : ear!.unheardOf(turnId));
    return [ear!.owed(turnId), own, deaf, inCall.line].filter(Boolean).join('\n');
  }, '');
}

/** Whether these spoken words would be the small model's. */
export function byEarTakes(said: string): boolean { return on() && !!ear && safe(() => !!ear!.takes(joined(said)), false); }
export function byEarAnswered(turnId: string): void { safe(() => ear?.answered(turnId), undefined); }
export function byEarUndo(token: string): boolean { return safe(() => ear?.undo(token) ?? false, false); }
export function byEarUndoKept(): readonly string[] { return safe(() => ear?.keptByUndo ?? [], []); }
export function byEarUndoChanged(): boolean { return safe(() => ear?.changedSince ?? false, false); }
/** How long her turn waits for the save that was just asked for, before it goes without knowing. */
const SAVE_WAIT_MS = 1_000;
const files = () => [needs?.reminders, needs?.repeats].filter(one => !!one);
/** By character: what she was last told is not saved and has said a reply to, and is still owed a word about. */
let toldBy: Map<string, string> | null = null; // made by wireByEar: nothing in this folder runs on import (tests/wiring-skeleton.test.ts)
/** Whether these words are about reminders. */
function aboutReminders(text: string): boolean {
  return !!needs && safe(() => !!speaksOfReminders(text, { kept: [...needs!.reminders.theUsers(), ...needs!.repeats.all()].map(item => item.what), recent: true }, needs!.host.time()), false);
}
export interface SaveFact { readonly line: string; /** Her reply to the turn that had the line was said. */ done(): void }
const NO_FACT: SaveFact = { line: '', done() {} };
/**
 * For `owner`'s turn: a fact when something the user said about one of her reminders could not be written (in the turn it happened and when
 * reminders come up again), and once, after she was told, that it is in the file. With the switch off too: the app notes reminders by itself.
 */
function saveFact(text: string, owner: string | null | undefined): SaveFact {
  return safe(() => {
    const told = toldBy;
    if (!told) return NO_FACT;
    const desk = safe(() => needs?.characterId() ?? '', ''), who = owner || desk, was = told.get(who), about = aboutReminders(text);
    // The one on the desk stops and changes everybody's reminders (by-ear/apply.ts): with reminders spoken of, everybody's count.
    const pending = files().map(one => one.pending(about && who === desk ? undefined : who)).filter(Boolean).join('\n');
    if (pending) return pending === was && !about ? NO_FACT : { line: UNSAVED_LINE, done: () => { told.set(who, pending); } };
    if (was === undefined || files().some(one => !one.quiet)) return NO_FACT;
    return { line: SAVED_LINE, done: () => { if (told.get(who) === was) told.delete(who); } };
  }, NO_FACT);
}
export async function byEarUnsaved(text: string, owner?: string | null): Promise<SaveFact> {
  try { await settleWithin(Promise.all(files().map(one => one.settled())), SAVE_WAIT_MS); } catch { /* Told as it stands. */ }
  return saveFact(text, owner);
}
/** A call's turn: the fact waits for her reply to be said (byEarCallTold). */
let inCall: SaveFact = NO_FACT;
export function byEarCallTold(): void { safe(() => { inCall.done(); inCall = NO_FACT; }, undefined); }
/** The quit's last try at whatever was refused. */
export async function flushReminderFiles(): Promise<void> { await Promise.all(files().map(one => one.flush())); }

export function disposeByEar(): void { safe(() => { ear?.dispose(); model?.dispose(); }, undefined); }
