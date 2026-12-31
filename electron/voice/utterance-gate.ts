/**
 * The host side of "who may cut her off" (I-204, three recognized characters interrupt her, her own echo is judged by
 * how well it matches what she is reading; the decision itself is shared/behaviors/interrupt/judge.ts). VoiceChatHost runs every
 * recognized clip through `gateClip` before the words go anywhere:
 *   - held (under three characters or her own echo while she speaks; a short/quiet filler-only clip in continuous listening):
 *     the clip becomes '' — never a turn, never shown, kept or sent, no "在听但不出字" note — and the journal counts it (numbers, no words);
 *   - interrupts (three or more recognized characters while she speaks, not her echo): the call learns she was talked over (its count,
 *     the plan stopped, the cut point and the user's line for her next turn) before the words are delivered; delivering them stops her
 *     reading as before.
 * Sound alone never reaches here: the microphone's speech start no longer stops her (electron/voice/voice-conversation-session.ts).
 * Electron-free; a failing port never changes the verdict.
 */
import { INTERRUPT_KNOBS, type InterruptKnobs } from '../../shared/behaviors/interrupt/knobs';
import { clipLevels, countChars, judgeUtterance, withoutHer, type ClipLevels, type GateNumbers, type GateVerdict, type HeldKind, type InterruptBy, type OnWayWords } from '../../shared/behaviors/interrupt/judge';
import type { MediaOwner } from '../../shared/foundation/runtime-state';
import { wavSamples } from '../senses';

export interface UtteranceGatePorts {
  /** Her voice is sounding now (a window's mouth is open, or the host is reading aloud). Absent or failing: not speaking. */
  herVoice?(): boolean;
  /** Her reply to the user has not begun (electron/voice/voice-call/add-on.ts): nothing to interrupt. Absent or null: `herVoice` alone says. */
  unanswered?(): { short: boolean; sounding: boolean } | null;
  /**
   * A word or two held because she was speaking, for the help card's local reading only (electron/safety/wiring.ts `overheard`); it goes nowhere else.
   * `without`: begun as her voice began, so it can be her own words, or have some at its ends: the same without those. `went`: only these are
   * read, the words themselves went to her.
   */
  fragment?(owner: MediaOwner, text: string, without?: readonly string[], went?: boolean): void;
  /** What she is reading now or just read, for the echo check ('' when unknown). */
  herText?(): string;
  /** The same for as far back as a clip can reach (15 seconds): a clip with her voice in it can hold several sentences of hers. */
  herLines?(): string;
  /** This window listens continuously (a call, or listening for her name), where noise can come back as "嗯". */
  continuous?(owner: MediaOwner): boolean;
  /** A clip was held (journal: a count with its numbers, never the words). */
  held?(kind: HeldKind, overHer: boolean, owner: MediaOwner, numbers?: GateNumbers): void;
  /** A clip interrupts her: tell the call before its words are delivered (`heard.text` is the user's line, for her next turn only). */
  interrupted?(owner: MediaOwner, by: InterruptBy, overHer: boolean, heard?: HeardLine): void;
  /** I-250: 「打电话时更会听」 is on for this window's call (the judge's `attentive`). */
  attentive?(owner: MediaOwner): boolean;
  /** I-250: the rest of a sentence that stopped her already (electron/voice/voice-call/over-her.ts `finished`); null: judged as usual. */
  stoppedBy?(owner: MediaOwner, text: string): 'pass' | { match: number } | null;
  /** I-250: that sentence, whole: her next turn knows what was said when she was cut. */
  cutLine?(text: string): void;
  knobs?: InterruptKnobs;
}

/** The line that cut her and its numbers (I-204): the words go to her next turn's private note only, the numbers to the journal. */
export interface HeardLine extends GateNumbers { text: string }

/**
 * Her voice is sounding now, for the wiring: a window says its mouth is open (setAmbientAudioSpeaking), or the host's reading runtime is
 * synthesizing or still draining a segment. Only then is there anything to interrupt.
 */
