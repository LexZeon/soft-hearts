import type { PauseTalkCut } from '../../shared/behaviors/pause-talk/interface';
import { readPastedMarks, type MarkedText, type PastedMarks } from '../../shared/foundation/pasted-marks';
import { fillMarked } from '../foundation/pasted-words';
import { SEND_DROP_KNOBS, unboundSayAckOf, type SendOutcome, type UnboundSayAck } from '../../shared/brain';
import { draftBefore, onceSpelled } from './words-back';

/**
 * The moment the user sends an ordinary message (src/wiring/chat-wiring.ts). The earlier reply's reveal stops where it is, and how
 * far it got goes with the request (only a number) when part of it was never shown, so the host can tell her next turn: with 停停说说
 * on, as her unsaid words (F7); off, as a plain line that the user did not see the rest (the same shape as an interrupted call).
 * A reply that was fully shown, stopped, cancelled or failed has nothing unsaid: undefined.
 *
 * I-177: full-screen Unbound shows her reply in its own bubble, not in this window's reveal, so the bubble's host says how far it got
 * (`handOutsideCut`, only around the one send that line makes). The bubble is what the user saw, so its word stands, "all of it was shown"
 * included: the reveal here runs in a window nobody is looking at. Only for a line said to someone beside her, whose reply her bubble did not
 * count, does this window's own count still come first.
 */
let outsideCut: PauseTalkCut | undefined, bubbleCounted = false;

export function handOutsideCut(cut: PauseTalkCut | undefined, counted = false): void { outsideCut = cut; bubbleCounted = counted; }

export function pauseCutForSend(presentation: { interrupt(): PauseTalkCut | null }): PauseTalkCut | undefined {
  const own = presentation.interrupt() ?? undefined, outside = outsideCut, counted = bubbleCounted;
  handOutsideCut(undefined);
  return counted ? outside : own ?? outside;
}

/** A line from her full-screen box as the host hands it: the text, how far her bubble got, its number and its submit time (electron/unbound/say-line.ts). */
export interface UnboundSaid { text: string; cut?: PauseTalkCut; line?: number; sentAt?: number; beside?: boolean; spoken?: boolean; /** I-316: what of it was pasted. */ pasted?: PastedMarks;
  /** A nod or a shake the app sends as the user's answer (electron/wiring/senses-pose-uses-wiring.ts): like a said line it takes no waiting picture, and her bubble counted nothing for it. */
  nod?: boolean }

/** What the host hands the control window for a line from her small box: a bare string (older shape) or the line with its details. */
export function unboundSayOf(value: unknown): UnboundSaid | null {
  if (typeof value === 'string') return { text: value };
  const line = value as { text?: unknown; cut?: PauseTalkCut; line?: unknown; sentAt?: unknown; beside?: unknown; spoken?: unknown; pasted?: unknown; nod?: unknown } | null;
  if (!line || typeof line.text !== 'string') return null;
  const number = typeof line.line === 'number' && Number.isSafeInteger(line.line) && line.line > 0 ? line.line : undefined;
  const sentAt = typeof line.sentAt === 'number' && Number.isFinite(line.sentAt) && line.sentAt > 0 ? line.sentAt : undefined;
  const pasted = readPastedMarks(line.pasted, line.text.length);
  return { text: line.text, ...(pasted ? { pasted } : {}), ...(line.cut ? { cut: line.cut } : {}), ...(number === undefined ? {} : { line: number }), ...(sentAt === undefined ? {} : { sentAt }), ...(line.beside === true ? { beside: true } : {}), ...(line.spoken === true ? { spoken: true } : {}), ...(line.nod === true ? { nod: true } : {}) };
}

/**
 * I-177: a line sent from her full-screen box while she is still answering goes out like one typed in this window:
 * a reply still streaming here is stopped first (what it had said stays in the history, as for the stop button), then the line is an
 * ordinary turn carrying how far the bubble got. `send` is this window's own send (sendChat with the line in its box).
 *
 * 2026-11-22 (docs/claude/2026-11-22-typed-line-drops.md): the stop waits at most `stopTimeoutMs` (SEND_DROP_KNOBS.unboundStopTimeoutMs),
 * then the line goes anyway (the host refuses a second reply if the first is still running, and that refusal is a drop the box hears of).
 * The line is sent exactly once. Returns what the send did ('sent', or why it was dropped; a send that threw counts as host-refused).
 */
export async function sendUnboundLine(ports: { answering(): boolean; stop(): Promise<void>; send(): Promise<SendOutcome>; timer?: SendTimer }, cut?: PauseTalkCut,
  stopTimeoutMs = SEND_DROP_KNOBS.unboundStopTimeoutMs, line?: number, counted = false): Promise<SendOutcome> {
  if (ports.answering()) await within(Promise.resolve().then(() => ports.stop()), stopTimeoutMs, ports.timer ?? windowTimer);
  handOutsideCut(cut, counted);
  handedLine = line; // read once, synchronously, by the send's start (src/brain/send-guard.ts begin)
  try { return await ports.send(); } catch { return 'host-refused'; } finally { handOutsideCut(undefined); handedLine = undefined; }
}

