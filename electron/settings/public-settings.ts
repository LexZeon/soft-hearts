// What the windows and the internal channel see of the settings: every stored key is the redacted KEY_SENTINEL, never the key.
import type { AppSettings } from "../../shared/foundation/settings";
import { headRhythmOf } from "../foundation/head-rhythm";
import { KEY_SENTINEL } from "./key-sentinel";

export const publicSettings = (settings: AppSettings): AppSettings => ({
  ...structuredClone(settings),
  headRhythm: headRhythmOf(settings), // I-269: what is in force (the channel's default while nothing is chosen)
  ...(settings.voiceInput
    ? {
        voiceInput: {
          ...settings.voiceInput,
          apiKey: settings.voiceInput.apiKey ? KEY_SENTINEL : "",
        },
      }
    : {}),
  ...(settings.tts ? { tts: {
    ...structuredClone(settings.tts),
    apiKey: settings.tts.apiKey ? KEY_SENTINEL : "",
    // I-070: the Drama 3 key is redacted the same way; windows and the internal channel only learn that one is saved.
    fishApiKey: settings.tts.fishApiKey && settings.tts.fishApiKey !== KEY_SENTINEL ? KEY_SENTINEL : "",
  } } : {}),
});
