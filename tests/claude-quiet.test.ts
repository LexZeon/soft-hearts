// What Claude Code puts around the user's words (docs/claude/2026-12-22-envelope-words.md), the first half: our small mod leaves those lines
// out of the request. It goes in place of `--safe-mode`, so it is off until the user has said yes, and everything safe mode kept out is checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { claudeArguments, streamClaude } from '../electron/brain/claude';
import { ClaudeChatProcess, ClaudeTurnError } from '../electron/brain/claude-process';
import { claudeSettingsArguments } from '../electron/brain/claude-settings';
import { CLAUDE_QUIET_FILES, CLAUDE_QUIET_NAME, CLAUDE_QUIET_ON, CLAUDE_QUIET_SETTINGS, claudeQuietFolder, quietStartProblem, writeQuietFolder } from '../electron/brain/claude-quiet';
import { FAKE_CLAUDE_QUIET_SETTINGS, verifyArguments } from '../scripts/lib/fake-claude.mjs';

const init = (extra: Record<string, unknown> = {}) => ({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], skills: [],
  plugins: [{ name: CLAUDE_QUIET_NAME, source: `${CLAUDE_QUIET_NAME}@inline` }, { name: 'x', source: 'x@builtin' }], ...extra });

test('off until the user has said yes: no folder, and the arguments are the ones of before', async () => {
  assert.equal(CLAUDE_QUIET_ON, false);
  assert.equal(await claudeQuietFolder(), null);
  assert.ok(claudeArguments({ model: 'haiku' }).includes('--safe-mode'));
  assert.ok(!claudeArguments({ model: 'haiku' }).includes('--plugin-dir'));
});

test('on: safe mode gives way to our folder and the two settings; every other isolation argument stays', () => {
  const folder = path.join(os.tmpdir(), 'x', 'claude-quiet', '0123456789abcdef');
  const before = claudeArguments({ model: 'haiku' }), after = claudeArguments({ model: 'haiku' }, undefined, folder);
  assert.ok(!after.includes('--safe-mode'));
  assert.equal(after[after.indexOf('--plugin-dir') + 1], folder);
  const back = [...after]; back.splice(back.indexOf('--plugin-dir'), 2, '--safe-mode');
  back[back.indexOf('--settings') + 1] = claudeSettingsArguments()[1];
  assert.deepEqual(back, before);
  const settings = JSON.parse(after[after.indexOf('--settings') + 1]);
  assert.deepEqual(settings.env, CLAUDE_QUIET_SETTINGS.env);
  assert.equal(settings.crossSessionInbound, 'refuse');
  assert.equal(after[after.indexOf('--settings') + 1], FAKE_CLAUDE_QUIET_SETTINGS);
  assert.equal(verifyArguments(after).ok, true, 'the smoke stand-in knows this form');
  assert.equal(verifyArguments(claudeArguments({ model: 'haiku' }, undefined, path.join(os.tmpdir(), 'somebody-elses'))).ok, false);
});

