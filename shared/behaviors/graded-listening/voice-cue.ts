/**
 * 分级倾听（T-790 原型）: the voice conversation's events (shared/voice/voice-conversation.ts) as listening cues. A row is a turn the
 * interrupt judge passed (I-204: a recognised phrase of at least its length, not her own echo): addressed. A held clip or a clip with no
 * words (a filler, a fragment, noise, her echo): her eyes at most. A draft: someone may be speaking. Her reply's start, end and cancel.
 */
import type { VoiceConversationEvent } from '../../voice';
import type { ListenCue } from './interface';

export function voiceCue(event: VoiceConversationEvent): ListenCue | null {
  switch (event.type) {
    case 'row': return 'voice-turn';
    case 'held': case 'unheard': return 'voice-held';
    case 'draft': return 'voice-possible';
    case 'start': return 'reply-start';
    case 'terminal': return event.superseded ? null : event.complete ? 'reply-done' : 'cancel';
    case 'cancelled': return 'cancel';
    default: return null;
  }
}
