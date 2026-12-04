// scripts/lib/real-call-guard.ts: the experiment scripts that can spend Claude quota are fake by default, a real run needs
// --really-call-claude, and an option they do not know stops the run before anything is read or sent (2026-11-26).
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { assertKnownArgs, isFakeRun, startRun, REAL_CALL_FLAG } from '../scripts/lib/real-call-guard';

const root = path.resolve(import.meta.dirname, '..');
const SPEC = { values: ['out', 'samples'], flags: ['resume'] } as const;

test('fake is the default; only the long real-call flag makes a run real; both together is an error', () => {
  assert.equal(isFakeRun([]), true);
  assert.equal(isFakeRun(['--fake']), true);
  assert.equal(isFakeRun(['--out', 'x']), true);
  assert.equal(isFakeRun([REAL_CALL_FLAG]), false);
  assert.throws(() => isFakeRun(['--fake', REAL_CALL_FLAG]), /不能一起写/);
  for (const nearMiss of ['--real', '--real-call', '--really', '--really-call']) assert.equal(isFakeRun([nearMiss]), true, `${nearMiss} must not turn a real run on`);
});

test('an unknown option stops the run and names the likely typo; a stray word and a missing value stop it too', () => {
  assert.throws(() => assertKnownArgs(['--fkae'], SPEC), /不认识的参数 --fkae，是不是想写 --fake/);
  assert.throws(() => assertKnownArgs(['--resum'], SPEC), /是不是想写 --resume/);
  assert.throws(() => assertKnownArgs(['--zzzzzzzz'], SPEC), /不认识的参数 --zzzzzzzz。/);
  assert.throws(() => assertKnownArgs(['out'], SPEC), /多出来一个参数/);
  assert.throws(() => assertKnownArgs(['--out'], SPEC), /后面要跟一个值/);
  assert.throws(() => assertKnownArgs(['--out', '--resume'], SPEC), /后面要跟一个值/);
  assert.doesNotThrow(() => assertKnownArgs(['--out', 'dir', '--samples', '3', '--resume', '--fake'], SPEC));
  assert.deepEqual(startRun(['--out', 'dir'], SPEC), { fake: true });
  assert.deepEqual(startRun(['--out', 'dir', REAL_CALL_FLAG], SPEC), { fake: false });
});

const CLI = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
for (const script of ['i138-restart-drift.ts', 'i134-replay.ts', 'i139-gate.ts', 'i112-i115-blind.ts']) {
  test(`${script}: a misspelled --fake is refused at once, with no Claude looked for and no files read`, () => {
    // CLAUDE_PATH points nowhere: if the script went on to a real run it would fail differently (and a real one would be a real call).
    const run = spawnSync(process.execPath, [CLI, path.join(root, 'scripts', script), '--fkae', '--out', path.join(os.tmpdir(), 'real-call-guard-never-made')],
      { encoding: 'utf8', env: { ...process.env, CLAUDE_PATH: path.join(os.tmpdir(), 'no-such-claude') } });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /不认识的参数 --fkae，是不是想写 --fake/);
    assert.match(run.stderr, /没有调用任何东西/);
  });
}
