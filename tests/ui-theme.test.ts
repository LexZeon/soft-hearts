/* no-pet-ok-file: names the existing element ids and class names of the small window, which keep their old names. */
/** I-264 A: the colour system (src/foundation/theme.css, docs/ui/design-system.md): its values, its contrast, accent against sense, and the 「外观」 setting. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyAppearance, validateSettingsSave } from '../electron/settings';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { appearancePreference } from '../shared/foundation/settings';
import { THEME_TOKENS, hostThemeCss, windowBackground } from '../shared/foundation/theme-tokens';
import { showTheme } from '../src/foundation/theme';
import { contrast, DARK_CHOSEN, DARK_SYSTEM, hueGap, LIGHT, measure, PAIRS, resolve, tokensOf, type ThemeName } from './helpers/ui-theme';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEMES: readonly ThemeName[] = ['light', 'dark'];

/** The values the owner chose (B 清雾, 2026-11-29). Changing one is the owner's decision, not a tidy-up. */
const CHOSEN = {
  light: { bg: '#F5F6FA', surface: '#FFFFFF', raise: '#ECEEF5', line: '#DADEEA', text: '#232738', muted: '#656B82', accent: '#B93A47', 'on-accent': '#FFFFFF', heart: '#DC6670', sense: '#187A6A' },
  dark: { bg: '#14161F', surface: '#1D202C', raise: '#272B3A', line: '#363B4D', text: '#ECEEF8', muted: '#A1A7BF', accent: '#F08C95', 'on-accent': '#2A0D12', heart: '#DC6670', sense: '#6FCDB9' },
} as const;

test('the chosen colours are what theme.css has, in both themes, and the two dark blocks are the same', () => {
  for (const theme of THEMES) for (const [name, value] of Object.entries(CHOSEN[theme])) assert.equal(tokensOf(theme)[`--sh-${name}`], value, `${theme} ${name}`);
  assert.deepEqual(DARK_SYSTEM, DARK_CHOSEN, 'following a dark system and choosing dark look the same');
  assert.deepEqual(Object.keys(DARK_CHOSEN), Object.keys(LIGHT), 'every colour has a light and a dark value');
});

