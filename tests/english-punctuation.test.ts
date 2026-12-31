// The English interface has English punctuation: what src/ joins with a looked-up mark has an English one, and no English value of a
// mark or of a joined line keeps a Chinese one (2026-12-23 trial: 「Mood and reactions」 showed 「…：…。」). The literals that are not
// looked up at all are caught by scripts/dev/hardcoded-zh-check.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { sourceFiles } from './helpers/source-files';

const MARKS = /[：。，；？！、（）「」《》【】]/;

test('every line of marks and holes the window looks up reads with English marks in English', () => {
  const keys = new Set<string>();
  for (const file of sourceFiles('src').filter(name => name.endsWith('.ts')))
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/\b(?:uiText|tr)\('((?:[^'\\\n]|\\.)*)'/g))
      if (MARKS.test(match[1]!) && !/[㐀-鿿]/.test(match[1]!)) keys.add(match[1]!);
  assert.ok(keys.has('{0}：{1}。') && keys.has('、'), [...keys].join(' '));
  setUiLanguage('en');
  try { assert.deepEqual([...keys].filter(key => MARKS.test(t(key))), []); } finally { setUiLanguage('zh-CN'); }
});

test('a written English sentence has no Chinese mark in it, wherever its words live (a dictionary, or a panel that brings its own)', () => {
  const wrong: string[] = [];
  const files = sourceFiles('src', 'electron', 'shared').filter(name => name.endsWith('.ts'));
  assert.ok(files.length > 100);
  for (const file of files) {
    const visit = (node: ts.Node): void => {
      // Several English words in a row, and hardly any Chinese (a Chinese sentence may name an English title): an English sentence.
      if (ts.isStringLiteralLike(node) && MARKS.test(node.text) && /[A-Za-z]{3,} [A-Za-z]{2,} [a-z]{2,}/.test(node.text) && (node.text.match(/[㐀-鿿]/g) ?? []).length < 6)
        wrong.push(`${file}: ${node.text.slice(0, 80)}`);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
  }
  assert.deepEqual(wrong, []);
});
