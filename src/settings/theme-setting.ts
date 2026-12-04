// I-264 A 「外观」: follow the system / light / dark (AppSettings.appearance). One small module with its own place in the page
// (#theme-setting), so whoever rearranges the settings pages only moves that <div>. The change shows at once in every window: this page's
// data-theme here, and the host's nativeTheme when it is saved (electron/wiring/theme-wiring.ts).
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { APPEARANCE_PREFERENCES, appearancePreference, type AppearancePreference } from '../../shared/foundation/settings';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '外观': 'Appearance',
    '浅色': 'Light',
    '深色': 'Dark',
    '控制窗口、小窗和全屏里的界面一起变；「跟随系统」就是跟着 Windows 的深浅色走。': 'The control window, the small window and the full-screen interface change together; 「System default」 follows the light or dark mode of Windows.',
  },
  'zh-CN': {},
});

const LABELS: Readonly<Record<AppearancePreference, string>> = Object.freeze({ system: '跟随系统', light: '浅色', dark: '深色' });

export interface ThemeSettingPorts { get(): unknown; set(value: AppearancePreference): void }

export class ThemeSetting {
  private readonly select: HTMLSelectElement;
  constructor(root: HTMLElement, private readonly ports: ThemeSettingPorts) {
    const doc = root.ownerDocument;
    const heading = doc.createElement('h3'); heading.textContent = uiText('外观');
    const field = doc.createElement('label'); field.className = 'field';
    const title = doc.createElement('span'); title.textContent = uiText('外观');
    this.select = doc.createElement('select'); this.select.id = 'theme-choice'; this.select.setAttribute('aria-describedby', 'theme-choice-hint');
    for (const value of APPEARANCE_PREFERENCES) {
      const option = doc.createElement('option'); option.value = value; option.textContent = uiText(LABELS[value]);
      this.select.append(option);
    }
    this.select.onchange = () => this.ports.set(appearancePreference(this.select.value));
    field.append(title, this.select);
    const hint = doc.createElement('p'); hint.id = 'theme-choice-hint'; hint.className = 'hint';
    hint.textContent = uiText('控制窗口、小窗和全屏里的界面一起变；「跟随系统」就是跟着 Windows 的深浅色走。');
    root.replaceChildren(heading, field, hint);
    this.refresh();
  }
  /** The settings changed (a save, another window, the user's own Claude): show what they say now. */
  refresh(): void { this.select.value = appearancePreference(this.ports.get()); }
}