test('what the host draws without theme.css has the same colours (shared/foundation/theme-tokens.ts)', () => {
  const named = (block: Record<string, string>) => Object.fromEntries(Object.entries(block).map(([name, value]) => [name.replace('--sh-', ''), value]));
  assert.deepEqual({ ...THEME_TOKENS.light }, named(LIGHT));
  assert.deepEqual({ ...THEME_TOKENS.dark }, named(DARK_CHOSEN));
  assert.equal(windowBackground(true), DARK_CHOSEN['--sh-bg']);
  assert.equal(windowBackground(false), LIGHT['--sh-bg']);
  assert.match(hostThemeCss(['bg']), /^:root\{color-scheme:light;--sh-bg:#F5F6FA\}@media \(prefers-color-scheme:dark\)\{:root\{color-scheme:dark;--sh-bg:#14161F\}\}$/);
});

test('contrast: every pair of tokens used for words is at least 4.5:1, every icon and mark at least 3:1, in both themes', () => {
  for (const theme of THEMES) {
    const low = PAIRS.map(pair => ({ pair, value: measure(theme, pair) })).filter(({ pair, value }) => value < pair.least)
      .map(({ pair, value }) => `${pair.front} on ${pair.back}${pair.under ? ` over ${pair.under}` : ''}: ${value.toFixed(2)} < ${pair.least}`);
    assert.deepEqual(low, [], `${theme}: too little contrast`);
  }
});

test('the contrast check itself would notice: the muted grey on the rose tint is below the rule and is in no pair', () => {
  assert.ok(measure('light', { front: '--sh-muted', back: '--sh-danger-soft', least: 4.5 }) < measure('light', { front: '--sh-text', back: '--sh-danger-soft', least: 4.5 }));
  assert.ok(contrast([101, 107, 130, 1], [255, 255, 255, 1]) > 5.2 && contrast([101, 107, 130, 1], [255, 255, 255, 1]) < 5.4, 'the formula: #656B82 on white is 5.28');
  assert.ok(!PAIRS.some(pair => pair.front === '--sh-muted' && pair.back.endsWith('-soft')), 'words on a soft background use --sh-text or its own colour, never the grey');
});

test('a sense that is on is never confusable with the accent: every sense colour is far from the rose, and the status colours are too', () => {
  for (const theme of THEMES) {
    const accent = resolve(theme, '--sh-accent');
    for (const name of ['--sh-sense', '--sh-sense-camera', '--sh-sense-microphone', '--sh-sense-screen', '--sh-sense-audio'])
      assert.ok(hueGap(accent, resolve(theme, name)) >= 60, `${theme} ${name} is ${hueGap(accent, resolve(theme, name)).toFixed(0)} degrees from the accent`);
    for (const name of ['--sh-ok', '--sh-warn', '--sh-danger']) assert.ok(hueGap(accent, resolve(theme, name)) >= 20, `${theme} ${name}`);
    assert.ok(hueGap(resolve(theme, '--sh-sense'), resolve(theme, '--sh-ok')) >= 30, `${theme}: 「好了」 and 「开着」 differ`);
  }
});

function sources(dir: string, wanted: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? sources(full, wanted) : wanted.test(entry.name) ? [full] : [];
  });
}
/** selector → declarations, for every rule of every stylesheet and of the html pages' own style blocks. */
/** Every rule with the whole of its selector: `&:checked` inside `.camera-sharing-toggle` is `.camera-sharing-toggle:checked` (window-switches.css nests). */
function flat(css: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [], open: { selector: string; body: string }[] = [];
  let text = '';
  for (const sign of css) {
    if (sign === '{') {
      const cut = text.lastIndexOf(';') + 1, own = text.slice(cut).trim().replace(/\s+/g, ' '), around = open.at(-1);
      if (around) around.body += text.slice(0, cut);
      const parent = around && !around.selector.startsWith('@') ? around.selector : '';
      open.push({ selector: !parent ? own : own.startsWith('@') ? parent : own.includes('&') ? own.replaceAll('&', () => parent) : `${parent} ${own}`, body: '' });
      text = '';
    } else if (sign === '}') { const rule = open.pop(); if (rule) out.push({ selector: rule.selector, body: rule.body + text }); text = ''; }
    else text += sign;
  }
  return out;
}
const RULES = sources(path.join(root, 'src'), /\.(css|html)$/).filter(file => !file.endsWith('theme.css')).flatMap(file => {
  const raw = readFileSync(file, 'utf8');
  const css = (file.endsWith('.html') ? [...raw.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(found => found[1]).join('\n') : raw).replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, '""');
  return flat(css).map(rule => ({ file: path.relative(root, file).replace(/\\/g, '/'), ...rule }));
});
const bodyOf = (selector: string): string => RULES.filter(rule => rule.selector.split(/,(?![^(]*\))/).map(part => part.trim()).includes(selector)).map(rule => rule.body).join(';');

/** Where the interface says "a sense is on" today. Each is painted with the sense colour and not with the accent. */
const SENSE_SIGNS: readonly string[] = [
  '.pet-toolbar>:is(#pet-voice-input, #pet-screen-sharing, #pet-watch-together, #pet-camera-sharing, #pet-system-audio-sharing)[aria-pressed="true"]',
  '.ub-sense-bar>button[aria-pressed="true"]', '.ub-sense-bar>#ub-more[data-live="true"]::before', '.ub-sense-dot-icon',
  '.ub-more-panel :is(#pet-voice-input, #pet-screen-sharing, #pet-watch-together, #pet-camera-sharing, #pet-system-audio-sharing)[aria-pressed="true"]',
  '.voice-call-dot', 'body.pet-mode.ub-call-dot-on .ub-call-dot', '.voice-action-slot .voice-call-mark', '.face-check-light', '.self-look-eye', '.pet-media-indicator', '.senses-state.on',
  '.ambient-audio-choices button[aria-pressed="true"]', '.listen-together-switch__status[data-active="true"]', '.camera-sharing-toggle input[type="checkbox"]',
  '.screen-sharing-options-toggle input[type="checkbox"]', '.toggle-row input:is(#runtime-voice, #runtime-screen, #runtime-camera-images, #runtime-camera):checked',
  ...['camera', 'microphone', 'screen', 'audio'].map(sense => `.unbound-sense-dot[data-sense="${sense}"]`),
];

test('every sign that a sense is on is painted with the sense colour, never the accent', () => {
  for (const selector of SENSE_SIGNS) {
    const body = bodyOf(selector);
    assert.ok(body, `the rule is there: ${selector}`);
    assert.match(body, /(?:^|[;\s])(?:color|background|accent-color)\s*:\s*var\(--sh-sense(?:-[a-z]+)?\)/, selector);
    assert.doesNotMatch(body, /--sh-(?:accent|heart)|--accent/, selector);
  }
});

