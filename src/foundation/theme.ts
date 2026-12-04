// I-264 A 「外观」, window side: the choice on <html data-theme> (src/foundation/theme.css). 'system' takes the attribute away, and
// `prefers-color-scheme` (the host's nativeTheme) decides. The choice itself is AppSettings.appearance.
import { appearancePreference, type AppSettings } from '../../shared/foundation/settings';

export function showTheme(settings: Pick<AppSettings, 'appearance'>, root: Pick<HTMLElement, 'setAttribute' | 'removeAttribute'> = document.documentElement): void {
  const wanted = appearancePreference(settings.appearance);
  if (wanted === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', wanted);
}