/**
 * 2026-11-23: the host's number of the full-screen line being sent now (electron/unbound/say-ack.ts). The send's start takes it (once) and
 * puts it into the chat request, so the host can tell, at the one place every request passes, whether this line may still go out.
 */
let handedLine: number | undefined;
export function takeHandedLine(): number | undefined { const line = handedLine; handedLine = undefined; return line; }

/** The window's timers, as a port (tests run the send on a fake clock; the window's own are throttled while it is hidden). */
export interface SendTimer { set(run: () => void, ms: number): unknown; clear(handle: unknown): void }
export const windowTimer: SendTimer = { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };

/** Waits for `work` to end, however it ends, at most `ms`. */
async function within(work: Promise<unknown>, ms: number, timer: SendTimer): Promise<void> {
  let handle: unknown;
  const late = new Promise<void>(resolve => { handle = timer.set(resolve, ms); });
  try { await Promise.race([work, late]); } catch { /* the caller goes on */ } finally { timer.clear(handle); }
}

/**
 * A sentence you SAID takes no picture still waiting in this window's box: they are set aside while the send starts (it takes what waits in
 * its first, synchronous part) and are back at once. A typed line takes them, as before.
 */
export function leavingPictures<P, T>(spoken: boolean | undefined, pictures: { get(): P[]; set(next: P[]): void; shown(): void }, send: () => Promise<T>): Promise<T> {
  if (!spoken) return send();
  const waiting = pictures.get();
  pictures.set([]);
  try { return send(); } finally { pictures.set([...waiting, ...pictures.get()]); pictures.shown(); }
}

/**
 * The control window hears a line from her full-screen box (src/wiring/control-window-wiring.ts): the line goes into this window's box
 * (a draft typed here is put back afterwards), out through sendUnboundLine, and the host hears exactly one answer for its number: sent,
 * or dropped and why (electron/unbound/say-ack.ts; a drop opens her box again with the line). Null when the value is not a line.
 */
const boxLinesOf = new WeakMap<object, { count: number; draft: MarkedText; mine: Set<string>; before: Promise<unknown> }>();
export function receiveUnboundSay(said: unknown, ports: { box(): { value: string }; answering(): boolean; stop(): Promise<void>;
  send(sentAt?: number, spoken?: boolean): Promise<SendOutcome>; ack(ack: UnboundSayAck): void; stopTimeoutMs?: number; beforeMs?: number; timer?: SendTimer }): Promise<void> | null {
  const got = unboundSayOf(said);
  if (!got) return null;
  // 2026-11-23: two lines can be here at once (the user pressed Enter again on the same words): the draft is kept by the first and put back
  // by the last; an earlier line ending never empties the box the later one is about to send from (before, the second Enter vanished).
  // 2026-12-23 (docs/claude/2026-12-23-two-lines-one-lost.md): one after the other. A line that comes while an earlier one is still being
  // sent waits until the host has that one (at most `beforeMs`), then stops her reply to it like any reply. Before, it "stopped" the earlier
  // line itself, which had reached nobody yet, and wrote over its words in the box.
  const box = ports.box(), boxLines = boxLinesOf.get(box) ?? { count: 0, draft: { text: '' }, mine: new Set(), before: Promise.resolve() }; boxLinesOf.set(box, boxLines);
  const alone = boxLines.count++ === 0, before = boxLines.before;
  if (alone) boxLines.mine.clear();
  // What stands in this window's box when the line goes in is a draft, or this window's own line that the stop just gave back: kept for later.
  // A line is "its own" only once it has been put in: words typed beside a waiting picture that match what was just said are still a draft.
  const place = () => {
    if (box.value.trim() && !boxLines.mine.has(box.value)) boxLines.draft = draftBefore(boxLines.draft, box);
    boxLines.mine.add(got.text);
    fillMarked(box, got); // the send reads what of it was pasted from the box, as for a line written in it
  };
  const go = () => sendUnboundLine({ answering: ports.answering, stop: ports.stop, send: () => { place(); return ports.send(got.sentAt, got.spoken || got.nod); }, ...(ports.timer ? { timer: ports.timer } : {}) }, got.cut, ports.stopTimeoutMs, got.line,
    typeof said !== 'string' && !got.beside && !got.nod); // only her full-screen box hands an object, and it asked her bubble first (say-line.ts)
  const sending = alone ? go() : within(before, ports.beforeMs ?? SEND_DROP_KNOBS.unboundLineBeforeMs, ports.timer ?? windowTimer).then(go);
  boxLines.before = Promise.all([before, sending]).then(() => undefined);
  return sending.then(outcome => {
    // The draft goes back in front of whatever was written meanwhile (before, it was given up for that).
    if (--boxLines.count === 0) onceSpelled(box, () => {
      if (boxLines.count) return; // another line is on its way: it puts back what there is
      fillMarked(box, !box.value || box.value === got.text ? boxLines.draft : draftBefore(boxLines.draft, box)); boxLines.draft = { text: '' };
    });
    if (got.line !== undefined) { try { ports.ack(unboundSayAckOf(got.line, outcome)); } catch { /* the host gives up on its own and opens the box again */ } }
  });
}
