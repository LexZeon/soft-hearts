/**
 * 2026-12-19 (Codex T-1529, docs/claude/2026-12-19-audition-mouth-and-stale-start.md): a preview (an audition) of a voice never sends a
 * 'start' (her accents and bubble must not react to it), so her mouth could not tell that a new sound had begun: after a reply ended on its
 * own (no stop), the reply's turn kept the lips (closed, or on its old track) while the audition played. Every preview's first cue of a turn
 * is now preceded by a 'begin' (shared/voice/speech-face-cue.ts), once per turn, whatever the voice (system shadow, cloud, instrument) and
 * whether it has data or not. Replies are never touched.
 */
import { isPreviewKey, turnOf, type SpeechFaceCue } from '../../../shared/voice/speech-face-cue';

export class PreviewBegin {
  private turn = '';

  /** The cues to send for `cue`: itself, with a 'begin' before it when it is the first cue of a preview's turn. */
  cues(cue: SpeechFaceCue): SpeechFaceCue[] {
    if (cue.kind === 'begin') return this.announce(cue.key) ? [cue] : [];
    if (cue.kind !== 'levels' && cue.kind !== 'vowels') return [cue];
    return isPreviewKey(cue.key) && this.announce(cue.key) ? [{ kind: 'begin', key: cue.key }, cue] : [cue];
  }

  /** true the first time this preview's turn is seen. */
  private announce(key: string): boolean {
    if (!isPreviewKey(key)) return false;
    const turn = turnOf(key);
    if (turn === this.turn) return false;
    this.turn = turn;
    return true;
  }
}
