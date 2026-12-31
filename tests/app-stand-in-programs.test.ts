// The app stand-in starts no program of this computer (docs/claude/2026-12-25-trial-repairs-standin.md). Until 2026-12-25 it promised
// that no Claude Code process ever starts, but the chat slot's launcher kept electron/brain/claude.ts's own findClaude, so the warm
// reaction line of a booted app started the computer's real Claude Code. Each case runs in its own process (the guard is process-wide).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { standInEnvironment } from './helpers/app-stand-in/environment';
import { checkReport, runScenario, type StandInReport } from './helpers/app-stand-in/spawn';

const temporary = () => mkdtempSync(path.join(os.tmpdir(), 'sh-stand-in-programs-'));

async function scenario(root: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ code: number | null; out: string; err: string }> {
  const child = spawn(process.execPath, [path.resolve('node_modules/tsx/dist/cli.mjs'), path.resolve('tests/helpers/app-stand-in/tries-programs.ts'), ...args],
    { env: { ...standInEnvironment(process.env, root), SOFT_HEARTS_STAND_IN_ROOT: root, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', err = '';
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
  const code = await new Promise<number | null>(done => child.on('close', done));
  return { code, out, err };
}

test('under the app stand-in, the chat slot never launches a real Claude Code, even with one to be found', { timeout: 120_000 }, async () => {
  const root = temporary(), decoy = path.join(root, 'claude.exe');
  // A "Claude Code" that could be found: an empty file, never run; only the path the launcher would run is read.
  writeFileSync(decoy, '', { mode: 0o700 });
  try {
    const run = await scenario(root, ['ask'], { CLAUDE_PATH: decoy });
    assert.match(run.out, /^ASKED "stand-in-claude\.exe"$/mu, run.err.slice(-1500));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('under the app stand-in, every way of starting a program is refused, fails the run and says who asked', { timeout: 120_000 }, async () => {
  const root = temporary(), marker = path.join(root, 'ran');
  try {
    const run = await scenario(root, ['try', marker]);
    assert.equal(existsSync(marker), false, 'no program ran');
    assert.equal(run.code, 97, run.err.slice(-1500));
    assert.match(run.err, /STAND-IN-PROGRAMS a real program was started/u);
    const rows = JSON.parse(/^TRIED (.*)$/mu.exec(run.out)![1]!) as { program: string; args: string[]; by: string }[];
    assert.deepEqual(rows.map(row => row.args.at(-1)).filter(last => last && last !== '0').sort(), ['execFile', 'execFileSync', 'spawn', 'spawnSync', 'worker']);
    assert.equal(rows.length, 6, 'and the exec of a command line');
    for (const row of rows) assert.match(row.by, /tries-programs\.ts/u, `${row.args.at(-1)}: who asked`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a stand-in run that tried to start a program is an error, whatever the scenario reported', () => {
  const report = { readyMs: 1, programs: [{ program: 'claude.exe', args: ['-p'], by: 'warm-line.ts' }] } as unknown as StandInReport;
  assert.throws(() => checkReport(report), /a real program was started under the app stand-in: .*claude\.exe.*warm-line\.ts/u);
  assert.equal(checkReport({ ...report, programs: [] }).readyMs, 1);
});

test('a scenario that printed its report but did not end well is an error', { timeout: 120_000 }, async () => {
  // tries-programs.ts without a mode: it tries to start programs, prints its line and ends with 97, as a booted app would.
  await assert.rejects(runScenario('tries-programs.ts', 'TRIED'), /exit 97: .*STAND-IN-PROGRAMS/su);
});

test('no test starts a scenario script by hand, where the exit code could go unread', () => {
  const byHand = readdirSync('tests').filter(name => /\.test\.(?:ts|mjs)$/u.test(name) && name !== 'app-stand-in-programs.test.ts')
    .filter(name => /spawn[^;]{0,200}helpers\/app-stand-in\//su.test(readFileSync(path.join('tests', name), 'utf8')));
  assert.deepEqual(byHand, []);
});

test('the stand-in app\'s environment holds no agent program, no key and no folder of the user\'s', () => {
  const root = temporary();
  try {
    const windows = path.join(root, 'windows');
    mkdirSync(path.join(windows, 'System32'), { recursive: true });
    writeFileSync(path.join(windows, 'System32', 'claude.exe'), '');
    const env = standInEnvironment({ SystemRoot: windows, Path: 'C:\\Users\\someone\\.local\\bin', PATH: 'C:\\Users\\someone\\.local\\bin', USERPROFILE: 'C:\\Users\\someone',
      APPDATA: 'C:\\Users\\someone\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local', CLAUDE_PATH: 'C:\\real\\claude.exe', CLAUDE_CODE_OAUTH_TOKEN: 'synthetic',
      ANTHROPIC_API_KEY: 'synthetic', CODEX_PATH: 'C:\\real\\codex.exe', STAND_IN_DICE: '1', TEMP: 'C:\\t' }, root, 'win32');
    assert.ok(!env.PATH!.includes('someone') && !env.PATH!.includes('System32'), `PATH keeps no folder that holds an agent program: ${env.PATH}`);
    for (const name of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'CLAUDE_PATH', 'CLAUDE_CONFIG_DIR', 'CODEX_PATH', 'CODEX_HOME']) assert.ok(env[name]?.startsWith(root), name);
    assert.equal(existsSync(env.CLAUDE_PATH!), false);
    assert.deepEqual(Object.keys(env).filter(name => /ANTHROPIC|OAUTH|KEY|TOKEN|^Path$/u.test(name)), []);
    assert.deepEqual([env.STAND_IN_DICE, env.TEMP], ['1', 'C:\\t']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