export function herVoiceFrom(speakingWindows: { readonly size: number }, runtime: { readonly busy: boolean }, call: { reading(): boolean }): boolean {
  // The call's own sentence-by-sentence reading counts (the 16:55 cuts): without it a "嗯" in a call reading was a turn and cancelled her.
  let calling = false;
  try { calling = call.reading() === true; } catch { calling = false; }
  return speakingWindows.size > 0 || runtime.busy || calling;
}

const ask = <T>(read: (() => T) | undefined, fallback: T): T => { try { return read ? read() : fallback; } catch { return fallback; } };

/** The clip's levels (16 kHz PCM16 WAV), or null when it cannot be read. */
export function wavLevels(wav: ArrayBuffer, knobs: InterruptKnobs = INTERRUPT_KNOBS): ClipLevels | null {
  try { return clipLevels(wavSamples(wav), 16_000, knobs); } catch { return null; }
}

/** The verdict for one recognized clip, with its journal note or call notice already given. */
export function gateClip(ports: UtteranceGatePorts, owner: MediaOwner, text: string, wav: ArrayBuffer, /** Begun as her voice began (electron/voice/voice-call/add-on.ts `mark`); null: an ordinary clip. */ onWay: OnWayWords | null = null): GateVerdict {
  const knobs = ports.knobs ?? INTERRUPT_KNOBS;
  const cut = ask(() => ports.stoppedBy?.(owner, text) ?? null, null);
  if (cut === 'pass') { try { ports.cutLine?.(text); } catch { /* her note goes without the line */ } return { pass: true, kind: 'words', interrupt: null, chars: countChars(text), match: null }; }
  if (cut) { const numbers = { chars: countChars(text), match: cut.match }; try { ports.held?.('echo', true, owner, numbers); } catch { /* a count only */ } return { pass: false, kind: 'words', held: 'echo', ...numbers }; }
  const unanswered = ask(() => ports.unanswered?.() ?? null, null), overHer = !unanswered && ask(ports.herVoice, false) === true;
  const verdict = judgeUtterance({ text, levels: wavLevels(wav, knobs), overHer, unanswered, ...(onWay ? { onWay } : {}), continuous: ask(() => ports.continuous?.(owner) === true, false),
    herText: overHer || unanswered?.sounding ? ask(ports.herText, '') : '', ...(ask(() => ports.attentive?.(owner) === true, false) ? { attentive: true } : {}) }, knobs);
  const numbers: GateNumbers = { chars: verdict.chars, match: verdict.match };
  if (!verdict.pass) {
    try { ports.held?.(verdict.held, overHer || !!onWay || !!unanswered?.short || verdict.held === 'echo', owner, numbers); } catch { /* a count only */ }
    if (verdict.held === 'fragment') try { if (onWay) ports.fragment?.(owner, text, withoutHer(text, onWay.herStart)); else ports.fragment?.(owner, text); } catch { /* the card only */ }
    // Nearly how she began, but not word for word: hers for the chat; the help card still reads what is not hers in it ("I want to die" to her "I want to hear it").
    else if (verdict.held === 'echo' && onWay && verdict.match !== null && verdict.match < 1) try { ports.fragment?.(owner, text, [text, ...withoutHer(text, onWay.herStart)], true); } catch { /* the card only */ }
  }
  else if (verdict.interrupt) { try { ports.interrupted?.(owner, verdict.interrupt, overHer, { ...numbers, text: verdict.say ?? text }); } catch { /* delivering the words still stops her */ } }
  if (verdict.pass && onWay && !onWay.alone) try { const without = [...(verdict.say ? [text] : []), ...withoutHer(text, onWay.herStart)]; if (without.length) ports.fragment?.(owner, text, without, true); } catch { /* the card only */ }
  return verdict;
}

/** The user sends a line in the call while her voice sounds (VoiceChatHost.say): no question whose words these are; the call is told as for a spoken one. */
export function sentOverHer(ports: UtteranceGatePorts | undefined, owner: MediaOwner, text: string): void {
  if (ask(ports?.herVoice, false) !== true) return;
  try { ports!.interrupted?.(owner, 'chars', true, { chars: countChars(text), match: null, text }); } catch { /* delivering the words still stops her */ }
}
