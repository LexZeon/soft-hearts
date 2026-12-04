// I-246 third batch (gem met it first, 2026-11-28): the small-call socket builds its table of blocks when first asked, never while its
// module loads. An edition's block, plugged in through electron/brain/edition-blocks.ts, imports brain modules that come back to the
// small-call socket; built at import, the table read edition-blocks.ts while it was still loading and the app failed to start. Here a
// stand-in edition-blocks (resolved in place of the real one for this child process only) closes exactly that loop: it imports the
// small-call socket before it declares its own blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

test('an edition block that loops back to the small-call socket while edition-blocks.ts loads: the app still starts', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-small-call-loop-'));
  try {
    const socket = pathToFileURL(path.join(ROOT, 'electron', 'brain', 'small-call', 'index.ts')).href;
    const blocks = path.join(dir, 'edition-blocks-loop.mjs');
    writeFileSync(blocks, [
      `import { pluggedSmallCalls } from ${JSON.stringify(socket)};`,
      'export const EDITION_CHAT_BLOCKS = Object.freeze([]);',
      'export const EDITION_SMALL_CALL_BLOCKS = Object.freeze([]);',
      'export const EDITION_AGENT_PROGRAMS = Object.freeze([]);',
      // The Claude Code block is built in on every edition; asking for it by name keeps the test the same on an edition branch (whose
      // own blocks this stand-in leaves out).
      "export const probe = () => pluggedSmallCalls({ slots: { smallCalls: 'claude-code' } }).agent;",
      '',
    ].join('\n'));
    const hooks = path.join(dir, 'hooks.mjs');
    writeFileSync(hooks, `export async function resolve(specifier, context, next) {
  if (/^\\.\\.\\/edition-blocks(?:\\.ts)?$/.test(specifier) && /[\\\\/]electron[\\\\/]brain[\\\\/]/.test(decodeURIComponent(context.parentURL ?? ''))) return { url: ${JSON.stringify(pathToFileURL(blocks).href)}, shortCircuit: true };
  return next(specifier, context);
}\n`);
    const register = path.join(dir, 'register.mjs');
    writeFileSync(register, `import { register } from 'node:module';\nregister(${JSON.stringify(pathToFileURL(hooks).href)});\n`);
    const entry = path.join(dir, 'entry.mjs');
    writeFileSync(entry, `const { probe } = await import(${JSON.stringify(pathToFileURL(blocks).href)});\nconsole.log('agent:' + probe());\n`);
    const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(ROOT, 'node_modules', 'tsx', 'dist', 'esm', 'index.mjs')).href, '--import', pathToFileURL(register).href, entry],
      { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /agent:claude-code/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
