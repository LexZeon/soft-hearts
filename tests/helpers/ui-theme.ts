/** I-264 A: reads src/foundation/theme.css the way a browser would (its tokens per theme, color-mix included) and measures contrast. */
import { readFileSync } from 'node:fs';

export type Rgba = readonly [number, number, number, number];
export type ThemeName = 'light' | 'dark';

export const themeCss = readFileSync(new URL('../../src/foundation/theme.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

function block(after: RegExp): Record<string, string> {
  const match = after.exec(themeCss);
  if (!match) throw new Error(`theme.css: no block ${after}`);
  const body = themeCss.slice(match.index + match[0].length, themeCss.indexOf('}', match.index + match[0].length));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(found => [found[1], found[2].trim()]));
}
export const LIGHT = block(/^:root \{/m);
export const DARK_SYSTEM = block(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{/);
export const DARK_CHOSEN = block(/^:root\[data-theme="dark"\] \{/m);
/** The last :root block: made from the colours, the same in both themes. */
export const DERIVED = block(/^:root \{(?=[^}]*--sh-accent-soft)/m);

export const tokensOf = (theme: ThemeName): Record<string, string> => ({ ...(theme === 'light' ? LIGHT : DARK_CHOSEN), ...DERIVED });

function literal(value: string): Rgba | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) return [0, 2, 4].map(at => parseInt(hex[1].slice(at, at + 2), 16)).concat(1) as unknown as Rgba;
  const rgb = /^rgba?\(([^)]*)\)$/.exec(value);
  if (rgb) { const parts = rgb[1].split(',').map(Number); return [parts[0], parts[1], parts[2], parts[3] ?? 1]; }
  return value === 'transparent' ? [0, 0, 0, 0] : null;
}

/** A token's (or a value's) colour in a theme: var(), color-mix(in srgb, A p%, B), hex, rgb(). */
export function resolve(theme: ThemeName, value: string): Rgba {
  const tokens = tokensOf(theme);
  const text = (input: string): string => input.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    if (!(name in tokens)) throw new Error(`theme.css: ${name} is not defined for ${theme}`);
    return text(tokens[name]);
  });
  const expanded = text(value.startsWith('--') ? `var(${value})` : value).trim();
  const plain = literal(expanded);
  if (plain) return plain;
  const mix = /^color-mix\(in srgb, (.+?) ([\d.]+)%, (.+)\)$/.exec(expanded);
  if (!mix) throw new Error(`theme.css: cannot read ${value} = ${expanded}`);
  const a = resolve(theme, mix[1]), b = resolve(theme, mix[3]), share = Number(mix[2]) / 100;
  const alpha = a[3] * share + b[3] * (1 - share);
  const channel = (at: 0 | 1 | 2) => alpha === 0 ? 0 : (a[at] * a[3] * share + b[at] * b[3] * (1 - share)) / alpha;
  return [channel(0), channel(1), channel(2), alpha];
}

export function over(top: Rgba, under: Rgba): Rgba {
  const channel = (at: 0 | 1 | 2) => top[at] * top[3] + under[at] * (1 - top[3]);
  return [channel(0), channel(1), channel(2), 1];
}

export function luminance([r, g, b]: Rgba): number {
  const linear = (value: number) => { const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function contrast(a: Rgba, b: Rgba): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function hue([r, g, b]: Rgba): number {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  const raw = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (raw * 60 + 360) % 360;
}
export const hueGap = (a: Rgba, b: Rgba): number => { const gap = Math.abs(hue(a) - hue(b)); return Math.min(gap, 360 - gap); };

/** What can be behind a transparent window: the overlay surfaces are measured over both ends. */
export const WALLPAPERS: readonly Rgba[] = [[0, 0, 0, 1], [255, 255, 255, 1]];

export interface Pair { readonly front: string; readonly back: string; readonly under?: string; readonly least: number; readonly wall?: boolean }
const text = (front: string, backs: readonly string[], under?: string): Pair[] => backs.map(back => ({ front, back, under, least: 4.5 }));
const icon = (front: string, backs: readonly string[]): Pair[] => backs.map(back => ({ front, back, least: 3 }));

/** Every pair of tokens the stylesheets put words (4.5) or icons and marks (3) with. Use a new pair: add it here (docs/ui/design-system.md). */
export const PAIRS: readonly Pair[] = [
  ...text('--sh-text', ['--sh-bg', '--sh-surface', '--sh-raise', '--sh-field', '--sh-hover-solid', '--sh-accent-soft', '--sh-sense-soft', '--sh-ok-soft', '--sh-warn-soft', '--sh-danger-soft']),
  ...['--sh-bg', '--sh-surface', '--sh-raise'].flatMap(under => text('--sh-text', ['--sh-tint', '--sh-hover'], under)),
  ...text('--sh-muted', ['--sh-bg', '--sh-surface', '--sh-raise', '--sh-field']),
  ...['--sh-bg', '--sh-surface'].flatMap(under => text('--sh-muted', ['--sh-tint'], under)),
  ...text('--sh-accent', ['--sh-bg', '--sh-surface', '--sh-raise', '--sh-accent-soft']), ...text('--sh-accent', ['--sh-tint'], '--sh-surface'),
  ...text('--sh-on-accent', ['--sh-accent', '--sh-accent-hover']),
  ...text('--sh-sense', ['--sh-bg', '--sh-surface', '--sh-sense-soft']), ...text('--sh-on-sense', ['--sh-sense']),
  ...text('--sh-ok', ['--sh-bg', '--sh-surface', '--sh-ok-soft']), ...text('--sh-warn', ['--sh-bg', '--sh-surface', '--sh-warn-soft']),
  ...text('--sh-danger', ['--sh-bg', '--sh-surface', '--sh-raise', '--sh-danger-soft']),
  ...['--sh-warn', '--sh-danger', '--sh-ok'].flatMap(front => text(front, ['--sh-tint'], '--sh-surface')),
  ...text('--sh-on-warn', ['--sh-warn']), ...text('--sh-on-danger', ['--sh-danger']),
  ...['--sh-text', '--sh-muted', '--sh-accent', '--sh-sense', '--sh-danger', '--sh-warn'].map(front => ({ front, back: '--sh-overlay', least: 4.5, wall: true })),
  ...['--sh-sense-camera', '--sh-sense-microphone', '--sh-sense-screen', '--sh-sense-audio'].map(front => ({ front, back: '--sh-overlay', least: 3, wall: true })),
  ...icon('--sh-heart', ['--sh-bg', '--sh-surface']), ...icon('--sh-ok', ['--sh-raise']), ...icon('--sh-sense', ['--sh-raise']), ...icon('--sh-warn', ['--sh-surface']),
  ...icon('--sh-control', ['--sh-bg', '--sh-surface']), ...icon('--sh-surface', ['--sh-control']),
];

/** The pair's lowest contrast in a theme. */
export function measure(theme: ThemeName, pair: Pair): number {
  const front = resolve(theme, pair.front), back = resolve(theme, pair.back);
  const backs = pair.wall ? WALLPAPERS.map(wall => over(back, wall)) : [pair.under ? over(back, resolve(theme, pair.under)) : back];
  return Math.min(...backs.map(one => contrast(over(front, one), one)));
}
