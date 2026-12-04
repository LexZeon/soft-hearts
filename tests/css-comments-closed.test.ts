/**
 * Every stylesheet's comments open and close in pairs. A comment written inside another one ("/* a /* b *\/ c *\/") closes at the
 * first "*\/", so the rest of the outer comment becomes part of the next selector and the browser drops that whole rule silently
 * (I-258: a marker comment pasted inside an existing comment made the small window's call-button rule vanish).
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

/** What is left of a stylesheet's comment marks once every comment is taken out (empty when they all pair up). */
export function strayCommentMarks(css: string): string[] {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\/\*|\*\//g) ?? [];
}

test('a comment opened inside another comment is caught', () => {
  assert.deepEqual(strayCommentMarks('/* a /* b */ c */ .x { color: red; }'), ['*/']);
  assert.deepEqual(strayCommentMarks('/* a */ /* b */ .x { color: red; }'), []);
});

test('every stylesheet under src closes its comments in pairs', () => {
  const files = cssFiles(path.join(root, 'src'));
  assert.ok(files.length > 0, 'the stylesheets were found');
  const broken = files.filter(file => strayCommentMarks(readFileSync(file, 'utf8')).length > 0).map(file => path.relative(root, file));
  assert.deepEqual(broken, [], 'a comment inside another comment ends early and swallows the next rule');
});
