// I-306 voice (docs/claude/2026-12-22-mood-voice.md): the worry or the comfort of the last appraisal, kept a while for her voice.
// Every message of the user's sets her context back to "neutral" before her voice is frozen for the reply, so she sounded worried about
// nothing one turn later. Her voice reads this, and with SOFT_HEARTS_MOOD_WORDS=1 her words do (worriedIn: they name what the user said, so
// only while that is in the talk she is in). Her numbers and her face are not touched, and nothing is saved.
import type { SpeechWorry } from '../../shared/voice';
import type { MoodContext, MoodEvent, MoodLabel } from '../../shared/foundation/mood';
import { deriveDispositions, wantsTone, wantsWeights, type MoodView } from '../../shared/mood';
import type { SpeechTone } from '../../shared/voice';

export const CARE_CARRY_MS = 10 * 60_000;
type Care = 'concern' | 'support';
/** She is hurt or unhappy herself: an earlier worry does not make her sound comforting then. */
const UNHAPPY: ReadonlySet<MoodLabel> = new Set<MoodLabel>(['upset', 'disappointed', 'sad']);

export class RecentCare {
  private readonly held = new Map<string, { context: Care; at: number; talk?: string }>();
  /** The user's own last messages, and the talk each was said in. */
  private readonly said = new Map<string, string>();
  constructor(private readonly now: () => number) {}
  /** Told of each appraisal of a reply her mood book accepted (voice-follows-face.ts). */
  accepted?: (replyId: string) => void;

  /** The computer's clock was moved (mood-clock.ts). */
  clockMoved(by: number): void { for (const kept of this.held.values()) kept.at += by; }

  /** The user (nobody else) said this in that talk. */
  heard(turnId: string, talk: string): void {
    this.said.set(turnId, talk);
    if (this.said.size > 16) this.said.delete(this.said.keys().next().value!);
  }

  /** The newest appraisal's context: a caring one is kept, any other ends what was kept. `talk`: where the user said what it is about. */
  note(characterId: string, context: MoodContext | undefined, talk?: string): void {
    if (context === 'concern' || context === 'support') this.held.set(characterId, { context, at: this.now(), ...(talk ? { talk } : {}) });
    else this.held.delete(characterId);
  }

  /** Call before the event is applied, then call what it returns: only an appraisal her ledger accepted (not a late or repeated one) is kept. */
  watch(characterId: string, event: MoodEvent, profile: { state: { appraisedChatIds: readonly string[] } }): () => void {
    const fresh = event.type === 'appraisal' && !profile.state.appraisedChatIds.includes(event.responseTo);
    return () => {
      if (event.type !== 'appraisal' || !fresh || !profile.state.appraisedChatIds.includes(event.responseTo)) return;
      this.note(characterId, event.context, this.said.get(event.responseTo)); this.accepted?.(event.responseTo);
    };
  }

  /** The worry kept is about something the user said in this talk: not deleted since, not from another talk, not a visitor's words. */
  worriedIn(characterId: string, talk: string): boolean {
    const kept = this.held.get(characterId);
    return kept?.context === 'concern' && kept.talk === talk;
  }

  /** `mood` as her voice should be frozen: its own context when it has one, else (unless she is unhappy) the caring one of the last ten minutes. */
  carry<T extends { context: MoodContext; primary?: MoodLabel }>(characterId: string, mood: T): T {
    const kept = mood.context === 'neutral' && !(mood.primary && UNHAPPY.has(mood.primary)) ? this.held.get(characterId) : undefined;
    return kept && this.now() >= kept.at && this.now() - kept.at < CARE_CARRY_MS ? { ...mood, context: kept.context } : mood;
  }
}

/** For the wiring: a mood host without the record (a test's stand-in) leaves the mood as it is. */
export const carryCare = <T extends { context: MoodContext; primary?: MoodLabel }>(host: CareHost, characterId: string, mood: T): T & { lean?: SpeechTone } => {
  const kept = host.care?.carry(characterId, mood) ?? mood, worry = host.worry?.voice(characterId);
  if (worry) return { ...kept, worry }; // I-313 goes first: nothing jealous in it
  const lean = wantsLean(host, characterId, kept.context); return lean ? { ...kept, lean } : kept; // I-312: jealous or curious, it is heard too
};
/** None of it in a line that worries for the user or comforts them; being made up with is heard through their kind words. */
function wantsLean(host: { liveOf?(id: string): unknown }, characterId: string, context: MoodContext): SpeechTone | null {
  try {
    const live = host.liveOf?.(characterId) as Pick<MoodView, 'parameters' | 'snapshot'> | null | undefined, wants = live?.snapshot.wants;
    if (!live || !wants || context === 'concern' || (context === 'support' && wants.eased === undefined)) return null;
    return wantsTone(wants, wantsWeights(deriveDispositions(live.parameters)));
  } catch { return null; }
}
/** I-313: `voice`: you are in danger, or just out of it (worry-host.ts); it goes over every other mood of her voice. */
export interface CareHost { care?: RecentCare; liveOf?(id: string): unknown; worry?: { voice(characterId: string): SpeechWorry | null } }
