#!/usr/bin/env node
// Mutation checks as a repository tool (overhaul 2026-11-16, plan section 8 item 3). "Break each gate, see a test fail", for one part
// with one command. The overhaul found about 180 privacy / memory / initiative / mood gates no test caught; the lists in
// scripts/dev/mutations/<part>.json keep those checks so a later Claude can run them again after code moves.
//
//   node scripts/dev/mutate.mjs --list [--part senses]          what is in the lists
//   node scripts/dev/mutate.mjs --check [--part senses]         fast: each `find` must match its file exactly once; no tests run
//   node scripts/dev/mutate.mjs --part senses [--id a,b]        run: for each mutation apply, run the tests, restore
//   node scripts/dev/mutate.mjs --all                           every part (slow: tens of minutes; under the heavy gate use ops.mjs mutate)
//   --timeout-seconds N   limit per test file (default 180)
//
// One mutation (a JSON object in the list, an array):
//   id, part, file, find (exact text, must occur once in the file), replace, what (Chinese: what it breaks),
//   tests (optional: test files expected to catch it, tried in this order; default: the part's tests in scripts/dev/test-parts.json)
//   knownGap (optional, a Chinese line): a gap found and written down on purpose; the mutation may SURVIVE (shown as KNOWN, does not fail
//   the run) and when a test starts catching it the run fails with FIXED until the field is removed.
// A mutation file written with LF is also tried with CRLF (electron/main.ts and src/main.ts have mixed line endings).
//
// Result per mutation. Only CAUGHT is proof: a listed test ran, FAILED AN ASSERTION with the mutation, and ran green without it (that
// second run is made once per test file, only for a file that did fail). Every other way a run can go has its own name, none counts:
//   SURVIVED all tests ran and passed (a gap)        STALE    find missing or ambiguous, file or test missing: refresh the list
//   NOBUILD  the mutated file does not compile       BROKEN   it names something that is not there (ReferenceError, missing module)
//   NOLOAD   the test file cannot be loaded          NOTESTS  no test ran          REDBASE  not green without the mutation
//   THREW    failed, but with no assertion           NOASSERT error exit although no test failed
//   TIMEOUT  past the time limit, or tests left waiting          KILLED   the process was killed or left half way
// Exit code 0 only when everything is CAUGHT (or a written-down knownGap survived).
// Safety: the original bytes go to .local/mutate/pending.json before each edit and back after it (also on an exception); if the
// process is killed in between, the next run restores them first. `git diff` is empty when it ends.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endGroup, endTree, runTestFile, syntaxError } from './mutate-run.mjs';

export { endGroup, endTree, runTestFile };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIST_DIR = 'scripts/dev/mutations';
const PENDING = '.local/mutate/pending.json';
const norm = (p) => p.replace(/\\/g, '/');

export function listFiles(root = ROOT) {
  const dir = path.join(root, LIST_DIR);
  try { return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => f.slice(0, -5)); } catch { return []; }
}

/**
 * Ids written in a list that reading it loses. JSON takes an object with the same key twice and keeps the last one, so two rows stuck
 * together by a merge read as one and the first is never run again.
 */
export function stuckRows(text) {
  const read = new Set(JSON.parse(text).map((m) => m.id));
  return [...text.matchAll(/"id"\s*:\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1])).filter((id) => !read.has(id));
}

export function loadList(root, part) {
  const text = fs.readFileSync(path.join(root, LIST_DIR, `${part}.json`), 'utf8'), list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error(`${LIST_DIR}/${part}.json must be an array`);
  const stuck = stuckRows(text);
  if (stuck.length) throw new Error(`${LIST_DIR}/${part}.json: two rows are stuck together, so these are never run: ${stuck.join(', ')}`);
  return list;
}

/** The part's tests from the test ownership table, in table order. */
export function ownedTests(root, part) {
  try {
    const table = JSON.parse(fs.readFileSync(path.join(root, 'scripts/dev/test-parts.json'), 'utf8'));
    return Object.entries(table).filter(([, v]) => v.owner === part).map(([k]) => k).sort();
  } catch { return []; }
}

/** Where `find` occurs in the text: { text, find, replace, count } trying LF first, then CRLF. */
export function locate(text, m) {
  const tries = [[m.find, m.replace]];
  if (/\n/.test(m.find) && !/\r\n/.test(m.find)) tries.push([m.find.replace(/\n/g, '\r\n'), m.replace.replace(/\r?\n/g, '\r\n')]);
  let best = { find: m.find, replace: m.replace, count: 0 };
  for (const [find, replace] of tries) {
    if (!find) continue;
    const count = text.split(find).length - 1;
    if (count === 1) return { find, replace, count };
    if (count > best.count) best = { find, replace, count };
  }
  return best;
}

