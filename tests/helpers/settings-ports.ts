// The settings store's two ways to change the settings (electron/settings/settings.ts update / hold) over a value a test keeps itself.
import { publicSettings, type SettingsStore } from '../../electron/settings/settings';
import type { AppSettings } from '../../shared/foundation/settings';

/** `written` gets what an update stores (throw: the write failed); `held` what is kept for this run only (default: the same). */
export function settingsPorts(read: () => AppSettings, written: (next: AppSettings) => unknown, held: (next: AppSettings) => unknown = written): Pick<SettingsStore, 'update' | 'hold'> {
  return {
    update: async change => { const next = change(read()); await written(next); return publicSettings(next); },
    hold: async change => { await held(change(read())); },
  };
}
