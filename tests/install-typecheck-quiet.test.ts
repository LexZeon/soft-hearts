// Fix 2 of the 0.2.1 install fixes (docs/claude/2026-11-26-install-small-fixes.md): the type check in setup.ps1 does not leave pnpm's "tsc" line
// on stderr (a red NativeCommandError for a wrapper that captures stderr in Windows PowerShell 5.1). Runs in Windows PowerShell with a stand-in pnpm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SETUP = path.join(ROOT, 'scripts', 'setup.ps1');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const skipPs = process.platform !== 'win32' || !existsSync(POWERSHELL);

// ---------------------------------------------------------------- 2. no red line from the type check

/** A stand-in for the pnpm CLI: like pnpm it writes the script banner to stderr unless --silent is given, runs the "script", exits FAKE_EXIT. */
const FAKE_PNPM = `const args = process.argv.slice(2);
if (!args.includes('--silent')) process.stderr.write('$ tsc --noEmit\\n');
process.stdout.write('compiler output\\n');
process.exitCode = Number(process.env.FAKE_EXIT || 0);
`;

function runTypecheck(exit: number): { status: number | null; stdout: string; stderr: string } {
  const text = readFileSync(SETUP, 'latin1');
  const start = text.indexOf('function Invoke-Pnpm'), end = text.indexOf('# The existing desktop:update path');
  assert.ok(start >= 0 && end > start, 'the pnpm helpers of setup.ps1');
  const folder = mkdtempSync(path.join(tmpdir(), 'sh-typecheck-'));
  try {
    const cli = path.join(folder, 'pnpm.cjs');
    writeFileSync(cli, FAKE_PNPM);
    const script = path.join(folder, 'driver.ps1');
    // The same shape as the install: strict mode, errors stop, the type check inside a try that only warns.
    writeFileSync(script, `$ErrorActionPreference = 'Stop'\r\nSet-StrictMode -Version Latest\r\n${text.slice(start, end)}\r\n` +
      '$script:node = [pscustomobject]@{ Path = $env:SH_NODE; Pnpm = $env:SH_CLI; Npm = $null }\r\n$script:pnpmVersion = \'11.25.0\'\r\n' +
      "try { Invoke-SetupTypecheck; Write-Output 'RESULT=ok' } catch { Write-Output ('RESULT=failed: ' + $_.Exception.Message) }\r\n");
    const run = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      env: { ...process.env, FAKE_EXIT: String(exit), SH_NODE: process.execPath, SH_CLI: cli }, encoding: 'utf8', windowsHide: true, timeout: 180_000 });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

test('the install\'s type check leaves nothing on stderr (no red NativeCommandError for a wrapper in Windows PowerShell 5.1)', { skip: skipPs }, () => {
  const ok = runTypecheck(0);
  assert.equal(ok.stderr, '', 'stderr stays empty: that is what a capturing wrapper turns red');
  assert.match(ok.stdout, /compiler output/);
  assert.match(ok.stdout, /^RESULT=ok$/m);
});

test('a real type-check failure still stops with its message and exit code, and the compiler output is still shown', { skip: skipPs }, () => {
  const bad = runTypecheck(7);
  assert.equal(bad.stderr, '');
  assert.match(bad.stdout, /compiler output/);
  assert.match(bad.stdout, /^RESULT=failed: pnpm --silent run typecheck failed \(exit 7\)\.$/m);
});

test('setup.ps1 runs the type check only through Invoke-SetupTypecheck, which passes --silent', () => {
  const text = readFileSync(SETUP, 'latin1');
  assert.match(text, /function Invoke-SetupTypecheck \{\s*Invoke-Pnpm -Arguments @\('--silent', 'run', 'typecheck'\)\s*\}/);
  assert.match(text, /try \{ Invoke-SetupTypecheck \}/);
  assert.ok(!/Invoke-Pnpm -Arguments @\('run', 'typecheck'\)/.test(text), 'no second, noisy type check');
});
