/**
 * Lines the app itself puts into the user's side of the chat: a picture sent without a word, and the three buttons that send an ask when the box is
 * empty (src/wiring/chat-wiring.ts, src/senses/LookButton.ts, src/senses/LookOfferPrompt.ts send these very constants). The archive keeps them as a
 * user line like any other. Whoever wants the user's own words, letter for letter (electron/memory/user-words.ts), asks here first.
 * Whoever adds another line of this kind adds it here.
 */
export const PICTURE_ONLY_MESSAGE = '请描述这张图片。';
export const LOOK_BUTTON_MESSAGE = '你看看我的屏幕。';
export const LOOK_ME_MESSAGE = '你看看我。';
export const LOOK_OFFER_MESSAGE = '看吧。';
/** The same in the English interface (shared/foundation/ui-copy.en.ts; tests/said-words.test.ts holds the two together). */
const ENGLISH = ['Take a look at my screen.', 'Take a look at me.', 'Go ahead.'];
const LINES: ReadonlySet<string> = new Set([PICTURE_ONLY_MESSAGE, LOOK_BUTTON_MESSAGE, LOOK_ME_MESSAGE, LOOK_OFFER_MESSAGE, ...ENGLISH]);

/** Whether this whole line is one the app wrote for the user. */
export function appWroteLine(text: string): boolean { return LINES.has(text.trim()); }
