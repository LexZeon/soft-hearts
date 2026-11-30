/**
 * A Windows .cmd program (how a command-line agent such as DeepSeek Harness is installed) is started through `cmd.exe /d /s /c`
 * with windowsVerbatimArguments, or cmd.exe sees a re-quoted line ("系统找不到指定的路径"). The off-main launch must hand that option to
 * the worker thread (I-246, 2026-11-28 acceptance: it dropped it). Real .cmd, real cmd.exe, real worker; Windows only.
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ClaudeLaunchOptions } from '../electron/brain/claude-launch';
import { OffMainClaudeLauncher } from '../electron/brain/claude-launch/off-main';
import { commandShellLine } from '../electron/safety/agent-channel/agent-runner';

test('a .cmd in a folder with a space starts through cmd.exe off the main thread and receives its arguments', { skip: process.platform !== 'win32' }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sh-verbatim-'));
  const launcher = new OffMainClaudeLauncher();
  try {
    const dir = path.join(root, 'Program Files', 'tool');
    await mkdir(dir, { recursive: true });
    const program = path.join(dir, 'stub.cmd');
    await writeFile(program, '@echo off\r\necho got:%1:%2\r\n');
    const line = commandShellLine(program, ['--version', 'plain']);
    assert.ok(line, 'the line is plain enough for cmd.exe');
    const options: ClaudeLaunchOptions = { cwd: root, shell: false, windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env };
    const child = launcher.launch(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], options);
    let out = '', err = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    const code = await new Promise<number | null>(resolve => child.once('close', resolve));
    assert.equal(code, 0, err);
    assert.match(out, /got:--version:plain/);
  } finally {
    await launcher.close();
    await rm(root, { recursive: true, force: true });
  }
});
