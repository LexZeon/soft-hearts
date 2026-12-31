/**
 * I-177 (asked "要不要改成和窗口一样能发？" -> "按推荐"):
 * a line sent from her small box while she is still answering goes out like a line sent in the companion window. It is never refused
 * for that: her reply stops where it is (the bubble keeps what was shown; the reading stops with the new turn), how far it got goes with
 * the message (the same `pauseCut` the window sends, so the host hands her next turn the same note), and the line is a normal turn.
 *
 * Only the user's sent line does this. Nothing here is called by a screenshot, Win+D, a focus change or her own line (I-171/I-174).
 * The control window does the sending (src/wiring/control-window-wiring.ts): if a reply is still streaming there it stops it first.
 */
import type { PauseTalkCut } from '../../shared/brain';
import type { PastedMarks } from '../../shared/foundation/pasted-marks';
import { MAIN_KEY, type CompanyStage } from './company/stage';
import type { SayResult, SayTag } from './typing';

/**
 * What the host hands the control window: the line, and how far the reply it interrupts had been shown (only when part was not).
 * 2026-11-22: its number (the control window answers with it, electron/unbound/say-ack.ts) and the host time of the box's submit (the
 * request's sentAt, so the journal's sendMs counts the whole wait from Enter).
 */
export interface UnboundSayLine { text: string; cut?: PauseTalkCut; line?: number; sentAt?: number; /** Said to someone beside her: her bubble did not count that one's reply. */ beside?: true; /** 2026-12-26: said, not typed (SayTag). */ spoken?: true; /** I-316: what of it was pasted (SayTag). */ pasted?: PastedMarks }

export interface SayPorts {
  /** The control window that owns the chat is there. */
  controlsAlive(): boolean;
  /** Her bubble's reply stops where it is; how far it got when part was never shown (electron/unbound/bubble-hold.ts interrupt). */
  interruptReply(): PauseTalkCut | null;
  /** I-209 step 3: who is on stage, so only the one you type to hears that her reply was cut. */
  stage?(): Pick<CompanyStage, 'saidBy' | 'addresseeId' | 'keys'> | null;
  send(line: UnboundSayLine): void;
}

/**
 * "Not all of that reply was seen" is for the one who said it: with several on stage, another character's turn does not hear of it, whichever
 * window counted it (her bubble here, or the control window's own reveal, src/brain/pause-talk-send.ts). `owner`: whose turn it is.
 */
export function heardCutFor<T extends { id: string }>(stage: Pick<CompanyStage, 'saidBy' | 'keys'> | null | undefined, cut: T | undefined, owner: string | null | undefined): T | undefined {
  if (!cut || !stage) return cut;
  // Who said it, not where its bubble goes now: one who left the stage has no window, and her cut is still nobody else's.
  return stage.saidBy(cut.id) === (owner && stage.keys().includes(owner) ? owner : MAIN_KEY) ? cut : undefined;
}

/** Never refused because Claude could not answer a while ago (2026-12-25): the line itself is the try that finds out, as in the companion window. */
export function sayLine(ports: SayPorts, text: string, tag?: SayTag): SayResult {
  if (!ports.controlsAlive()) return 'unavailable';
  let cut: PauseTalkCut | null = null;
  try { cut = ports.interruptReply(); } catch { cut = null; }
  // Whoever is speaking stops; the note that her reply was not all seen is hers alone: it does not travel with a line to someone else.
  const stage = ports.stage?.();
  cut = heardCutFor(stage, cut ?? undefined, stage?.addresseeId()) ?? null;
  ports.send({ text, ...(cut ? { cut } : {}), ...(stage?.addresseeId() ? { beside: true as const } : {}), ...(tag ? { line: tag.line, sentAt: tag.sentAt } : {}), ...(tag?.spoken ? { spoken: true as const } : {}), ...(tag?.pasted ? { pasted: tag.pasted } : {}) });
  return 'sent';
}
