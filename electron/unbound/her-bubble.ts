/**
 * Her words in her bubble while she is out (moved out of electron/unbound/host.ts, behaviour unchanged): the reply streaming from the
 * chat (a spoken one reaches it the same way), the three dots while you wait, her own lines, a line taken back, and the display proof read-aloud goes by
 * (electron/unbound/read-aloud.ts). The host owns her window; it hands in what this reads of it.
 */
import { UNBOUND_EVENTS, type UnboundBubble, type UnboundState } from '../../shared/unbound/scene';
import { formatVisionPresentation, type VisionInitiative } from '../../shared/senses';
import { UnboundBubbleProof, retractedLineId } from './read-aloud';
import { UnboundBubbleHold } from './bubble-hold';
import { lingerField } from './bubble-linger';
import { holdLineIn } from './hold-line';
import { ReplyWaits } from './reply-waiting';
import type { UnboundSpeechTarget, UnboundWindowLike } from './host-ports';
import { herHere, windowPresenceFacts } from '../../shared/foundation/step-away';

/** What her bubble reads of the host. */
export interface HerBubbleHost {
  state(): UnboundState;
  /** The window she is shown in now (null: none). */
  shownWin(): UnboundWindowLike | null;
  /** Her bubble can be seen now. */
  canShow(): boolean;
  /** I-209 step 3: whose line it is, when more than one is on stage. */
  speechTo(replyId: string | null): UnboundSpeechTarget | null | undefined;
  inCall(): boolean;
  lingerMs(): ((text: string) => number) | undefined;
  send(win: UnboundWindowLike, channel: string, value: unknown): void;
  sendOut(channel: string, value: unknown, replyId: string | null): void;
  /** A cue to the peek and to her own life: she speaks. */
  chat(type: 'delta' | 'done' | 'error'): void;
}

export class HerBubble {
  constructor(private readonly host: HerBubbleHost) {}

  /**
   * Read-aloud while she is out (electron/unbound/read-aloud.ts, docs/claude/2026-11-15-unbound-read-aloud.md): the display proof
   * of her bubble, the surface electron/main.ts reads aloud from while she is out.
   */
  readonly readAloud = new UnboundBubbleProof({ active: () => this.host.canShow(), here: () => this.host.state() === 'unbound' && herHere(windowPresenceFacts(this.host.shownWin())) }); // I-174
  /** The three dots while you wait for her reply (reply-waiting.ts). */
  readonly waits = new ReplyWaits({ inCall: () => this.host.inCall(), send: dots => this.host.sendOut(UNBOUND_EVENTS.bubble, dots, dots.id) });
  /** Her reply streaming in the control window's chat: a small bubble near her head. */
  stream(event: { id: string; kind: string; type: string; text: string; speechBeats?: UnboundBubble['speechBeats']; interrupted?: true }): void {
    if (this.waits.take(event)) return;
    const opens = this.waits.unseen(event);
    const win = this.host.shownWin();
    // 边说边演 (docs/claude/2026-11-20-speech-beats-2-4.md): her beats go to her as they are (no text, revision or cue); I-209 step 3: to whoever said them.
    if (win && event.kind === 'chat' && event.type === 'beats' && event.speechBeats) { this.host.sendOut(UNBOUND_EVENTS.bubble, { id: String(event.id).slice(0, 100), type: 'beats', text: '', speechBeats: event.speechBeats } satisfies UnboundBubble, String(event.id).slice(0, 100)); return; }
    if (!win || event.kind !== 'chat' || (event.type !== 'delta' && event.type !== 'done' && event.type !== 'error')) return;
    const bubble = { id: String(event.id).slice(0, 100), type: event.type, text: event.type === 'delta' ? String(event.text) : '', ...(event.type === 'done' && event.interrupted === true ? { interrupted: true as const } : {}), ...(opens ? { opens } : {}) } satisfies UnboundBubble; // T-1069: a call's reply merged on
    if (this.held.take(bubble)) return; // I-165: held back until her voice reaches it (electron/unbound/bubble-hold.ts)
    this.send(bubble);
  }
  /** I-165: her reply's bubble text held back until her voice reaches it; voice-wiring connects the plan. */
  readonly held = new UnboundBubbleHold({ emit: held => this.send(held.type === 'hold' ? { id: held.id, type: 'delta', text: '', hold: true } : { id: held.id, type: held.type, text: held.text, ...(held.interrupted ? { interrupted: true as const } : {}) }) }); // T-1069: which reply the user's send interrupted
  private send(bubble: UnboundBubble & { type: 'delta' | 'done' | 'error' }): void {
    const win = this.host.shownWin();
    if (!win) return;
    // Read-aloud: each piece gets a revision the page echoes once painted; an error clears the bubble.
    if (bubble.hold) this.readAloud.hold(bubble.id);
    else if (bubble.type === 'delta') bubble.rev = this.readAloud.sent(bubble.id, bubble.text);
    else { bubble.rev = this.readAloud.revision; if (bubble.type === 'error') this.readAloud.ended(bubble.id); else Object.assign(bubble, lingerField(this.host.lingerMs(), this.readAloud.textOf(bubble.id))); }
    const to = this.host.speechTo(bubble.id); // I-209 step 3: her line to her window, and the cue to her (else here, as before)
    if (to) { to.send(UNBOUND_EVENTS.bubble, bubble); to.cue(bubble.type); return; }
    this.host.send(win, UNBOUND_EVENTS.bubble, bubble);
    this.host.chat(bubble.type); // U2 and step 4: she speaks (a reply that starts mid-peek backs her off; her own action eases out)
  }

  // ---- read-aloud while she is out: her own lines in her bubble ----

  /**
   * Her own line (inner-loop, touch, visual topic, ambient comment) while she is out: into her bubble now; the companion window's offer says
   * `held`, so it only acknowledges and reads it (src/brain/held-lines.ts). Nothing when her bubble cannot be seen (the offer goes home).
   * I-209 step 4: to whoever on stage it belongs to (`speechTo`: a chime-in to her window, with the floor), else here.
   */
  holdLine(id: string, text: string): { held: true } | Record<string, never> {
    const win = this.host.shownWin(), to = win ? this.host.speechTo(id) : null; // hold-line.ts
    return win && this.host.canShow() ? (this.waits.spoke(), holdLineIn({ proof: this.readAloud, send: (c, v) => to ? to.send(c, v) : this.host.send(win, c, v), lingerMs: this.host.lingerMs(), cue: type => { if (to) return to.cue(type); this.host.chat(type); } }, id, text)) : {};
  }

  /** A visual or inner-loop line: the companion bubble's exact text. */
  holdVisionLine(message: Readonly<VisionInitiative>): { held: true } | Record<string, never> {
    try { return this.holdLine(message.id, formatVisionPresentation(message)); } catch { return {}; }
  }

  /** Every broadcast: a line of hers taken back leaves her bubble too (as the companion hides it). */
  retracted(channel: string, value: unknown): void {
    const id = retractedLineId(channel, value);
    if (!id || this.readAloud.currentId !== id) return;
    const rev = this.readAloud.revision;
    this.readAloud.ended(id);
    this.host.sendOut(UNBOUND_EVENTS.bubble, { id, type: 'error', text: '', rev } satisfies UnboundBubble, id);
  }
}
