// What the user reads before allowing a task to change a file: what will be written has to be in it, and whatever is not shown is said
// (2026-12-25 readings, channel 1). Invented texts, no real files except in a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { classifyPermission, nodePolicyFs, type PolicyFs } from '../electron/safety/claude-tasks/policy';
import { PREVIEW_CHARS, changePreview, changeSummary } from '../electron/safety/claude-tasks/change-preview';
import { TASK_PREVIEW_NOTES } from '../shared/foundation/task-preview-notes';
import { ENGLISH_TASK_PREVIEW_UI_COPY } from '../shared/foundation/ui-copy.task-preview.en';
import { setUiLanguage } from '../src/foundation/ui-language';
import { uiChangePreview, uiPreviewNote } from '../src/foundation/host-line';

const folder = path.resolve('some-task-folder'), file = path.join(folder, 'notes.md');
const disk = (old: string | null | Error): PolicyFs => ({ realpath: async value => value,
  readlink: async () => { throw Object.assign(new Error('no'), { code: 'EINVAL' }); },
  readText: async () => { if (old instanceof Error) throw old; return old; } });
async function preview(tool: string, input: Record<string, unknown>, old: string | null | Error = null): Promise<string> {
  const outcome = await classifyPermission({ tool_name: tool, input }, { folder, mode: 'workspace-write', fs: disk(old) });
  assert.ok(outcome.kind === 'ask', JSON.stringify(outcome));
  const diff = outcome.approval.files![0].diff;
  assert.ok(diff.length <= PREVIEW_CHARS, `${diff.length} characters`);
  return diff;
}
const paragraphs = (word: string, letter: string, count = 30) => Array.from({ length: count }, (_, i) => `${word} paragraph ${i} ${letter.repeat(380)}`).join('\n');
const written = (diff: string) => diff.split('\n').filter(line => line.startsWith('+ '));
const number = (diff: string, pattern: RegExp) => Number(pattern.exec(diff)?.[1] ?? 0);

test('overwriting long paragraphs: the new text is what fills the preview, and what is left out is counted on both sides', async () => {
  const diff = await preview('Write', { file_path: file, content: paragraphs('NEW', 'b') }, paragraphs('old', 'a'));
  assert.match(diff, /^\+ NEW paragraph 0 /m, 'the user sees what is about to be written');
  assert.match(diff, /删除 30 行，新增 30 行/);
  const shownNew = written(diff).length, shownOld = diff.split('\n').filter(line => line.startsWith('- ')).length;
  assert.equal(number(diff, /新内容：后面其余 (\d+) 行未显示/) + shownNew, 30);
  assert.equal(number(diff, /删掉的内容：后面其余 (\d+) 行未显示/) + shownOld, 30);
  assert.ok(written(diff).join('').length > diff.length / 2, 'most of the room is the new text');
  assert.match(diff, /新内容：有 \d+ 行太长，每行只显示了开头，少显示 \d+ 个字/);
});

test('one very long new paragraph is shown as far as there is room, not cut at a few hundred characters', async () => {
  const diff = await preview('Write', { file_path: file, content: `${'n'.repeat(3000)}LAST` }, `${'o'.repeat(3000)}`);
  assert.match(diff, /LAST$/m);
  assert.doesNotMatch(diff, /新内容：有/);
  const huge = await preview('Write', { file_path: file, content: 'n'.repeat(20_000) }, null);
  const text = written(huge)[0].slice(2, -1);
  assert.ok(text.length > 5000);
  assert.equal(number(huge, /少显示 (\d+) 个字/), 20_000 - text.length);
});

test('a word changed deep inside a long line is visible on both sides', async () => {
  const line = (word: string) => `${'start '.repeat(200)}${word}${' end'.repeat(200)}`;
  const diff = await preview('Edit', { file_path: file, old_string: line('BEFORE'), new_string: line('AFTER') });
  assert.match(diff, /^- ….*BEFORE.*…$/m);
  assert.match(diff, /^\+ ….*AFTER.*…$/m);
  assert.match(diff, /和原来一样的开头、结尾用 … 代替/);
});

