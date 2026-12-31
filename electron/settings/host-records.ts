// What settings.json holds for the host itself: not a choice of the user, so no window can set it and "恢复默认设置" has nothing to put back for it.
// Every write goes through SettingsStore.update, which calls this once: a value made from the defaults (the reset), or any other whole value that does
// not carry these, keeps what the store holds (docs/claude/2026-12-11-deepseek-c517.md item 3). A new field of this kind is added here;
// tests/c517-settings-host-records.test.ts asks of every field of settings.json whether a reset puts it back or keeps it.
import type { AppSettings } from '../../shared/foundation/settings';
import { keepMemoryPin } from './memory-pin';

export function keepHostRecords(next: AppSettings, current: AppSettings): AppSettings {
  next = keepMemoryPin(next, current); // I-222: no save moves her memory (memory-pin.ts)
  // I-288: the record of the one move to her instrument voice: without it the move would run again at the next start, and 「换回系统语音」 would
  // not know what to put back (the card voices it moved are not settings). Only the move itself writes it (electron/voice/instrument-migration-step.ts).
  if (!next.instrumentVoiceMigration && current.instrumentVoiceMigration)
    next = { ...next, instrumentVoiceMigration: structuredClone(current.instrumentVoiceMigration) };
  // Codex T-1773/T-1775: the voice choices her cards have not dealt with yet (shared/foundation/card-voice-choice.ts). A whole value without them (the
  // reset) keeps them; only the card step of a save writes them, and it always passes the whole record on (electron/settings/card-voice-follow.ts).
  if (!Object.hasOwn(next, 'cardVoiceChoices') && current.cardVoiceChoices) next = { ...next, cardVoiceChoices: structuredClone(current.cardVoiceChoices) };
  return next;
}

/** The voice choices her cards have not dealt with are the settings save's alone to change (electron/settings/card-voice-follow.ts); every other write keeps what the store holds now. */
export function keepVoiceChoices(next: AppSettings, current: AppSettings): AppSettings {
  if (!current.cardVoiceChoices) { if (!Object.hasOwn(next, 'cardVoiceChoices')) return next; const { cardVoiceChoices: _dropped, ...rest } = next; return rest as AppSettings; }
  return { ...next, cardVoiceChoices: structuredClone(current.cardVoiceChoices) };
}