/**
 * What a write gets while something holds the file for a moment. The repository lives in a synced folder: the sync client picks a file up
 * right after the mutation was written into it, and the write-back a few seconds later can be refused. It is tried again for about seven
 * seconds before giving up (12-04: refused twice in one evening, UNKNOWN on open, while a candidate build kept the machine busy; each time
 * the file stayed mutated until the next run).
 */
const HELD = new Set(['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES']);
export const RESTORE_TRIES = 8;
const pause = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/**
 * Write the original bytes back and read them again to check. Throws (and the caller keeps the pending copy) when the write fails
 * or what is on disk is not the original: a file held by a sync client once stayed in the mutated state with no copy left.
 */
export function restoreBytes(abs, original, io = fs) {
  for (let attempt = 1; ; attempt++) {
    try { io.writeFileSync(abs, original); break; } catch (error) {
      if (attempt >= RESTORE_TRIES || !HELD.has(error?.code)) throw error;
      (io.pause ?? pause)(250 * attempt);
    }
  }
  const back = io.readFileSync(abs);
  if (!Buffer.from(back).equals(Buffer.from(original))) throw new Error('written back, but the bytes read again are not the original');
}

const restoreFailure = (file, pendingFile, error) => new Error(`!! 没能把 ${file} 恢复成原样（${error?.message ?? error}）。它现在可能还停在被改坏的状态；原文副本留在 ${pendingFile}，下次运行会先恢复。也可以 git diff 看一眼、git checkout -- ${file} 手动还原。`);

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; } };

/**
 * Put back the original bytes of a mutation that was interrupted. Returns { restored: path }, { active: pid } when another live
 * process is in the middle of a mutation (its file must not be touched), or null when nothing is pending.
 */
export function recoverPending(root, io = fs) {
  const file = path.join(root, PENDING);
  let pending;
  try { pending = JSON.parse(io.readFileSync(file, 'utf8')); } catch { return null; }
  if (pending.pid && pending.pid !== process.pid && alive(pending.pid)) return { active: pending.pid };
  // The copy is deleted only after the write-back is read again and matches; on a failure it stays for the next run.
  try { restoreBytes(path.join(root, pending.file), Buffer.from(pending.base64, 'base64'), io); } catch (error) { throw restoreFailure(pending.file, PENDING, error); }
  io.rmSync(file, { force: true });
  return { restored: pending.file };
}

/**
 * Apply one mutation: remember the original bytes (pending file), write the mutated text.
 * Returns { ok: true, restore() } or { ok: false, reason } (STALE).
 */
export function applyMutation(root, m, io = fs) {
  const abs = path.join(root, m.file);
  let original;
  try { original = fs.readFileSync(abs); } catch { return { ok: false, reason: `文件不存在：${m.file}` }; }
  const text = original.toString('utf8');
  const hit = locate(text, m);
  if (hit.count !== 1) return { ok: false, reason: hit.count === 0 ? `在 ${m.file} 里找不到 find 文字` : `find 文字在 ${m.file} 里出现了 ${hit.count} 次（要正好 1 次）` };
  if (hit.find === hit.replace) return { ok: false, reason: 'find 和 replace 一样，什么也没改' };
  const mutated = text.replace(hit.find, () => hit.replace);
  const pendingFile = path.join(root, PENDING);
  fs.mkdirSync(path.dirname(pendingFile), { recursive: true });
  fs.writeFileSync(pendingFile, JSON.stringify({ pid: process.pid, file: norm(m.file), base64: original.toString('base64') }));
  fs.writeFileSync(abs, mutated, 'utf8');
  return {
    ok: true,
    restore() {
      try { restoreBytes(abs, original, io); } catch (error) { throw restoreFailure(m.file, PENDING, error); }
      io.rmSync(pendingFile, { force: true });
    },
  };
}

/** Tests for a mutation: its own list, else the part's owned tests. */
export function testsFor(root, m) {
  return Array.isArray(m.tests) && m.tests.length ? m.tests.map(norm) : ownedTests(root, m.part);
}

