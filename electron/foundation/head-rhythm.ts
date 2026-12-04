// I-269 「待着时头动得多少」, host side: what the saved choice (or none) means here. The choice lives in AppSettings.headRhythm, only once the user
// made one; nothing chosen follows the installed channel (shared/foundation/channel-defaults.ts). The windows and the internal channel are
// handed the worked-out value.
import { headRhythmDefault, type GateChannel } from '../../shared/foundation/channel-defaults';
import { headRhythmLevel, type AppSettings, type HeadRhythmLevel } from '../../shared/foundation/settings';

let channel: GateChannel = '';
/** The installed channel, told once at the start (electron/wiring/settings-wiring.ts); '' (a source run) until then. */
export function setHeadRhythmChannel(value: GateChannel): void { channel = value; }

/** The level in force: the user's choice, else the channel's default. */
export function headRhythmOf(settings: Pick<AppSettings, 'headRhythm'> | null | undefined): HeadRhythmLevel {
  return headRhythmLevel(settings?.headRhythm) ?? headRhythmDefault(channel);
}

/**
 * What a save stores. A window sends back the whole form, so a value that is not one of the levels means "not sent" (the stored one stays),
 * and the default it was shown while nothing was chosen stays "not chosen". undefined: nothing chosen.
 */
export function savedHeadRhythm(sent: unknown, stored: Pick<AppSettings, 'headRhythm'>): HeadRhythmLevel | undefined {
  const level = headRhythmLevel(sent), chosen = headRhythmLevel(stored.headRhythm) ?? undefined;
  return level === null || (!chosen && level === headRhythmDefault(channel)) ? chosen : level;
}
