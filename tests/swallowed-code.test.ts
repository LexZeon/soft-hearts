import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
// @ts-expect-error -- a build script without declarations
import { repoFiles } from '../scripts/dev/repo-files.mjs';

/**
 * A `// comment` put in the middle of a line takes the rest of that line with it. The arguments after it are gone, nothing complains when they
 * were optional, and it reads as if they were still there: for five weeks the other window was not told that she was eating (src/wiring/voice-wiring.ts).
 */
const CODE = /\w+: (\([^)]*\)|\w+) =>|=> .*[,;{]\s*$|\w+\([^)]*\)[;,]\s*$|\b(const|let|return) .*[;{]\s*$/;

/** Comments behind code on their own line whose words are themselves code. */
export function swallowed(text: string): string[] {
  if (!text.split('\n').some(line => { const at = line.indexOf('//'); return at > 0 && CODE.test(line.slice(at)); })) return [];
  const ast = ts.createSourceFile('a.ts', text, ts.ScriptTarget.Latest, true), found = new Map<number, string>();
  const look = (ranges: ts.CommentRange[] | undefined) => {
    for (const { kind, pos, end } of ranges ?? []) {
      if (kind !== ts.SyntaxKind.SingleLineCommentTrivia || !text.slice(text.lastIndexOf('\n', pos) + 1, pos).trim()) continue;
      if (CODE.test(text.slice(pos, end))) found.set(pos, `${ast.getLineAndCharacterOfPosition(pos).line + 1}: ${text.slice(pos, end)}`);
    }
  };
  const visit = (node: ts.Node): void => { look(ts.getTrailingCommentRanges(text, node.pos)); look(ts.getTrailingCommentRanges(text, node.end)); ts.forEachChild(node, visit); };
  visit(ast);
  return [...found.values()];
}

test('no comment in the middle of a line has swallowed the code after it', () => {
  const root = path.resolve(import.meta.dirname, '..');
  assert.equal(swallowed("make({ a: [1], // why it waits b: message => send(message), c: () => on,\n  d: 1 });").length, 1, 'the check itself sees one');
  assert.deepEqual(swallowed("make({ a: [1], // why it waits\n  b: message => send(message) });\nconst link = 'https://a.b/c: x => y,';"), []);
  const files = repoFiles(root, ['src', 'electron', 'shared']).filter((file: string) => file.endsWith('.ts'));
  assert.ok(files.length > 1_000, `only ${files.length} files were read`);
  assert.deepEqual(files.flatMap((file: string) => swallowed(readFileSync(path.resolve(root, file), 'utf8')).map(line => `${file}:${line}`)), []);
});
