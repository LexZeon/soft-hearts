/**
 * The standalone emoji while she is out in full screen (docs/claude/2026-11-30-emoji-both-places.md): the same cue the companion window's
 * surface shows (single-emoji-window.ts), drawn by her full-screen page instead, since the companion window is away then. One at a time; a
 * picture that arrives after the cue was taken back is dropped, one that is slow is not waited for. No Electron here: the wiring gives the port.
 */
import type { EmojiId, EmojiMiss } from '../../shared/stage/single-emoji';
import { EMOJI_SHOW_MS, pictureInTime, type SingleEmojiCue } from './single-emoji-cues';

export interface EmojiOutPort {
  /** She is out in full screen now. */
  out(): boolean;
  /** To her page; false when it did not go. */
  show(value: { token: string; catalogId: EmojiId; png: string | null; ms: number }, replyId: string | null): boolean;
  clear(): void;
}

export class SingleEmojiOut {
  private cue: SingleEmojiCue | null = null;
  constructor(private readonly port: EmojiOutPort, private readonly imageFor: (id: EmojiId) => Promise<string | null>, private readonly now: () => number = Date.now,
    /** It will not show: why. */
    private readonly lost?: (cueId: string, why: EmojiMiss) => void) {}

  show(cue: SingleEmojiCue): true | EmojiMiss {
    this.cue = null;
    if (!this.port.out()) return 'hidden';
    this.cue = cue;
    void pictureInTime(() => this.imageFor(cue.catalogId)).then(png => {
      if (this.cue !== cue) return; // taken back or replaced meanwhile
      // Its time starts when her page shows it. She went home meanwhile, or her page took nothing: it does not come.
      if (!this.port.out() || cue.expiresAt <= this.now() || !this.port.show({ token: cue.id, catalogId: cue.catalogId, png, ms: EMOJI_SHOW_MS }, cue.replyId)) {
        this.cue = null; this.lost?.(cue.id, 'hidden');
      }
    });
    return true;
  }
  clear(): void {
    if (!this.cue) return;
    this.cue = null;
    this.port.clear();
  }
}
