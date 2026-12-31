// Where the running her-day host is kept for the 1-second clock (I-287). A file of its own on purpose: clock-wiring.ts is imported by tests and
// tools that must not pull in the rest of the app, and importing memory-her-day-wiring.ts there would (the stage, the senses, the profile). Only
// types come in here; memory-her-day-wiring.ts sets `host` and `chat` when the unit starts. `chat` (step 1g) is what the chat turn asks of her day
// (electron/memory/her-day/chat-port.ts): undefined until the unit has started, and then a turn simply has no her-day lines.
import type { HerDayHost } from '../memory/her-day/host';
import type { HerDayChatPort } from '../memory/her-day/chat-port';
import type { SpeakOnlyHerDayPort } from '../brain/speak-only/judge-host';

export const herDayHandle: { host: Pick<HerDayHost, 'tick'> | undefined; chat?: HerDayChatPort } = { host: undefined };

/**
 * Step 1g: her day as the mood book's judge uses it. The judge is wired before her day's unit starts, so this reads the handle at each turn:
 * before the unit is up (or if it never starts) the field is never asked and the prompt is as before.
 */
export const herDayJudgePort: SpeakOnlyHerDayPort = {
  field: (characterId, own) => herDayHandle.chat?.field(characterId, own) ?? null,
  said: (turn, value) => herDayHandle.chat?.said(turn, value),
};
