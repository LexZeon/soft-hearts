/**
 * I-257 「停顿时先想、说完才出声」: in a call the user's sentence is given to her at their first pause; when they go on talking, what she had begun
 * is dropped unheard. Her Claude process still holds that half sentence and her beginning, so the next message says once, privately,
 * what really happened. Never shown, never in the archive. Text for the model, not interface text.
 */
import type { CardLanguage } from '../foundation/character-card';

export const CALL_UNSAID_NOTE_ZH = '\n（上面最后那句是对方还没说完时的半句，你那时想到的话没有说出口，对方没听到。以这一句为准，别提那半句，也别接着那段话说。）'; // ui-zh-ok: 给模型的话
/** The same meaning for an English card, which only ever speaks English. */
export const CALL_UNSAID_NOTE_EN = '\n(The last line above was only half of what they were saying, and what you began to answer was never said out loud: they did not hear it. Go by this line; do not mention the half line or carry on from that answer.)';

export const callUnsaidNote = (language?: CardLanguage | null): string => language === 'en' ? CALL_UNSAID_NOTE_EN : CALL_UNSAID_NOTE_ZH;
