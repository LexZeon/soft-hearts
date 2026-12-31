// Renderer wiring, 「她的声音」 preview of her instrument voice (I-288 batch 3, docs/claude/2026-12-11-i288-batch3-voice-ui.md): the character page asks
// for one line in the instrument, pitch and mood the form holds now (saved or not). It is made in this window and played through this window's
// shared audio output, her mouth following, and writes nothing: no card, no setting. Nothing here runs on import (tests/renderer-golden.test.mjs).
// 2026-12-30: and 「怎么演」, the one setting (voice.instrumentStyle) that page and the settings row both choose (src/voice/instrument/play-setting.ts).
import { InstrumentTestVoice, createInstrumentPlaySetting } from '../voice';
import { flashTarget, takeMeThereLeaf } from '../initiative';
import { PLAY_STYLE_ID } from '../cards/CharacterVoicePlayStyle';
import type { InstrumentTrial } from '../../shared/voice';
import { INSTRUMENT_PREVIEW_LINE } from '../../shared/voice/instrument-preview-line'; // T-1611/T-1625: the line and why it is this one
import { uiText } from '../foundation/ui-language';
import { notify } from './shell-wiring';
import { controlNavigation, save, settings, syncForm } from './settings-wiring';
import { stage } from './stage-wiring';
import { currentTtsConfig, emitSpeechFace, speech, windowAudio } from './voice-wiring';

let voice: InstrumentTestVoice | null = null;
function player(): InstrumentTestVoice {
  return voice ??= new InstrumentTestVoice({
    audio: windowAudio,
    setSpeaking: active => stage?.setSpeaking(active),
    speechFace: cue => emitSpeechFace(cue),
    stopOthers: () => speech.stop('superseded'),
    volume: () => settings.voice.volume,
    error: message => notify(message, true),
  });
}

let play: ReturnType<typeof createInstrumentPlaySetting> | null = null;
export function instrumentPlaySetting() {
  return play ??= createInstrumentPlaySetting({ voice: () => settings.voice, save, saved: async () => (await window.desktop.getSettings()).voice.instrumentStyle, repaint: syncForm });
}

/** The settings row's button: to 「她的声音」, her instrument open, the four choices flashed. Changes nothing. */
export function showInstrumentPlay(): void {
  const leaf = takeMeThereLeaf('character-voice');
  if (!leaf) return;
  controlNavigation?.navigate(leaf.page, leaf.target);
  instrumentPlaySetting().moved(true);
  const row = document.getElementById(PLAY_STYLE_ID);
  row?.scrollIntoView?.({ block: 'center' }); flashTarget(row);
}

/** What the character page's 「她的声音」 gets for its preview (CharacterVoicePorts.playInstrument / stopInstrument). */
export function instrumentTrialPorts() {
  return {
    playInstrument: (trial: InstrumentTrial): Promise<void> => player().play(trial.instrument, uiText(INSTRUMENT_PREVIEW_LINE), trial.tone, trial.pitch, instrumentPlaySetting().spec(currentTtsConfig())), // I-299: the preview plays as the setting says, with the active character's class
    stopInstrument: (): void => voice?.stop(),
    instrumentPlay: instrumentPlaySetting(),
  };
}