test('a nested rule is read with the selector it stands in', () => {
  assert.deepEqual(flat('@media x { .a { color: red; & > b { top: 1px } &:checked { left: 0 } } } .c { right: 0 }'),
    [{ selector: '.a > b', body: ' top: 1px ' }, { selector: '.a:checked', body: ' left: 0 ' }, { selector: '.a', body: ' color: red; ' }, { selector: '@media x', body: ' ' }, { selector: '.c', body: ' right: 0 ' }]);
});

test('the sense colour means only that: no other rule uses it', () => {
  const meant = /sense|voice-input|voice-call|call-dot|face-check|self-look|media-indicator|look-screen|ambient-audio|audio-reading|audio-rhythm|listen-together|camera-sharing|screen-sharing|watch-together|runtime-/;
  const stray = RULES.filter(rule => /--sh-(?:on-)?sense/.test(rule.body) && !meant.test(rule.selector)).map(rule => `${rule.file}: ${rule.selector}`);
  assert.deepEqual(stray, [], 'teal is the privacy signal (docs/ui/design-system.md); use another token here, or add the new sense sign to this test');
});

test('the status dots (「本地桌面应用」, 「实时预览」) are --sh-ok: they say the app runs, not that a sense is on', () => {
  assert.match(bodyOf('.dot'), /background:\s*var\(--sh-ok\)/);
});

test('every token a stylesheet, a page or an inline style uses is defined', () => {
  const known = new Set([...Object.keys(tokensOf('light'))]);
  const missing = sources(path.join(root, 'src'), /\.(css|html|ts)$/).flatMap(file => [...readFileSync(file, 'utf8').matchAll(/var\((--sh-[\w-]+)/g)].filter(found => !known.has(found[1])).map(found => `${path.relative(root, file)} ${found[1]}`));
  assert.deepEqual(missing, []);
});

test('every window loads theme.css before its own styles', () => {
  for (const [page, own] of [['index.html', '<script'], ['src/unbound/index.html', '<style>'], ['src/unbound/input.html', '<style>'], ['src/unbound/card.html', 'chat-setting-card.css']] as const) {
    const html = readFileSync(path.join(root, page), 'utf8');
    const at = html.indexOf('foundation/theme.css" />');
    assert.ok(at > 0 && at < html.indexOf(own), page);
  }
});

test('外观: the window says the choice on <html>, and following the system says nothing', () => {
  const said: (string | null)[] = [];
  const html = { setAttribute: (name: string, value: string) => { assert.equal(name, 'data-theme'); said.push(value); }, removeAttribute: (name: string) => { assert.equal(name, 'data-theme'); said.push(null); } };
  showTheme({ appearance: 'dark' }, html); showTheme({ appearance: 'light' }, html); showTheme({ appearance: 'system' }, html); showTheme({}, html);
  assert.deepEqual(said, ['dark', 'light', null, null]);
});

test('外观: the host hands the choice to every window through nativeTheme, system gives it back to Windows, and an unchanged choice is not written again', () => {
  const written: string[] = [];
  const theme = { value: 'system' as 'system' | 'light' | 'dark', get themeSource() { return this.value; }, set themeSource(next) { written.push(next); this.value = next; } };
  applyAppearance({ appearance: 'dark' }, theme); applyAppearance({ appearance: 'dark' }, theme); applyAppearance({ appearance: 'light' }, theme);
  applyAppearance({}, theme); applyAppearance({ appearance: 'sepia' as never }, theme);
  assert.deepEqual(written, ['dark', 'light', 'system']);
});

test('外观 in the settings: kept when known, an older file or anything else follows the system', () => {
  const saved = (appearance: unknown) => validateSettingsSave({ ...structuredClone(DEFAULT_SETTINGS), appearance } as never, structuredClone(DEFAULT_SETTINGS)).appearance;
  assert.equal(saved('dark'), 'dark'); assert.equal(saved('light'), 'light'); assert.equal(saved('system'), 'system');
  assert.equal(saved(undefined), 'system'); assert.equal(saved('sepia'), 'system'); assert.equal(saved({}), 'system');
  assert.equal(DEFAULT_SETTINGS.appearance, 'system');
  assert.equal(appearancePreference(null), 'system');
});
