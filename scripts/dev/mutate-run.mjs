// How scripts/dev/mutate.mjs runs one test file and says what came of it, and how it tells whether a mutated file still compiles.
// A mutation is only "caught" by a test that RAN and FAILED AN ASSERTION; everything else that makes a run go red has its own name
// (docs/claude/2026-12-25-mutate-says-true.md: a work folder without node_modules once made every mutation look caught).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPORTER = new URL('./mutate-reporter.mjs', import.meta.url).href;
// Errors that say the code never got to be what the mutation meant: not there to load, or a name that does not exist. (Not
// SyntaxError: inside a test it is JSON.parse on bad data; a module that does not parse is caught by syntaxError() beforehand.)
const BROKEN_NAMES = new Set(['ReferenceError', 'TransformError']);
const BROKEN_CODES = /^ERR_(?:MODULE_NOT_FOUND|PACKAGE_PATH_NOT_EXPORTED|UNKNOWN_FILE_EXTENSION|UNSUPPORTED|INVALID_TYPESCRIPT_SYNTAX)|^MODULE_NOT_FOUND$/;

/**
 * One process: node itself is the test runner of this one file (no tsx command line, no child process per file), so ending that
 * process ends the file. With the three processes there were, one that started while the tree was being ended stayed alive.
 */
export function runnerArgs(root, file, report) {
  const tsx = path.join(root, 'node_modules/tsx/dist/loader.mjs');
  const isolation = Number(process.versions.node.split('.')[0]) >= 23 ? '--test-isolation=none' : '--experimental-test-isolation=none';
  return [...(fs.existsSync(tsx) ? ['--import', pathToFileURL(tsx).href] : []), '--test', isolation, `--test-reporter=${REPORTER}`, `--test-reporter-destination=${report}`, file];
}

/**
 * Off Windows a test file is started as the leader of a process group of its own, so that one that runs past its time limit can be
 * ended WITH everything it started at once. Windows: taskkill /T.
 * A group of its own does not get the terminal's Ctrl+C, so the groups still running are ended when this process is.
 */
const runningGroups = new Set();
let groupsGuarded = false;
/** SIGKILL to the whole group led by `pid`. Never group 0 (our own) or 1 (a negative 1 would mean every process of the user). */
export function endGroup(pid, kill = (target, signal) => process.kill(target, signal)) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try { kill(-pid, 'SIGKILL'); return true; } catch { return false; }
}
/**
 * Windows: taskkill ends the process with everything below it. On a busy computer taskkill itself may not start or not manage it; then the process
 * is ended directly (without that its exit never comes and the run stands still), and what node started below it goes with it.
 */
