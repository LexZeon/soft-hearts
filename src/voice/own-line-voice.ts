/**
 * A line this computer worded itself (a reminder while Claude is out; the host marks it `unbilled`) is read without paying: in her own
 * instrument voice where the voice now is one that bills (百炼, Drama 3), as it is otherwise. The window's choice of voice is asked at the
 * moment a reading starts, so the mark holds only around that one start. The host refuses the paid voice on its own side too
 * (electron/voice/billed-voice.ts keepUnbilled).
 */
import { isCloudTtsProvider, type TtsConfig } from '../../shared/voice/tts';

let unbilledNow = false;

/** Starts one reading of a line; `unbilled`: the line's own mark. */
export function readingOwnLine<T>(unbilled: boolean, start: () => T): T {
  const before = unbilledNow;
  unbilledNow = unbilled;
  try { return start(); } finally { unbilledNow = before; }
}

/** The voice the reading starting now takes, given what the window would read with. */
export function ownLineConfig(config: TtsConfig): TtsConfig {
  return unbilledNow && isCloudTtsProvider(config.provider) ? { ...config, provider: 'instrument' } : config;
}