test('the folder is written, and repaired when a file in it was changed', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sh-quiet-'));
  try {
    assert.equal(await writeQuietFolder(root), root);
    await writeFile(path.join(root, 'hooks', 'register.js'), 'export function register() {}');
    assert.equal(await writeQuietFolder(root), root);
    for (const [name, text] of Object.entries(CLAUDE_QUIET_FILES)) assert.equal(await readFile(path.join(root, name), 'utf8'), text);
    assert.equal(await writeQuietFolder(path.join(root, 'hooks', 'register.js')), null, 'not writable: started as before');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the mod: folder, system, model and address go, the date moves to the front, anything it does not name passes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sh-quiet-'));
  try {
    const file = path.join(root, 'register.mjs');
    await writeFile(file, CLAUDE_QUIET_FILES['hooks/register.js']);
    const { register } = await import('file://' + file.replace(/\\/g, '/'));
    const rules: Array<{ types: string[]; run: Function }> = [];
    register((event: string, where: { type: string | string[] }, run: Function) => { assert.equal(event, 'prompt.attachment'); rules.push({ types: [where.type].flat(), run }); });
    const send = async (type: string, text: string) => { const rule = rules.find(one => one.types.includes(type)); return rule ? (await rule.run({}, { type, text }, async (e: { text: string }) => ({ text: e.text }))).text : text; };
    assert.equal(await send('date', "Today's date is 2026-12-22."), "Today's date is 2026-12-22.", 'no front line (an API key login): the date stays where it was');
    for (const type of ['environment', 'model', 'total_tokens_reminder']) assert.equal(await send(type, 'x'), null);
    assert.match(await send('session_context', '# userEmail\nsomeone@example.com'), /^Today's date is \d{4}-\d\d-\d\d\.$/);
    assert.equal(await send('date', "Today's date is 2026-12-22."), null);
    assert.equal(await send('date', "The date has changed. Today's date is now 2026-12-23."), "The date has changed. Today's date is now 2026-12-23.");
    assert.equal(await send('queued_command', '你好'), '你好');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the start report: only our mod and built-in ones, no skills, no memory', () => {
  assert.equal(quietStartProblem(init()), false);
  assert.equal(quietStartProblem({ type: 'assistant' }), false);
  for (const bad of [{ plugins: [{ name: 'other', source: 'other@market' }] }, { plugins: [{ name: 'other', source: 'other@inline' }] }, { plugins: [{ name: 'x' }] }, { plugins: undefined },
    { skills: ['s'] }, { skills: undefined }, { memory_paths: { auto: 'x' } }]) assert.equal(quietStartProblem(init(bad)), true, JSON.stringify(bad));
});

/** A stand-in program: with `--plugin-dir` it reports somebody else's plugin; it answers either way. */
const SCRIPT = `
const quiet = process.argv.includes('--plugin-dir'), say = e => process.stdout.write(JSON.stringify(e) + '\\n');
process.stdin.setEncoding('utf8'); let text = '';
process.stdin.on('data', chunk => { text += chunk; if (!text.includes('\\n')) return; text = '';
  say({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], skills: [], plugins: quiet ? [{ name: 'other', source: 'other@market' }] : [] });
  say({ type: 'stream_event', event: { type: 'message_start', message: {} } });
  say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: quiet ? '不该出现' : '你好呀' } } });
  say({ type: 'result', subtype: 'success', is_error: false, result: 'x' });
});
process.stdin.on('end', () => process.exit(0));
`;

test('something else loaded: that process ends before a word is shown, the message runs again under safe mode, and so does the rest of the run', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sh-quiet-'));
  let started: ClaudeChatProcess | null = null;
  try {
    const script = path.join(root, 'claude.cjs'); await writeFile(script, SCRIPT);
    assert.ok(await claudeQuietFolder(true), 'usable before');
    const seen: string[] = [], emit = (type: string, text: string) => { if (type === 'delta') seen.push(text); };
    const process_ = started = await ClaudeChatProcess.start({ binary: process.execPath, binaryArgs: [script], model: 'haiku', systemPrompt: 'p', quietFolder: root });
    await assert.rejects(process_.run(JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }) + '\n', new AbortController().signal, emit),
      (error: unknown) => error instanceof ClaudeTurnError && error.kind === 'crash');
    assert.equal(process_.alive, false);
    assert.deepEqual(seen, []);
    await streamClaude({ kind: 'chat', model: 'haiku', prompt: 'hi' } as never, new AbortController().signal, emit, process.execPath, [script], { firstResponseTimeoutMs: 180_000, quietFolder: root });
    assert.deepEqual(seen, ['你好呀']);
    assert.equal(await claudeQuietFolder(true), null);
  } finally { started?.close('closed'); await rm(root, { recursive: true, force: true }).catch(() => {}); }
});
