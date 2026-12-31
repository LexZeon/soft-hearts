/**
 * 边说边演 in a call. Typed chat has it since the
 * 2-4 steps; a call's leg now does too, the same way read-aloud does: her markers leave the stream first (also with the switch off, and in a
 * voice turn outside a call: only the words go on), the beats that fall before a shown piece of text go to the windows as 'beats' events, and
 * the windows play each one when the call's own reading reaches its sentence (the reading's start cues carry the progress: the same cues typed
 * read-aloud uses, because a call reads through the same plan, electron/voice/voice-call/streaming-speech.ts). Not here: the call's
 * interruption rule, the camera glance of every call turn, what is read (clean words only), the archive of the words, the mood.
 *
 * Electron-free; the brain's turn (electron/brain/speech-beats/turn.ts) comes in through `begin`, so this part never imports that one.
 */
import type { MemoryScope } from '../../../shared/memory';
import { SpeechBeatFilter, type SpeechBeat, type SpeechBeatsEvent } from '../../../shared/brain';

/** What a call leg needs of the brain's SpeechBeatTurn (it satisfies this as it is). */
export interface CallBeatTurn {
  /** `spoken`: in a call (every reply has words; no "only markers" reply). */
  sentence(spoken?: boolean): string;
  input(push: (type: 'delta', text: string) => void): (type: 'delta', text: string) => void;
  end(push: (type: 'delta', text: string) => void): void;
  shown(delta: string): void;
  complete(shownText: string): { beats: readonly SpeechBeat[]; performanceOnly: boolean; line: string; history: string | null };
  cancel(): void;
  /** The bodies of her ⟪…⟫ marks. */
  alarmMarkers?(): readonly string[];
}

/** The user's turn a leg answers, in the chat archive (every leg of one utterance has the same). */
export interface CallBeatReply { readonly id: string; readonly scope: MemoryScope; /** This leg's words. */ readonly said?: string }

export interface CallBeatPorts {
  /** A turn for one reply; `on` is the switch as it is now (read once per leg). */
  begin(on: boolean, send: (event: SpeechBeatsEvent) => void): CallBeatTurn;
  /** The switch 「边说边演」 (stable build: off until the user turns it on). */
  enabled(): boolean;
  /** A finished reply that had beats goes in the beats file (its grey line, and for the long window); never throws into the call. */
  record(scope: unknown, replyId: string, outcome: { beats: readonly SpeechBeat[]; line: string; performanceOnly: boolean }): void;
  /** What you two can agree on out loud too (a quiet together, a secret signal), and what the user said that she keeps: the lines a spoken turn gets ('' while
   * those are off; null: someone else is speaking, nothing is agreed). `reply`: left out while the words are in no archive (a line thought ahead at the user's pause). */
  agreements?(reply?: CallBeatReply): string | null;
  /** For words taken for someone else's: what she is told the app did not do with them ('' for nothing to tell). */
  notTaken?(said: string, reply?: CallBeatReply): string;
  /** A spoken reply to the user finished: what this turn was told with it has reached her. */
  told?(): void;
  /** Her marks of a finished spoken reply, and which turn of the user's it answers; the grey line to show under it, or null. */
  marked?(bodies: readonly string[], reply?: CallBeatReply): string | null;
  /** Her marks in a finished spoken reply to someone else: nobody is handed them; she is told so on the user's next turn. */
  unmarked?(bodies: readonly string[]): void;
}

/**
 * One leg's beats. `call`: this leg is read while it streams (a call); anything else only filters, as before (no events, no record, no prompt line).
 * Without ports (a test that does not give them) it also only filters.
 */
export class CallBeats {
  private readonly turn: CallBeatTurn | null;
  private readonly filter = new SpeechBeatFilter();
  private done = false;
  /** Someone other than the user is being answered: her marks still leave the words, and nobody is handed them. */
  private visitor = false;

  constructor(private readonly ports: CallBeatPorts | undefined, call: boolean, private readonly send: (event: SpeechBeatsEvent) => void, private readonly reply?: CallBeatReply) {
    let on = false;
    try { on = call && !!ports && ports.enabled() === true; } catch { on = false; }
    this.turn = call && ports ? ports.begin(on, send) : null;
  }

  /** The lines added to this leg's persona: how she may write the beat markers (a call, the switch on), and what can be agreed out loud. */
  sentence(): string {
    let agreed = '';
    try { const lines = this.ports?.agreements?.(this.reply); this.visitor = lines === null; agreed = lines ?? this.ports?.notTaken?.(this.reply?.said ?? '', this.reply) ?? ''; } catch { agreed = ''; }
    return (this.turn?.sentence(true) ?? '') + (agreed ? '\n\n' + agreed : '');
  }

  /** The stream's push: her markers leave first; the clean words go on. */
  input(push: (type: 'delta', text: string) => void): (type: 'delta', text: string) => void {
    if (this.turn) return this.turn.input(push);
    return (type, text) => { const clean = this.filter.push(typeof text === 'string' ? text : '').text; if (clean) push(type, clean); };
  }

  /** The stream ended without being stopped: what the filter held for a marker that never closed is let out. */
  end(push: (type: 'delta', text: string) => void): void {
    if (this.turn) { this.turn.end(push); return; }
    const rest = this.filter.end().text;
    if (rest) push('delta', rest);
  }

  /** A piece of words about to be shown (and read): the beats before it go out first. */
  shown(text: string): void { this.turn?.shown(text); }

  /**
   * The reply finished: the rest of its beats and the grey line of a performance-only one go out; the file entry is made under `fileAs` (the archive's turn
   * id: an utterance is one turn however many legs answered it, so only its first leg is filed: null for the later ones, whose words sit after it).
   * `scope`: the chat archive's scope.
   */
  complete(shownText: string, scope: unknown, fileAs: string | null): void {
    if (this.done) return;
    this.done = true;
    try {
      const marks = this.turn ? this.turn.alarmMarkers?.() ?? [] : this.filter.summary().alarms ?? [];
      if (this.visitor && marks.length) this.ports?.unmarked?.(marks);
      if (!this.visitor) this.ports?.told?.();
      const note = this.visitor ? null : this.ports?.marked?.(marks, this.reply);
      if (note) this.send({ note });
    } catch { /* what was said stands */ }
    if (!this.turn) return;
    const outcome = this.turn.complete(shownText);
    if (fileAs && outcome.beats.length) { try { this.ports?.record(scope, fileAs, outcome); } catch { /* the file only keeps what her long window and the grey line need */ } }
  }

  /** Stopped, merged into the next sentences, failed, or the call moved on: nothing more is sent. */
  cancel(): void { this.done = true; this.turn?.cancel(); }
}