export function endTree(child, run = spawnSync) {
  const done = run('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  if (done.status !== 0) child.kill('SIGKILL');
}
function guardGroups() {
  if (groupsGuarded) return;
  groupsGuarded = true;
  const endAll = () => { for (const pid of runningGroups) endGroup(pid); };
  process.on('exit', endAll);
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.once(signal, () => { endAll(); process.exit(code); });
}

/**
 * What a finished run amounts to: { status, detail }. status is one of
 *   pass      at least one test ran and nothing failed
 *   assert    an assertion failed
 *   broken    something could not be loaded or a name does not exist       load: the same for the test file itself
 *   threw     tests failed only with other errors                          unfinished: tests left waiting
 *   noassert  the run exited with an error although no test failed         notests: nothing ran
 *   killed    the process was killed or left before the end
 */
export function verdict({ lines, code, signal, file, stderr = '' }) {
  const events = lines.filter((e) => !e.summary);
  if (!lines.some((e) => e.summary)) return { status: 'killed', detail: `跑到一半进程没了（退出码 ${code ?? signal}）${tail(stderr)}` };
  // With one process per file the runner reports the file itself only when something is wrong with it, or when it holds no test.
  const isFile = (e) => e.line === 1 && path.basename(String(e.name)) === path.basename(file);
  const failed = events.filter((e) => !e.passed && !e.skipped && !['subtestsFailed'].includes(e.error?.type));
  const say = (e) => `${e.name}: ${e.error?.name ?? e.error?.code ?? ''} ${e.error?.message ?? ''}`.slice(0, 240);
  const asserted = (e) => e.error?.code === 'ERR_ASSERTION' || e.error?.name === 'AssertionError';
  const broken = failed.find((e) => BROKEN_NAMES.has(e.error?.name) || BROKEN_CODES.test(e.error?.code ?? ''));
  if (broken) return { status: isFile(broken) ? 'load' : 'broken', detail: say(broken) };
  const hit = failed.find(asserted);
  if (hit) return { status: 'assert', detail: say(hit) };
  const loadFailure = failed.find(isFile);
  if (loadFailure) return { status: 'load', detail: `${say(loadFailure)}${tail(stderr)}` };
  const waiting = failed.find((e) => e.error?.type === 'cancelledByParent' || e.error?.type === 'testTimeoutFailure');
  if (waiting) return { status: 'unfinished', detail: say(waiting) };
  if (failed.length) return { status: 'threw', detail: say(failed[0]) };
  if (code !== 0) return { status: 'noassert', detail: `退出码 ${code ?? signal}，没有一个用例失败${tail(stderr)}` };
  const ran = events.filter((e) => e.passed && !e.suite && !e.skipped && !isFile(e)).length;
  return ran ? { status: 'pass', detail: `${ran}` } : { status: 'notests', detail: '一条用例也没有跑（没有 test，或全部跳过）' };
}

const tail = (text) => { const line = text.split(/\r?\n/).find((l) => /Error|error|Cannot/.test(l)); return line ? `：${line.trim().slice(0, 200)}` : ''; };
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

/** Run one test file with a time limit; resolves { status, detail, seconds }: verdict()'s statuses, or 'timeout'. */
export function runTestFile(root, file, timeoutSeconds) {
  return new Promise((resolve) => {
    const started = Date.now();
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT; // when the runner itself runs inside a test, the child must not report to that parent
    const ownGroup = process.platform !== 'win32';
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mutate-run-'));
    const report = path.join(folder, 'report.jsonl'), errors = path.join(folder, 'stderr.txt');
    const fd = fs.openSync(errors, 'w'); // a file, not a pipe: a process the test leaves behind cannot hold the run open
    const child = spawn(process.execPath, runnerArgs(root, file, report), { cwd: root, env, stdio: ['ignore', 'ignore', fd], windowsHide: true, ...(ownGroup ? { detached: true } : {}) });
    fs.closeSync(fd);
    if (ownGroup && child.pid) { guardGroups(); runningGroups.add(child.pid); }
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true; clearTimeout(timer); runningGroups.delete(child.pid);
      try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* a temp folder left behind */ }
      resolve({ ...result, seconds: Math.round((Date.now() - started) / 100) / 10 });
    };
    const timer = setTimeout(() => {
      if (process.platform === 'win32') endTree(child);
      else if (!endGroup(child.pid)) { try { child.kill('SIGKILL'); } catch { /* gone */ } }
      timedOut = true;
    }, timeoutSeconds * 1000);
    let timedOut = false;
    child.on('error', (error) => finish({ status: 'killed', detail: `没能启动：${error.message}` }));
    child.on('exit', (code, signal) => {
      if (timedOut) return finish({ status: 'timeout', detail: `超过 ${timeoutSeconds} 秒没跑完` });
      const lines = read(report).split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      finish(verdict({ lines, code, signal, file, stderr: read(errors) }));
    });
  });
}

/** The first syntax error of a script or JSON text, or null (also for other kinds of file, and when typescript cannot be loaded). */
export function syntaxError(file, text) {
  if (/\.json$/i.test(file)) { try { JSON.parse(text.replace(/^﻿/, '')); return null; } catch (error) { return error.message; } }
  if (!/\.[cm]?[jt]sx?$/i.test(file)) return null;
  let ts;
  try { ts = createRequire(import.meta.url)('typescript'); } catch { return null; } // the load failure of the run itself still says so
  const { diagnostics = [] } = ts.transpileModule(text, { fileName: path.basename(file).replace(/\.d\.(ts|mts|cts)$/, '.$1'), reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, allowJs: true } });
  return diagnostics.length ? ts.flattenDiagnosticMessageText(diagnostics[0].messageText, ' ') : null;
}