/** Fast check of one mutation without running tests: null when fine, else a reason. */
export function checkMutation(root, m) {
  for (const key of ['id', 'part', 'file', 'find', 'replace', 'what']) if (typeof m[key] !== 'string' || (key !== 'replace' && !m[key])) return `缺字段 ${key}`;
  let text;
  try { text = fs.readFileSync(path.join(root, m.file), 'utf8'); } catch { return `文件不存在：${m.file}`; }
  const hit = locate(text, m);
  if (hit.count === 0) return `在 ${m.file} 里找不到 find 文字`;
  if (hit.count > 1) return `find 文字在 ${m.file} 里出现了 ${hit.count} 次（要正好 1 次）`;
  if (hit.find === hit.replace) return 'find 和 replace 一样';
  const tests = testsFor(root, m);
  if (!tests.length) return `没有可跑的测试（列表里没写 tests，测试归属表里 ${m.part} 也没有）`;
  const missing = tests.filter((t) => !fs.existsSync(path.join(root, t)));
  if (missing.length) return `测试文件不存在：${missing.join('、')}`;
  return null;
}

const STATUS = { load: 'NOLOAD', broken: 'BROKEN', threw: 'THREW', noassert: 'NOASSERT', notests: 'NOTESTS', timeout: 'TIMEOUT', unfinished: 'TIMEOUT', killed: 'KILLED' };

/**
 * Run one mutation: { status: 'CAUGHT'|'SURVIVED'|one of the others at the top of this file, by?, reason?, seconds }.
 * The listed tests are tried in order until one proves it; when none does and one of them could not prove anything, the first such
 * reason is the result. `cache` keeps the runs without the mutation (the tree must not change between calls that share it).
 */
export async function runMutation(root, m, timeoutSeconds, { cache = new Map() } = {}) {
  const stale = checkMutation(root, m);
  if (stale) return { status: 'STALE', reason: stale, seconds: 0 };
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 100) / 10;
  let applied = null, problem = null;
  const put = () => {
    applied = applyMutation(root, m);
    return applied.ok;
  };
  const back = () => { const a = applied; applied = null; a?.restore(); };
  try {
    const before = fs.readFileSync(path.join(root, m.file), 'utf8');
    if (!put()) return { status: 'STALE', reason: applied.reason, seconds: 0 };
    const syntax = syntaxError(m.file, fs.readFileSync(path.join(root, m.file), 'utf8'));
    if (syntax && !syntaxError(m.file, before)) return { status: 'NOBUILD', reason: `改坏后的 ${m.file} 编译不过：${syntax}`, seconds: seconds() };
    for (const test of testsFor(root, m)) {
      if (!applied && !put()) return { status: 'STALE', reason: applied.reason, seconds: seconds() };
      const r = await runTestFile(root, test, timeoutSeconds);
      if (r.status === 'pass') continue;
      if (r.status === 'assert') {
        back();
        if (!cache.has(test)) cache.set(test, await runTestFile(root, test, timeoutSeconds));
        const base = cache.get(test);
        if (base.status === 'pass') return { status: 'CAUGHT', by: test, seconds: seconds() };
        problem ??= { status: 'REDBASE', reason: `${test} 没改坏时就不是绿的：${base.status} ${base.detail}` };
      } else problem ??= { status: STATUS[r.status], reason: `${test}：${r.detail}` };
    }
    return { ...(problem ?? { status: 'SURVIVED' }), seconds: seconds() };
  } finally {
    back();
  }
}

