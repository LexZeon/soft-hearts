// I-264 A 「外观」: what the choice means to Electron's nativeTheme (electron/wiring/theme-wiring.ts hands it in; docs/ui/design-system.md).
import { appearancePreference, type AppSettings, type AppearancePreference } from '../../shared/foundation/settings';

/** The choice as nativeTheme.themeSource, written only when it changes: every window repaints on a write. */
export function applyAppearance(settings: Pick<AppSettings, 'appearance'>, theme: { themeSource: AppearancePreference }): void {
  const wanted = appearancePreference(settings.appearance);
  if (theme.themeSource !== wanted) theme.themeSource = wanted;
}
