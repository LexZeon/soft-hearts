/**
 * I-128's wiring: her body words' results (the full-screen page's report) reach her mood, her next turn and the wait for what you say about
 * them (electron/unbound/body-acts.ts). Made on first use; the mood part hands in what it accepted and what the reaction table read.
 */
import { caughtLookingFact, nearlySaidFact, respondedSince, type MoodHost } from '../mood';
import { CAUGHT_TURN_FACT } from '../../shared/behaviors/caught-looking';
import { BodyActsHost, type BodyMoodNote, type BodyVerdict } from '../unbound/body-acts';
import type { BodyActHappened } from '../../shared/unbound/body-acts';

let host: BodyActsHost | null = null;
let ports: { mood(): MoodHost | null | undefined; happened(item: BodyActHappened): void; fact?(text: string): void } | null = null;

/** Unbound's start gives where her mood and her next turn's facts are. */
export function wireBodyActs(next: NonNullable<typeof ports>): BodyActsHost {
  ports = next;
  host?.drop();
  return host = new BodyActsHost({
    clock: () => Date.now(), characterId: () => ports?.mood()?.get().characterId || null,
    moment: (kind, characterId) => ports?.mood()?.moments.note(kind, characterId) ?? false, happened: item => ports?.happened(item),
    respondedSince: (characterId, at) => respondedSince(ports?.mood(), characterId, at),
    setTimer: (run, ms) => { const timer = setTimeout(run, ms); timer.unref?.(); return timer; }, clearTimer: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
  });
}
/** An accepted message, tail, pat… of hers (MoodHost.setJudgeObserver's note). */
export function bodyActsNoted(note: BodyMoodNote): void { host?.noted(note); }
/** 偷看你，被你抓到了: the companion window's closed word (memory-handlers-wiring.ts); `fromHer`: it is her own window's to tell. */
export const caughtLooking = (value: unknown, fromHer: boolean): boolean => { try { return caughtLookingFact(value, fromHer, kind => ports?.mood()?.moments.note(kind) ?? false, () => ports?.fact?.(CAUGHT_TURN_FACT)); } catch { return false; } };
/** 话到嘴边: her own window's closed word (memory-handlers-wiring.ts). */
export const nearlySaid = (value: unknown, fromHer: boolean): boolean => { try { return nearlySaidFact(value, fromHer, text => ports?.fact?.(text), kind => ports?.mood()?.moments.note(kind) ?? false); } catch { return false; } };
/** The reaction table's reading of a message. */
export function bodyActsJudged(entry: BodyVerdict): void { host?.judged(entry); }
