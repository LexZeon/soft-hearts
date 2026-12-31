// The read-aloud tuning settings of the voice page, in the capability list (shared/settings/capabilities.ts spreads these in, at the place they always had).
// Moved out of capabilities.ts when I-299 added 「乐器声怎么演」 (2026-12-19): that file is at its size pin.
import { setting } from './capability-parts';
import type { CapabilityEntry } from './capabilities';

export const VOICE_TUNING_CAPABILITIES: readonly CapabilityEntry[] = Object.freeze([
  setting('voice_rate', 'providers', ['#voice-rate']),
  setting('character_voice_rate', 'characters', ['#character-voice-rate']), // I-316: the active character's own voice
  setting('voice_mood_influence', 'providers', ['#voice-mood']),
  setting('voice_first_chunk', 'providers', ['#voice-first-chunk']),
  setting('voice_instrument_style', 'providers', ['#voice-instrument-style', '#voice-instrument-style-go']), // I-299: letters (default) / melody / harmony / legacy; chosen on 「她的声音」 and the settings row
]);
