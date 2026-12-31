// Renderer wiring, 乐器声 (I-288 batch 1): the developer test command "测试：乐器声" asks every window for an effect; the companion window
// says one fixed line in her instrument voice (src/voice/instrument/test-play.ts) through this window's shared audio output, her mouth following.
// Nothing here runs on import (tests/renderer-golden.test.mjs). Only the companion window plays, so two windows never talk over each other.
import { InstrumentTestVoice, instrumentSpecOf, isInstrument, type Instrument } from '../voice';
import { isPet, notify } from './shell-wiring'; // no-pet-ok: isPet is the shell flag's existing name
import { settings } from './settings-wiring';
import { stage } from './stage-wiring';
import { currentTtsConfig, emitSpeechFace, speech, windowAudio } from './voice-wiring';

let voice: InstrumentTestVoice | null = null;
const player = (): InstrumentTestVoice => voice ??= new InstrumentTestVoice({
  audio: windowAudio,
  setSpeaking: active => stage?.setSpeaking(active),
  speechFace: cue => emitSpeechFace(cue),
  stopOthers: () => speech.stop('superseded'),
  volume: () => settings.voice.volume,
  error: message => notify(message, true),
});

/** The effect `instrument-<kind>`: `kind` is checked against the three instruments, anything else is ignored. */
export function sayInstrumentTest(kind: string): void {
  if (!isPet || !isInstrument(kind)) return; // no-pet-ok: the shell flag (this window is the companion window)
  void player().play(kind as Instrument, undefined, undefined, 0, instrumentSpecOf(currentTtsConfig(), settings.voice.instrumentStyle)); // I-299: as the setting says
}

/** 暗号 (docs/claude/2026-12-23-secret-signal.md): a short line of hers in her own instrument, made here: free, whatever voice reads her replies. */
export function sayInHerInstrument(text: string): Promise<void> {
  const spec = instrumentSpecOf(currentTtsConfig(), settings.voice.instrumentStyle);
  return player().play(spec.instrument, text, null, spec.pitch, spec);
}
