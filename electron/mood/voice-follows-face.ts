// 2026-12-28 (docs/claude/2026-12-28-voice-follows-face.md): you coax her, her face softens, and the same sentence sounds it.
// Her voice was frozen when the turn was accepted; the reading of your words comes a moment later and only her face took it. This gives
// the voice of the reply the mood her face reads: asked before each sentence is handed out (speech-emotion.ts withTone), and at once when
// the reading of that reply lands, so a sentence handed out but not made yet takes it too. The switch is VOICE_FOLLOWS_FACE there.
import type { MoodHost } from './mood';
import { carryCare } from './recent-care';
import type { ReplySpeechStyles } from './speech-emotion';

export function voiceFollowsFace(mood: Pick<MoodHost, 'activeCharacterId' | 'liveOf' | 'care' | 'worry'>, styles: ReplySpeechStyles): void {
  styles.face = replyId => {
    const id = styles.ownerOf(replyId) ?? mood.activeCharacterId, now = mood.liveOf(id)?.snapshot; // I-209 stage voice: her own
    return now ? carryCare(mood, id, { context: now.context, primary: now.primary }) : null;
  };
  // After the event is through: her face's view is published from the same numbers.
  mood.care.accepted = replyId => queueMicrotask(() => styles.follow(replyId));
}
