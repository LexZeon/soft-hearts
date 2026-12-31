/**
 * I-264 A: no hard-coded colours. Every stylesheet, html page and inline style under src/ (and the pages the host writes itself) takes its
 * colours from the tokens of src/foundation/theme.css, so one change reaches everything, in both themes.
 * A colour that is really not the interface's (a drawn picture, a 3D material, a developer page) goes on ALLOWED with its reason
 * (docs/ui/design-system.md, 「确实不是界面的颜色」). An entry that no longer needs it fails too.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** File → why its colours are not the interface's. Keep it short. */
const ALLOWED: Readonly<Record<string, string>> = Object.freeze({
  'src/foundation/theme.css': 'the tokens themselves',
  'src/initiative/give-picture.ts': 'the picture she gives is drawn on a canvas (paper, vignette)',
  'src/initiative/give-performance.ts': 'the paper card in her hand, a 3D texture',
  'src/initiative/feed-snack.ts': 'white behind a fed picture before it is sent as JPEG',
  'src/senses/FaceEnrolPreview.ts': 'pure black behind the camera picture',
  'src/stage/procedural-blush.ts': 'the blush on her cheeks, a material',
  'src/stage/physics-lab/index.html': 'developer tool, its own dark page',
  'src/stage/physics-lab/lab-main.ts': 'developer tool, the 3D background',
  'src/unbound/overlay.ts': 'developer drawing of the capsules on a canvas',
  'src/unbound/press-fog-view.ts': 'the white of a breath on the glass over her face, a drawn picture',
  'src/unbound/pull-dot.ts': 'pure black and white ring, so it is visible over any wallpaper',
  'src/unbound/showcase/page.ts': 'the showcase recording page, never shown in the app',
});

const COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi;
const NAMED = /(?<![\w-])(?:black|white|red|green|blue|gr[ae]y|silver|yellow|orange|pink|purple|teal|navy)(?![\w-])/gi;

const withoutBlockComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');

/** The colours written in a stylesheet (values only, never selectors or url() pictures). */
export function coloursInCss(css: string): string[] {
  const values = [...withoutBlockComments(css).replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, '').matchAll(/[\w-]+\s*:\s*([^;{}]+)(?=[;}])/g)].map(found => found[1].replace(/"[^"]*"|'[^']*'/g, ''));
  return values.flatMap(value => [...(value.match(COLOUR) ?? []), ...(value.match(NAMED) ?? [])]);
}
/** The colours written in an html page: its style blocks and its style attributes. */
export function coloursInHtml(html: string): string[] {
  return [...[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(found => coloursInCss(found[1])), ...[...html.matchAll(/\sstyle="([^"]*)"/g)].flatMap(found => coloursInCss(`x{${found[1]};}`))];
}
/** The colours written in a script's strings: a hex colour alone or inside a style text, rgb(), hsl(). Comments do not count. */
export function coloursInScript(script: string): string[] {
  const code = withoutBlockComments(script).split('\n').map(line => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1')).join('\n');
  const strings = code.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? [];
  return strings.flatMap(text => {
    const inner = text.slice(1, -1);
    const hex = [...inner.matchAll(/(?:^|[\s:,(])(#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4}))(?=$|[\s;,)"'])/gi)].map(found => found[1])
      .filter(found => /^#\d{3,4}$/.test(found) ? inner === found || /:\s*#/.test(inner) : true); // "#119" in a sentence is a number, not a colour
    return [...hex, ...(inner.match(/\b(?:rgba?|hsla?)\(\s*[\d.$]/gi) ?? [])];
  });
}

function filesUnder(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? filesUnder(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]);
}
const coloursIn = (file: string): string[] => {
  const text = readFileSync(path.join(root, file), 'utf8');
  return file.endsWith('.css') ? coloursInCss(text) : file.endsWith('.html') ? coloursInHtml(text) : coloursInScript(text);
};
/** The host's own pages are strings in its sources. */
const HOST_PAGES = ['electron/brain/reply-html.ts', 'electron/wiring/startup-wait-wiring.ts'];

test('the scan sees colours where they can be written, and nothing else', () => {
  assert.deepEqual(coloursInCss('.a { color: #b7dfcc; border: 1px solid rgba(1, 2, 3, .4); } #fade:hover { background: var(--sh-bg) } /* #fff */'), ['#b7dfcc', 'rgba(']);
  assert.deepEqual(coloursInCss('.a { background: white; white-space: nowrap; mask: url("data:,%23fff #fff") center }'), ['white']);
  assert.deepEqual(coloursInHtml('<style>b { color: #fff; }</style><p style="color:#123456">#abc</p>'), ['#fff', '#123456']);
  assert.deepEqual(coloursInScript("const a = '#4ade80', b = 'border:2px solid #4ade80;', c = $('#add-thing'), d = 'round #119'; // '#fff'"), ['#4ade80', '#4ade80']);
  assert.deepEqual(coloursInScript('el.style.cssText = `color:rgba(1,2,3,.5)`;'), ['rgba(1']);
});

test('no stylesheet, page or inline style has a colour of its own: the tokens of src/foundation/theme.css', () => {
  const files = [...filesUnder('src').filter(file => /\.(css|html|ts)$/.test(file)), ...HOST_PAGES];
  const found = files.filter(file => !(file in ALLOWED)).map(file => ({ file, colours: coloursIn(file) })).filter(entry => entry.colours.length > 0)
    .map(entry => `${entry.file}: ${entry.colours.slice(0, 6).join(' ')}`);
  assert.deepEqual(found, [], 'use a token (docs/ui/design-system.md: how to add one); a colour that is not the interface\'s goes on ALLOWED with a reason');
});

test('the allow list is short and every entry still needs to be there', () => {
  assert.ok(Object.keys(ALLOWED).length <= 12, 'a growing list means the tokens are being avoided');
  const stale = Object.keys(ALLOWED).filter(file => { try { return coloursIn(file).length === 0; } catch { return true; } });
  assert.deepEqual(stale, [], 'this file has no colour of its own any more (or is gone): take it off the list');
});