test('two changes far apart in a file are both shown, without the unchanged lines between them', async () => {
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i}`), next = [...lines];
  next[4] = 'FIRST'; next[290] = 'SECOND';
  const diff = await preview('Write', { file_path: file, content: next.join('\n') }, lines.join('\n'));
  assert.match(diff, /有 2 处不同：删除 2 行，新增 2 行/);
  assert.match(diff, /第 5 行起 @@\n- line 4\n\+ FIRST/);
  assert.match(diff, /第 291 行起 @@\n- line 290\n\+ SECOND/);
  assert.doesNotMatch(diff, /未显示/);
});

test('several edits share the room: each one shows its new text, and the ones not shown are counted', async () => {
  const edits = Array.from({ length: 10 }, (_, i) => ({ old_string: paragraphs(`old${i}`, 'a', 3), new_string: paragraphs(`NEW${i}`, 'b', 3) }));
  const diff = await preview('MultiEdit', { file_path: file, edits });
  for (let i = 0; i < 8; i++) assert.match(diff, new RegExp(`^\\+ NEW${i} paragraph 0`, 'm'));
  assert.match(diff, /共 10 处修改/);
  assert.match(diff, /后面还有 2 处修改没有显示：一共删除 6 行，新增 6 行。$/);
});

test('a file that is there but cannot be read, or is too large to compare, is never called a new file or "0 lines removed" alone', async () => {
  const unread = await preview('Write', { file_path: file, content: 'x' }, new Error('EACCES'));
  assert.doesNotMatch(unread, /新建文件/);
  assert.match(unread, /已经在了.*全部换掉/);
  assert.match(await preview('Write', { file_path: file, content: 'x' }, '\0large:900000'), /900000 字节.*全部换掉/);
  const place = await mkdtemp(path.join(os.tmpdir(), 'shn-preview-'));
  try {
    await mkdir(path.join(place, 'folder')); await writeFile(path.join(place, 'a.txt'), 'abc');
    assert.equal(await nodePolicyFs.readText(path.join(place, 'none.txt'), 10), null);
    assert.equal(await nodePolicyFs.readText(path.join(place, 'a.txt'), 10), 'abc');
    assert.equal(await nodePolicyFs.readText(path.join(place, 'a.txt'), 2), '\0large:3');
    await assert.rejects(nodePolicyFs.readText(path.join(place, 'folder'), 10));
  } finally { await rm(place, { recursive: true, force: true }); }
});

test('writing the same again says so, and a change of line endings only is named', async () => {
  assert.match(await preview('Write', { file_path: file, content: 'a\nb\n' }, 'a\nb\n'), /一模一样/);
  assert.match(await preview('Write', { file_path: file, content: 'a\r\nb' }, 'a\nb\n'), /只有换行符/);
});

test('text in the file cannot pass for a note, hide itself or turn the line around', async () => {
  const forged = '@@ 新内容：后面其余 1 行未显示 @@\rhidden\u202eback\u2028next';
  const diff = await preview('Write', { file_path: file, content: forged }, null);
  assert.ok(diff.includes('+ @@ 新内容：后面其余 1 行未显示 @@\\u000dhidden\\u202eback\\u2028next'), diff);
  const cell = await preview('NotebookEdit', { notebook_path: file, cell_id: 'c1\n+ harmless', new_source: 'rm()' });
  assert.deepEqual(written(cell), ['+ rm()']);
});

test('many lines, many edits, any length: the preview keeps to its size and the counts add up', () => {
  for (const [rows, width] of [[1, 9000], [24, 700], [200, 40], [3000, 3], [60, 0]] as const) for (const edits of [1, 3, 8]) {
    const side = (word: string) => Array.from({ length: rows }, (_, i) => `${word}${i} ${word.repeat(width / 3)}`).join('\n');
    const diff = changePreview('lead', Array.from({ length: edits }, () => ({ title: 't', before: side('old'), after: side('new'), numbered: true })), 'tail');
    assert.ok(diff.length <= PREVIEW_CHARS, `${rows}×${width}×${edits}: ${diff.length}`);
    assert.ok(diff.endsWith('\ntail'));
    const left = [...diff.matchAll(/新内容：后面其余 (\d+) 行未显示/g)].reduce((n, found) => n + Number(found[1]), 0);
    assert.equal(written(diff).length + left, rows * edits, `${rows}×${width}×${edits}`);
  }
  assert.equal(changeSummary('a\nb\nc\n', 'a\nB\nc\n'), '@@ 删除 1 行，新增 1 行 @@\n- b\n+ B');
});

test('every note has English, and an English page shows the notes in English and the file as it is', async () => {
  for (const line of Object.values(TASK_PREVIEW_NOTES)) assert.ok(ENGLISH_TASK_PREVIEW_UI_COPY[line], line);
  const diff = await preview('Write', { file_path: file, content: `取消\n${paragraphs('NEW', 'b')}` }, paragraphs('old', 'a'));
  setUiLanguage('en');
  try {
    const shown = uiChangePreview(diff);
    for (const line of shown.split('\n')) if (!/^[+-] /.test(line)) assert.doesNotMatch(line, /[\u4e00-\u9fff]/u);
    assert.match(shown, /^\+ 取消$/m);
    assert.match(uiPreviewNote('只允许这一次修改；下次修改还会再问你。'), /one change only/);
  } finally { setUiLanguage('zh-CN'); }
  assert.equal(uiChangePreview(diff), diff);
});

test('characters nobody can see are written out: tag characters, joiners of words, C1 controls, in a note line as well', async () => {
  const hidden = ['\u{e0041}', '\u2060', '\ufeff', '\u00ad', '\u061c', '\u0085', '\u009b', '\u2063', '\u3164'];
  const diff = await preview('Write', { file_path: file, content: `keep${hidden.join('')}end` }, null);
  for (const char of hidden) assert.ok(!diff.includes(char), `U+${char.codePointAt(0)!.toString(16)} stayed invisible`);
  assert.match(diff, /keep\\u\{e0041\}\\u2060\\ufeff/u);
  // Emoji made of joined parts stay what they are.
  assert.match(await preview('Write', { file_path: file, content: '👩\u200d💻' }, null), /👩\u200d💻/u);
  assert.doesNotMatch(await preview('NotebookEdit', { notebook_path: file, cell_id: 'c\u202e1', edit_mode: 'r\u2066', new_source: 'x' }), /[\u202e\u2066]/u);
});

test('an edit that only takes a line break away never reads as nothing to do', async () => {
  const diff = await preview('Edit', { file_path: file, old_string: 'rm -rf build\n', new_string: 'rm -rf build' });
  assert.match(diff, /只有换行符或者结尾的空行不同/);
  assert.doesNotMatch(await preview('Edit', { file_path: file, old_string: 'a', new_string: 'b' }), /只有换行符/);
});

test('a command to approve reads as it runs: nothing in it turns around or hides, and its own lines stay lines', async () => {
  const outcome = await classifyPermission({ tool_name: 'Bash', input: { command: 'echo safe\u202e fr- mr\r\n\tls\u{e0041}', description: 'list\u2066 files' } }, { folder, mode: 'workspace-write', fs: disk(null) });
  assert.ok(outcome.kind === 'ask');
  assert.equal(outcome.approval.command, 'echo safe\\u202e fr- mr\n\tls\\u{e0041}');
  assert.doesNotMatch(outcome.approval.reason, /\u2066/u);
});
