// I-264 A 「外观」 (docs/ui/design-system.md): the theme choice (AppSettings.appearance) becomes Electron's nativeTheme.themeSource. That one
// value reaches every window, open or not: `prefers-color-scheme` in each page (src/foundation/theme.css, the reply bubble, the notice),
// title bars and native dialogs. 'system' hands it back to Windows, and a change of Windows' own theme then shows at once.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { nativeTheme, type BrowserWindow } from 'electron';
import type { AppSettings } from '../../shared/foundation/settings';
import { windowBackground } from '../../shared/foundation/theme-tokens';
import { applyAppearance } from '../settings';

/** The start (before any window) and every settings sync: the theme the settings ask for. */
export function showTheme(settings: Pick<AppSettings, 'appearance'>): void { applyAppearance(settings, nativeTheme); }

/** An opaque window's background in the theme of this moment (its page draws the same colour over it). */
export function paintWindowBackground(win: BrowserWindow): void {
  win.setBackgroundColor(windowBackground(nativeTheme.shouldUseDarkColors));
}
