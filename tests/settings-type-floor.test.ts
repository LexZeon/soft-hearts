// I-026: no type below 12px on the control window's settings pages (docs/claude/2026-12-25-settings-readable.md).
// Every stylesheet under src/ is checked unless it is listed below as one that never draws those pages, so a new sheet is checked by
// default. A smaller size that stays says why on its own line: /* small-ok: <reason> */. A rule the pages share with the small window
// or the chat keeps its size there and is lifted in src/settings/readable.css, which this test also holds to the settings pages only.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const FLOOR = 12;
/** The root font size of src/settings/style.css: what 1rem is. */
const ROOT = 13;
const LIFTED = '设置页在 readable.css 里放大';

/** Sheets that draw no settings page. */
const ELSEWHERE: readonly RegExp[] = [
  /^src\/stage\/(pet|pet-recovery|immersive-notice)\.css$/, /^src\/stage\/window-controls\//, /^src\/unbound\//, // the small window, full screen, notices; no-pet-ok: file names
  /^src\/initiative\/(give|rps|self-look|r20-proactive-offer|take-me-there)\.css$/, /^src\/safety\/(safety-card|test-command-notes)\.css$/, // cards over the chat and the small window
  /^src\/safety\/assistant\.css$/, /^src\/brain\/chat-setting-card\.css$/, /^src\/senses\/look-button\.css$/, /^src\/settings\/companion-command-choices\.css$/, // chat
  /^src\/settings\/(home|control-navigation)\.css$/, // the home page; the old hidden navigation
  /^src\/mood\/mood\.css$/, // the developer mode panel and its observer, not a settings page
];

function cssFiles(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? cssFiles(`${dir}/${entry.name}`) : entry.name.endsWith('.css') ? [`${dir}/${entry.name}`] : []);
}

/** The size a declaration sets, in px, when it can be told (em and % are taken against the 12px floor itself). */
function sizeOf(declaration: string): number | null {
  const value = declaration.slice(declaration.indexOf(':') + 1).split('/')[0];
  if (/^\s*(var|calc|clamp|min)\(/.test(value)) return 0; // a size nobody can read off the sheet needs its reason
  if (/\b(xx-small|x-small|small|smaller)\b/.test(value)) return 10;
  const found = value.match(/(?<![\w.-])(\d*\.?\d+)(px|rem|em|%|pt)(?![\w-])/);
  if (!found) return null;
  const n = Number(found[1]);
  return n * { px: 1, rem: ROOT, em: FLOOR, '%': FLOOR / 100, pt: 4 / 3 }[found[2] as 'px'];
}

interface Small { file: string; line: number; selectors: string[]; size: number; reason: string | null }

export function smallType(file: string, css: string): Small[] {
  const lines = css.split('\n');
  const blank = css.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
  const found: Small[] = [];
  for (const rule of blank.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const bodyAt = rule.index + rule[1].length + 1;
    for (const declaration of rule[2].matchAll(/(?<![\w-])font(?:-size)?\s*:[^;]+/g)) {
      const size = sizeOf(declaration[0]);
      if (size === null || size >= FLOOR) continue;
      const line = blank.slice(0, bodyAt + declaration.index).split('\n').length;
      found.push({ file, line, selectors: rule[1].trim().replace(/\s+/g, ' ').split(/\s*,\s*/), size, reason: lines[line - 1].match(/small-ok:\s*(.+?)\s*\*\//)?.[1] ?? null });
    }
  }
  return found;
}

const sheets = cssFiles('src').filter(file => !ELSEWHERE.some(pattern => pattern.test(file)));
const readable = read('src/settings/readable.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** The selectors readable.css gives a font size to (the items of its `& :is(…)` lists). */
function lifted(): Set<string> {
  const out = new Set<string>();
  for (const rule of readable.matchAll(/& :is\(([^{}]*)\)\s*\{[^{}]*font-size:\s*(\d+)px[^{}]*\}/g)) if (Number(rule[2]) >= FLOOR) for (const item of rule[1].split(',')) out.add(item.trim());
  return out;
}

test('the guard sees the ways a size can be small', () => {
  const css = '.a { font-size: 9px; }\n.b { font: 11px/1.4 sans-serif; }\n.c { font-size: .85em; }\n.d { font-size: 12px; }\n.g { font-size: var(--tiny); }\n.e { font-size: 10px; /* small-ok: a reason */ }\n/* .f { font-size: 8px } */';
  assert.deepEqual(smallType('x.css', css).map(s => [s.selectors[0], s.reason]), [['.a', null], ['.b', null], ['.c', null], ['.g', null], ['.e', 'a reason']]);
});

test('the settings pages have no type below 12px without a reason on its line', () => {
  assert.ok(sheets.includes('src/settings/style.css') && sheets.includes('src/cards/character-cards.css') && sheets.length > 15, sheets.join(' '));
  const bare = sheets.flatMap(file => smallType(file, read(file))).filter(small => !small.reason);
  assert.deepEqual(bare.map(s => `${s.file}:${s.line} ${s.selectors.join(', ')} (${s.size}px)`), []);
});

test('a sheet left out above may still not set a settings element small (narrow-window rules once did, in home.css)', () => {
  const named = /\.settings-section|\.content-card|\.camera-section|#character-cards|#tab-(memory|characters|appearance|providers|agent|privacy)\b/;
  const bare = cssFiles('src').filter(file => !sheets.includes(file)).flatMap(file => smallType(file, read(file))).filter(small => !small.reason && small.selectors.some(selector => named.test(selector)));
  assert.deepEqual(bare.map(s => `${s.file}:${s.line} ${s.selectors.join(', ')} (${s.size}px)`), []);
});

test('a size that stays for the small window or the chat is lifted on the settings pages', () => {
  const names = lifted();
  const missing = sheets.flatMap(file => smallType(file, read(file))).filter(small => small.reason === LIFTED)
    .flatMap(small => small.selectors.filter(selector => !names.has(selector)).map(selector => `${small.file}:${small.line} ${selector}`));
  assert.deepEqual(missing, []);
});

test('readable.css reaches the settings pages only, and is loaded', () => {
  const scope = '#tab-memory, #tab-characters, #tab-appearance, #tab-providers, #tab-agent, #tab-privacy';
  const top: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < readable.length; i++) {
    if (readable[i] === '{' && depth++ === 0) top.push(readable.slice(start, i).trim());
    if (readable[i] === '}' && --depth === 0) start = i + 1;
  }
  // the small window draws its own #user-profile-panel: the panel is only ever named through a body that is not that window
  assert.deepEqual(top, [`:is(${scope}, :where(body:not(.pet-mode)) #user-profile-panel)`, // no-pet-ok: the existing class of the companion window
    `:where(${scope}, body:not(.pet-mode) #user-profile-panel) input:where([type="range"], [type="checkbox"], [type="radio"])`]); // no-pet-ok: the existing class of the companion window
  assert.doesNotMatch(readable, /#tab-(home|chat|assistant)\b/);
  assert.equal(smallType('readable.css', readable).length, 0);
  assert.match(read('src/settings/layout.ts'), /import "\.\/readable\.css"/);
});
