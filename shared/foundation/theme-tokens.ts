// I-264 A: the colours of src/foundation/theme.css again, for what the host draws without that file (the reply bubble's page, the "still
// closing" notice, the control window's background before its page has loaded). tests/ui-theme.test.ts fails when the two differ, so change
// both together; how to add a colour is in docs/ui/design-system.md. Data only: no DOM, no Electron.

export type ThemeName = 'light' | 'dark';
export type ThemeTokens = Readonly<Record<string, string>>;

export const THEME_TOKENS: Readonly<Record<ThemeName, ThemeTokens>> = Object.freeze({
  light: Object.freeze({
    bg: '#F5F6FA', surface: '#FFFFFF', raise: '#ECEEF5', line: '#DADEEA', text: '#232738', muted: '#656B82',
    accent: '#B93A47', 'on-accent': '#FFFFFF', heart: '#DC6670', sense: '#187A6A', 'on-sense': '#FFFFFF',
    'sense-camera': '#187A6A', 'sense-microphone': '#4C7A12', 'sense-screen': '#2C6BA0', 'sense-audio': '#6A4FB0',
    ok: '#2F6E1E', warn: '#765A00', 'on-warn': '#FFFFFF', danger: '#A33B00', 'on-danger': '#FFFFFF', control: '#858BA3',
    shade: 'rgba(35, 39, 56, 0.16)', scrim: 'rgba(35, 39, 56, 0.42)', soft: '10%',
  }),
  dark: Object.freeze({
    bg: '#14161F', surface: '#1D202C', raise: '#272B3A', line: '#363B4D', text: '#ECEEF8', muted: '#A1A7BF',
    accent: '#F08C95', 'on-accent': '#2A0D12', heart: '#DC6670', sense: '#6FCDB9', 'on-sense': '#06231D',
    'sense-camera': '#6FCDB9', 'sense-microphone': '#A9D26A', 'sense-screen': '#7FB6E8', 'sense-audio': '#B7A2F0',
    ok: '#9CCB7B', warn: '#E8C86C', 'on-warn': '#2C2200', danger: '#FF9466', 'on-danger': '#2E1000', control: '#7B819B',
    shade: 'rgba(0, 0, 0, 0.45)', scrim: 'rgba(8, 9, 14, 0.62)', soft: '14%',
  }),
});

const block = (theme: ThemeName, keys: readonly string[]): string => keys.map(key => `--sh-${key}:${THEME_TOKENS[theme][key]}`).join(';');

/** The tokens as CSS for a page the host writes itself (no script, no file): light, and dark where the theme is dark (nativeTheme decides). */
export function hostThemeCss(keys: readonly string[] = ['bg', 'surface', 'line', 'text', 'muted', 'accent', 'shade']): string {
  return `:root{color-scheme:light;${block('light', keys)}}@media (prefers-color-scheme:dark){:root{color-scheme:dark;${block('dark', keys)}}}`;
}

/** An opaque window's own background, so it opens in the theme's colour instead of flashing another one. */
export const windowBackground = (dark: boolean): string => THEME_TOKENS[dark ? 'dark' : 'light'].bg;
