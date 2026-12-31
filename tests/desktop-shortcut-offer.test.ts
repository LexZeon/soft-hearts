// The desktop shortcut offer after a manual install's first start (docs/claude/2026-11-26-install-small-fixes.md, fix 3):
// scripts/desktop-shortcut-offer.ps1, called by start-soft-hearts.cmd once setup succeeded. Every test uses a throw-away "unpacked project"
// and a throw-away desktop folder (-DesktopFolder); the real desktop and the real .local are never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SOURCE_SHORTCUT_NAME } from '../scripts/lib/app-identity.mjs';

import { EDITION } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';
/** I-246 step 4: the product's names come from the edition file (scripts/dev/edition-literals.mjs). */
const PRODUCT = EDITION.product;
const ROOT = path.resolve(import.meta.dirname, '..');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const skipPs = process.platform !== 'win32' || !existsSync(POWERSHELL);
const windowsOnly = { skip: process.platform !== 'win32' && 'Windows only: the desktop shortcut is a Windows .lnk made by PowerShell' };
const OFFER = path.join(ROOT, 'scripts', 'desktop-shortcut-offer.ps1');
const CMD = path.join(ROOT, 'start-soft-hearts.cmd');

/** A throw-away unpacked project (the two scripts and a stand-in launcher) beside a throw-away desktop. */
function withProject(body: (project: string, desktop: string) => void) {
  const outer = mkdtempSync(path.join(tmpdir(), 'sh offer '));
  const project = path.join(outer, 'project'), desktop = path.join(outer, 'Desktop');
  mkdirSync(path.join(project, 'scripts'), { recursive: true });
  mkdirSync(desktop);
  copyFileSync(path.join(ROOT, 'scripts', 'desktop-shortcut.ps1'), path.join(project, 'scripts', 'desktop-shortcut.ps1'));
  copyFileSync(OFFER, path.join(project, 'scripts', 'desktop-shortcut-offer.ps1'));
  writeFileSync(path.join(project, 'start-soft-hearts.cmd'), '@echo off\r\n');
  try { body(project, desktop); } finally { rmSync(outer, { recursive: true, force: true }); }
}
const offerArgs = (project: string, desktop: string, language: string) =>
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(project, 'scripts', 'desktop-shortcut-offer.ps1'), '-DesktopFolder', desktop, '-Language', language];
const offer = (project: string, desktop: string, input: string, language = 'en') =>
  spawnSync(POWERSHELL, offerArgs(project, desktop, language), { env: { ...process.env, SH_ROOT: project }, input, encoding: 'utf8', windowsHide: true, timeout: 180_000 });
const state = (project: string) => path.join(project, '.local', 'desktop-shortcut-offer.txt');

test('Enter makes the shortcut, says where it went, and is not asked again', { skip: windowsOnly.skip || skipUnlessClaudeEdition() }, () => {
  withProject((project, desktop) => {
    const first = offer(project, desktop, '\r\n');
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout, new RegExp(`Put a "${PRODUCT.name}" shortcut on your desktop.*\\[Y/n\\]`, 's'));
    assert.ok(existsSync(path.join(desktop, SOURCE_SHORTCUT_NAME)), 'the shortcut exists');
    assert.ok(first.stdout.includes('The shortcut is on your desktop: ' + desktop), first.stdout);
    assert.match(readFileSync(state(project), 'utf8'), /created/);
    rmSync(path.join(desktop, SOURCE_SHORTCUT_NAME));
    const second = offer(project, desktop, '\r\n');
    assert.equal(second.stdout.trim(), '', 'no question on a later start');
    assert.ok(!existsSync(path.join(desktop, SOURCE_SHORTCUT_NAME)), 'and nothing is re-made after the user deleted it');
  });
});

test('"n" makes nothing and is remembered in the folder\'s .local; "y" also works', { skip: skipPs || skipUnlessClaudeEdition() }, () => {
  withProject((project, desktop) => {
    const no = offer(project, desktop, 'n\r\n');
    assert.equal(no.status, 0, no.stdout + no.stderr);
    assert.deepEqual(readdirSync(desktop), [], 'no shortcut');
    assert.match(readFileSync(state(project), 'utf8'), /declined/);
    assert.match(no.stdout, /not asking again/);
    const again = offer(project, desktop, 'y\r\n');
    assert.equal(again.stdout.trim(), '', 'a remembered no is never asked again');
    assert.deepEqual(readdirSync(desktop), []);
  });
  withProject((project, desktop) => {
    assert.equal(offer(project, desktop, 'Y\r\n').status, 0);
    assert.ok(existsSync(path.join(desktop, SOURCE_SHORTCUT_NAME)));
  });
});

