/**
 * Someone else on the full-screen stage is read aloud while you are in a call (docs/claude/2026-12-27-voice-walk.md, 5). What you say to her goes to
 * her (./spoken-to-stage.ts), so in a call the voice in the room can be hers while the call's own bookkeeping (./voice-call/add-on.ts,
 * ./voice-call/interruption.ts) knows only the first one's replies. This file answers what they ask then: is it her voice, what is she saying (her
 * echo is no word of yours), and does a sentence for the first one wait until she has said hers. One reply is read at a time, so there is one such
 * reading at most. It keeps no words. Electron-free.
 */
import type { CallAddOn } from './voice-call/add-on';

export interface ReadingNow { id: string; text: string; /** The sentence her voice is at (-1: none was heard yet). */ heard: number }
export interface StageReadingPorts {
  /** The reply her voice is at, from its acceptance until it was heard to its end; null with read-aloud off. */
  reading(): ReadingNow | null;
  /** Whose it is when it is not the desktop companion's. */
  ownerOf(replyId: string): string | null;
  /** A window holds a reading (it sounds, waits for its first sound, or is between two sentences). */
  playing(): boolean;
  /** Where sentence `index` sits in that reply's text. */
  range(replyId: string, index: number): { start: number; end: number } | null;
  now(): number;
}
/** Written, and no sound of it for this long: it will not come (its window is gone, its voice failed); nothing waits for it. */
const SILENT_MS = 6_000;
/** The first one never waits longer than this for a reading that goes on. */
const LONGEST_MS = 60_000;
/** Characters after her sentence the echo check also covers (as ./voice-call/interruption.ts). */
const AHEAD = 12;

/**
 * What of a reply can still be ringing in the room: the sentence her voice is at and the one before it, never what she has not said yet. None was heard:
 * the first one (its beginning may not have been told). Sentences unknown: all of it.
 */
export function justSaid(now: ReadingNow | null, range: StageReadingPorts['range']): string {
  if (!now) return '';
  if (now.heard < 0) return /^[^。！？!?\n]*[。！？!?\n]?/u.exec(now.text)![0];
  const at = range(now.id, now.heard);
  return at ? now.text.slice(range(now.id, now.heard - 1)?.start ?? at.start, at.end) : now.text;
}

export class StageReading {
  private waited: { id: string; from: number; heard: number } | null = null;
  constructor(private readonly ports: StageReadingPorts) {}

  /** The reply of someone else on stage her voice is at, also before its first sound; null: none. */
  id(): string | null { return this.now()?.id ?? null; }
  /** It is another's than `to`'s. */
  others(to?: string): boolean { const now = this.now(); return !!now && this.ports.ownerOf(now.id) !== to; }
  /** Her voice is in the room: it sounds, or is between two of its sentences. */
  sounding(): boolean { const now = this.now(); return !!now && now.heard >= 0; }
  /** Her reply is coming and has not begun to sound: what you say to someone else meanwhile does not silence it. */
  coming(): boolean { return this.id() !== null && !this.sounding(); }
  /** What she is saying (the sentence before, this one, a little after) for the echo check; null: not her. */
  text(): string | null {
    const now = this.now();
    if (!now) return null;
    const at = this.range(now.id, now.heard);
    return at ? now.text.slice(this.range(now.id, now.heard - 1)?.start ?? at.start, at.end + AHEAD) : now.text;
  }
  /** A sentence for the first one, or for another of the others, waits: she has not said hers to its end. `writing`: hers is still being written. Asked again and again while it waits. */
  waits(writing: boolean): boolean {
    const now = this.now(), at = this.ports.now();
    if (!now) { this.waited = null; return false; }
    if (writing || this.waited?.id !== now.id) this.waited = { id: now.id, from: at, heard: at };
    if (this.playing()) this.waited.heard = at;
    return at - this.waited.heard < SILENT_MS && at - this.waited.from < LONGEST_MS;
  }

  private now(): ReadingNow | null {
    try { const now = this.ports.reading(); return now && this.ports.ownerOf(now.id) ? now : null; } catch { return null; }
  }
  private playing(): boolean { try { return this.ports.playing() === true; } catch { return false; } }
  private range(id: string, index: number): { start: number; end: number } | null { try { return index < 0 ? null : this.ports.range(id, index); } catch { return null; } }
}

/**
 * The order of a call with others on stage. A sentence for one of them is sent once the first one has said what she owes you, and a sentence for the
 * first one once the other has (`StageReading.waits`, by ./voice-chat-slot.ts); speaking over whoever sounds stops her, as before, but nobody's
 * answer is silenced before it began because you turned to someone else.
 */
export function stageOrder(ports: { call(): boolean; /** The window that only listens for the first one's name (no call on). */ wake(): string | null; addOn: Pick<CallAddOn, 'silent' | 'herVoice' | 'unanswered'>; reading: StageReading; /** The first one's own call reading goes on. */ callReading(): boolean }) {
  const { addOn, reading } = ports, owed = () => ports.call() && addOn.silent();
  return {
    /** What this window hears is for the first one, whoever was clicked. */
    forName: (owner: string): boolean => ports.wake() === owner,
    /** You said nothing but "stop": whoever says something, or is about to, stops; the first one's owed answer alone is not known to be meant. */
    stopWord: (stop: () => void): void => { if (!owed()) stop(); },
    /** Before a sentence for `to` goes: `stop` what is read aloud, unless it is an answer that has not begun: the first one's, another's than `to`'s, or (`afterOther`) one a sentence for someone else already waits for. */
    quiet: (stop: () => void, to?: string, afterOther = false): void => { if (!owed() && !(reading.coming() && (afterOther || reading.others(to)))) stop(); },
    /**
     * That sentence waits: the first one is writing (`writing`), or in a call has not said it, or says it; another than `to` has not said hers to its
     * end, or still writes it (`elsewhere`). More for the same one goes at once, as a typed line does.
     */
    replying: (writing: boolean, to?: string, elsewhere = false): boolean => writing || elsewhere || owed() || (ports.call() && !reading.id() && ports.callReading())
      || (reading.others(to) && reading.waits(false)),
    /**
     * Whether anything of theirs can be heard; the first one's silence (her answer is awaited) says nothing about the other's voice. `otherwise` holds
     * from the moment a reading is accepted: in a call someone else's that has not begun is no voice yet, only a mouth that moves is (`mouth`).
     */
    herVoice: (otherwise: () => boolean, mouth: () => boolean): boolean => reading.sounding() || addOn.herVoice(ports.call() && reading.coming() ? mouth : otherwise),
    unanswered: () => reading.sounding() ? null : addOn.unanswered(),
  };
}