/** A message when the work folder cannot run its tests at all (a new worktree without its node_modules link), else null. */
export function missingDependencies(root) {
  let wanted;
  try { wanted = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { return null; }
  const names = ['tsx', 'typescript'].filter((n) => wanted.devDependencies?.[n] || wanted.dependencies?.[n]);
  const missing = names.filter((n) => !fs.existsSync(path.join(root, 'node_modules', n)));
  return missing.length ? `这个工作区没有 ${missing.join('、')}（node_modules 没连上？）：测试根本跑不起来，一条也没跑` : null;
}

function parseArgs(argv) {
  const a = { part: null, ids: null, list: false, check: false, all: false, timeout: 180, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--part') a.part = argv[++i];
    else if (x === '--id') a.ids = argv[++i].split(',');
    else if (x === '--list') a.list = true;
    else if (x === '--check') a.check = true;
    else if (x === '--all') a.all = true;
    else if (x === '--timeout-seconds') a.timeout = Number(argv[++i]);
    else a.unknown.push(x);
  }
  return a;
}

export async function main(argv, root = ROOT) {
  const args = parseArgs(argv);
  if (args.unknown.length) { console.error(`不认识的参数 ${args.unknown.join(' ')}`); return 2; }
  if (!(args.timeout > 0)) { console.error('--timeout-seconds 要是一个正数'); return 2; }
  let pending = null;
  if (!args.list) {
    try { pending = recoverPending(root); } catch (error) { console.error(error.message); return 4; }
  }
  if (pending?.active) { console.error(`另一个变异检查（pid ${pending.active}）正在改文件，等它跑完再用（--list 不受影响）`); return 3; }
  if (pending?.restored) console.log(`上次没跑完，已先把 ${pending.restored} 恢复成原样`);
  const parts = args.part ? args.part.split(',') : args.ids || args.check || args.list || args.all ? listFiles(root) : null;
  if (!parts) { console.error('用法：--list | --check | --part <部分> [--id a,b] | --all（见文件开头的说明）'); return 2; }
  const known = listFiles(root);
  for (const p of parts) if (!known.includes(p)) { console.error(`没有 ${LIST_DIR}/${p}.json（有：${known.join('、') || '无'}）`); return 2; }
  let mutations = parts.flatMap((p) => loadList(root, p));
  if (args.ids) {
    const have = new Set(mutations.map((m) => m.id));
    const unknown = args.ids.filter((id) => !have.has(id));
    if (unknown.length) { console.error(`找不到这些 id：${unknown.join('、')}`); return 2; }
    mutations = mutations.filter((m) => args.ids.includes(m.id));
  }
  const dupes = mutations.map((m) => m.id).filter((id, i, all) => all.indexOf(id) !== i);
  if (dupes.length) { console.error(`id 重复：${[...new Set(dupes)].join('、')}`); return 2; }
  if (args.list) {
    for (const p of parts) {
      const list = mutations.filter((m) => m.part === p);
      console.log(`${p}：${list.length} 个`);
      for (const m of list) console.log(`  ${m.id}  ${m.file}  ${m.what}`);
    }
    return 0;
  }
  if (!mutations.length) { console.error('清单里一个变异也没有：什么都没查'); return 1; }
  const cannot = args.check ? null : missingDependencies(root);
  if (cannot) { console.error(cannot); return 2; }
  const tally = { CAUGHT: 0, SURVIVED: 0, STALE: 0, KNOWN: 0 };
  const cache = new Map();
  const bad = [];
  for (const m of mutations) {
    if (args.check) {
      const reason = checkMutation(root, m);
      if (!reason) continue;
      tally.STALE++;
      bad.push(`STALE ${m.id}：${reason}`); console.log(`STALE    ${m.id}  ${reason}`);
      continue;
    }
    let r;
    // A failed restore stops the whole run at once: running more mutations on a file in an unknown state would only make it worse.
    try { r = await runMutation(root, m, args.timeout, { cache }); } catch (error) { console.error(error.message); return 4; }
    // knownGap: a gap found and written down on purpose (no test notices it yet). Still survived: listed, does not fail the run.
    // Caught now: the list is out of date, remove the field (fails the run so it does not stay forever).
    if (m.knownGap && r.status === 'SURVIVED') r.status = 'KNOWN';
    else if (m.knownGap && r.status === 'CAUGHT') r.status = 'FIXED';
    tally[r.status] = (tally[r.status] ?? 0) + 1;
    const detail = r.status === 'CAUGHT' ? r.by : r.status === 'FIXED' ? `${r.by}：现在有测试抓住了，删掉清单里的 knownGap` : r.status === 'KNOWN' ? `已知缺口：${m.knownGap}` : r.reason ?? m.what;
    console.log(`${r.status.padEnd(8)} ${m.id}  ${detail}  ${r.seconds}s`);
    if (r.status === 'FIXED') bad.push(`FIXED ${m.id}：删掉 knownGap`);
    else if (r.status !== 'CAUGHT' && r.status !== 'KNOWN') bad.push(`${r.status} ${m.id}：${r.reason ? `${m.what}（${r.reason}）` : m.what}`);
  }
  if (args.check) console.log(`检查了 ${mutations.length} 个：${tally.STALE} 个对不上（find 要正好出现 1 次，测试文件要在）`);
  else {
    const unproven = Object.entries(tally).filter(([k, n]) => n && !['CAUGHT', 'KNOWN', 'SURVIVED', 'STALE', 'FIXED'].includes(k)).map(([k, n]) => `${k} ${n}`).join('、');
    console.log(`共 ${mutations.length} 个：被抓住 ${tally.CAUGHT}，已知缺口 ${tally.KNOWN}，没被抓住 ${tally.SURVIVED}，对不上 ${tally.STALE}${unproven ? `，没能证明 ${unproven}` : ''}${tally.FIXED ? `，已补上还挂着 knownGap ${tally.FIXED}` : ''}`);
  }
  if (bad.length) { console.log('\n要处理的：'); for (const b of bad) console.log(`  ${b}`); }
  return bad.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => { console.error(error); process.exit(1); });
}