test('no answer (input closed) or an unclear answer does nothing and remembers nothing', { skip: skipPs }, () => {
  withProject((project, desktop) => {
    const closed = spawnSync(POWERSHELL, offerArgs(project, desktop, 'en'),
      { env: { ...process.env, SH_ROOT: project }, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true, timeout: 180_000 });
    assert.equal(closed.status, 0);
    assert.equal(offer(project, desktop, 'maybe\r\n').status, 0);
    assert.deepEqual(readdirSync(desktop), []);
    assert.ok(!existsSync(state(project)));
  });
});

test('a shortcut the user made is never overwritten: the maker\'s exit code 2 is reported, nothing changes, and it is not asked again', { skip: windowsOnly.skip || skipUnlessClaudeEdition() }, () => {
  withProject((project, desktop) => {
    const file = path.join(desktop, SOURCE_SHORTCUT_NAME);
    const maker = path.join(path.dirname(desktop), 'make.ps1');
    writeFileSync(maker, "param([string]$File)\n$l = (New-Object -ComObject WScript.Shell).CreateShortcut($File)\n$l.TargetPath = $env:WINDIR + '\\notepad.exe'\n$l.Description = 'someone else'\n$l.Save()\n");
    const made = spawnSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', maker, file], { encoding: 'utf8', windowsHide: true, timeout: 180_000 });
    assert.equal(made.status, 0, made.stderr);
    const before = readFileSync(file);
    const run = offer(project, desktop, '\r\n');
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /left alone/);
    assert.deepEqual(readFileSync(file), before, 'the user\'s shortcut is byte-for-byte the same');
    assert.match(readFileSync(state(project), 'utf8'), /kept-existing/);
  });
});

test('a zh display language gets the Chinese sentence, with the same Y/n default', { skip: windowsOnly.skip || skipUnlessClaudeEdition() }, () => {
  withProject((project, desktop) => {
    const run = spawnSync(POWERSHELL, offerArgs(project, desktop, 'zh'),
      { env: { ...process.env, SH_ROOT: project }, input: 'n\r\n', windowsHide: true, timeout: 180_000 });
    assert.equal(run.status, 0);
    // The console writes in its own code page, so look at the ASCII parts that must stay.
    assert.ok(run.stdout.includes(Buffer.from(`${PRODUCT.name}`)), 'the name');
    assert.ok(run.stdout.includes(Buffer.from('[Y/n]')));
    assert.ok(run.stdout.includes(Buffer.from('.\\scripts\\setup.ps1 -DesktopShortcut')), 'how to add it later');
    assert.ok(!run.stdout.includes(Buffer.from(`Put a "${PRODUCT.name}"`)), 'not the English sentence');
  });
});

test('the offer script stays ASCII; the cmd runs it only after setup succeeded on the usual path, ignoring its exit code, CRLF kept', () => {
  assert.ok(readFileSync(OFFER).every(byte => byte < 0x80), 'ASCII for Windows PowerShell 5.1');
  const cmd = readFileSync(CMD, 'latin1');
  assert.ok(cmd.split('\n').every(line => line.endsWith('\r') || line === ''), 'CRLF kept');
  const lines = cmd.split('\r\n');
  const at = lines.findIndex(line => /^if exist/.test(line) && /desktop-shortcut-offer\.ps1/.test(line));
  assert.ok(at > 0, 'the offer line');
  assert.match(lines[at - 1]!, /^rem /, 'explained');
  const setupLine = lines.findIndex(line => /-File "%~dp0scripts\\setup\.ps1"$/.test(line));
  assert.ok(setupLine > 0 && setupLine < at, 'after the plain setup run');
  assert.equal(lines[setupLine + 1], 'if errorlevel 1 goto failed', 'a failed setup never reaches the offer');
  assert.ok(!/errorlevel/.test(lines[at + 1]!), 'its exit code is not checked');
  const desktopPath = lines.indexOf(':withdesktop');
  assert.ok(desktopPath > at && !lines.slice(desktopPath).some(line => /desktop-shortcut-offer/.test(line)), 'not on the development desktop channel path');
});
