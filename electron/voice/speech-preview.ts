import { randomUUID } from 'node:crypto';
import type { CharacterTextDraft } from '../../shared/foundation/character-card';
import type { SpeechRequestContext, TtsConfig } from '../../shared/voice/tts';
import { characterSpeechPersona } from './speech-persona';
import { composeSpeechConfig, ReplySpeechStyles, type SpeechMood } from '../mood';

/**
 * Explicit preview authority is created by the host, never by a renderer style.
 *
 * On purpose not `completeReading` (electron/mood/speech-emotion.ts), the one place every other line read whole takes its voice from: the
 * preview is for comparing voices, so what comes and goes by itself (the worry about you kept for some minutes, how sleepy she is, the
 * system voice's tone) stays out, and the same voice in the same mood sounds the same each time you press it. tests/review-c624.test.ts
 * lists this file as the one exception.
 */
export function prepareCharacterSpeechPreview(input: {
  owner: number; scope: string; config: TtsConfig;
  card: Pick<CharacterTextDraft, 'personality' | 'description' | 'systemPrompt'>;
  mood: SpeechMood; styles: ReplySpeechStyles; stop(): void;
  createId?: () => string;
}): SpeechRequestContext {
  const id = `preview-${(input.createId ?? randomUUID)()}`;
  const style = composeSpeechConfig(input.config, input.mood, characterSpeechPersona(input.card));
  // Detach the previous recipient before minting the new identity. A late cancel
  // from that previous player must not clear this preview's authority.
  input.stop();
  input.styles.clear();
  input.styles.begin(input.owner, id, input.scope);
  input.styles.complete(input.owner, id, input.scope, input.mood, style);
  return { replyId: id };
}
