// How her instrument voice plays, as one setting with two places to choose it (the settings row and 「她的声音」): both write
// through here, both are told when it moved, and a save that fails goes back to what is really saved. Pure: the wiring gives the settings.
import { DEFAULT_INSTRUMENT_PLAY, cleanInstrumentPlay, type InstrumentPlayChoice } from '../../../shared/foundation/instrument-voice';
import type { TtsConfig } from '../../../shared/voice';
import { instrumentSpecOf } from './reply-voice';

interface Ports {
  /** The window's own copy of the settings' voice block, as it is now. */
  voice(): { instrumentStyle?: InstrumentPlayChoice };
  /** Saves the window's settings; false: it failed (and has been said). */
  save(): Promise<boolean>;
  /** What the host really holds (read after a failed save). */
  saved(): Promise<unknown>;
  /** The settings page's own row shows the setting again. */
  repaint(): void;
}

export function createInstrumentPlaySetting(ports: Ports) {
  const listeners = new Set<(reveal: boolean) => void>();
  let latest = 0;
  const current = (): InstrumentPlayChoice => cleanInstrumentPlay(ports.voice().instrumentStyle);
  /** Letters is the default, so it is the absent value. */
  const put = (choice: InstrumentPlayChoice): void => {
    const voice = ports.voice();
    if (choice === DEFAULT_INSTRUMENT_PLAY) delete voice.instrumentStyle; else voice.instrumentStyle = choice;
  };
  const moved = (reveal = false): void => { for (const listener of listeners) listener(reveal); };
  return {
    current, moved,
    /** What a preview plays with: her class from the voice config, the way of playing as it is set now. */
    spec: (config: TtsConfig) => instrumentSpecOf(config, ports.voice().instrumentStyle),
    watch(listener: (reveal: boolean) => void): void { listeners.add(listener); },
    async set(choice: InstrumentPlayChoice): Promise<boolean> {
      const mine = ++latest, before = current();
      put(choice); moved();
      if (await ports.save()) return true;
      const truth = await ports.saved().then(cleanInstrumentPlay, () => before);
      if (mine === latest) { put(truth); ports.repaint(); moved(); } // a later pick has its own save to answer for
      return false;
    },
  };
}
