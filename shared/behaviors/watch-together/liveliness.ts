// The show comes back to her mood: when a scene turns lively she perks up, when it calms down again she settles (as songs do, I-077).
// Reads the closed word the frame call already gives (I-081); a scene that stays as it was is not a new happening.
import type { ScreenInterest } from '../gaze-attention/interface';

export class SceneLiveliness {
  private last: 'lively' | 'calm' | null = null;
  see(kind: ScreenInterest | null): 'watch-lively' | 'watch-settle' | null {
    if (kind !== 'lively' && kind !== 'calm') return null; // typing, an idle screen or not known: not the show
    const before = this.last;
    this.last = kind;
    if (before === kind) return null;
    return kind === 'lively' ? 'watch-lively' : before === 'lively' ? 'watch-settle' : null;
  }
  reset(): void { this.last = null; }
}
