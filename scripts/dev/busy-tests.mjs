// Runs a few test files as if this computer were too busy, to find tests that only pass on a fast one (2026-12-25).
//   node scripts/dev/busy-tests.mjs [--line | --creep | --stall] [--step ms] tests/a.test.ts tests/b.test.ts ...
//   node scripts/dev/busy-tests.mjs tests/a.test.ts -- --test-name-pattern="one test"
// --line   (default) each new line of the test file finds the clock 6 s on: two lines of one moment that must not lie apart
// --creep  each look at the clock finds it 40 to 300 ms on: a limit of the app that runs out within one step
// --stall  the process really stands still, up to 250 ms at a time: a fixed pause that is too short
// Red here and green without it: hold the clock (tests/helpers/steady-clock.ts) or wait for the thing itself (tests/helpers/until.ts).
// It is a stand-in, not a slow computer: Date and performance.now move, timers do not (except --stall). Child processes keep the real clock.
// It bends two kinds of test that are fine: one that sleeps for real and measures it, and one whose child process has a clock of its own.
import { spawnSync } from 'node:child_process';
import { findSourceMap } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url), mode = process.env.BUSY_TESTS, started = process.argv[1] ?? '';
if (path.resolve(started) === self) run(process.argv.slice(2));
else if (mode && /\.test\.(ts|mjs)$/.test(started)) (mode === 'stall' ? stall : bend)(Number(process.env.BUSY_STEP));

function run(args) {
  const chosen = ['line', 'creep', 'stall'].filter(name => args.includes(`--${name}`)), rest = args.includes('--') ? args.splice(args.indexOf('--')).slice(1) : [];
  const step = args.includes('--step') ? Number(args.splice(args.indexOf('--step'), 2)[1]) : 0;
  const files = args.filter(arg => !['--line', '--creep', '--stall'].includes(arg)), wrong = files.filter(file => !/\.test\.(ts|mjs)$/.test(file));
  // An empty list would run the whole suite.
  if (!files.length || wrong.length || chosen.length > 1 || !Number.isFinite(step)) {
    console.error(`usage: node scripts/dev/busy-tests.mjs [--line | --creep | --stall] [--step ms] <test files> [-- node test options]${wrong.length ? `\nnot a test file: ${wrong.join(' ')}` : ''}`);
    process.exit(2);
  }
  const how = chosen[0] ?? 'line', preload = `--import ${JSON.stringify(import.meta.url)}`;
  const env = { ...process.env, BUSY_TESTS: how, BUSY_STEP: String(step || { line: 6000, creep: 300, stall: 250 }[how]), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} ${preload}`.trim() };
  const done = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', '--test', '--test-concurrency=2', '--test-timeout=900000', ...rest, ...files],
    { cwd: path.resolve(path.dirname(self), '..', '..'), env, stdio: 'inherit' });
  process.exit(done.status ?? 1);
}

/** The same row of numbers each run, so a red one can be looked at again. */
function dice(seed = 12345) { return () => (seed = (seed * 48271) % 2147483647) / 2147483647; }

function bend(step) {
  const Real = Date, clock = Real.now.bind(Real), watch = performance.now.bind(performance), roll = dice(), lines = new Map();
  let ahead = 0, last = '';
  /** The line of a test file that asks for the time now, or '' when no test is on the way (or the wait helper asks: it must not run out). */
  const asking = () => {
    const { prepareStackTrace, stackTraceLimit } = Error, holder = {};
    Error.stackTraceLimit = 40; Error.prepareStackTrace = (_, sites) => sites;
    Error.captureStackTrace(holder, asking);
    const sites = holder.stack;
    Error.stackTraceLimit = stackTraceLimit;
    if (prepareStackTrace) Error.prepareStackTrace = prepareStackTrace; else delete Error.prepareStackTrace;
    for (const site of sites) {
      const file = site.getFileName();
      if (!file || !/[\\/]tests[\\/]/.test(file) || file.includes('node_modules')) continue;
      if (/[\\/]helpers[\\/]until\.ts$/.test(file)) return '';
      const key = `${file}:${site.getLineNumber()}:${site.getColumnNumber()}`;
      if (!lines.has(key)) lines.set(key, `${file}:${findSourceMap(file)?.findEntry(site.getLineNumber() - 1, site.getColumnNumber() - 1)?.originalLine ?? site.getLineNumber()}`);
      return lines.get(key);
    }
    return '';
  };
  const look = () => {
    const at = asking();
    if (!at) return;
    if (mode === 'creep') ahead += step / 7 + Math.floor(roll() * step * 6 / 7);
    else if (at !== last) { if (last) ahead += step; last = at; }
  };
  Real.now = () => { look(); return Math.floor(clock() + ahead); };
  performance.now = () => { look(); return watch() + ahead; };
  globalThis.Date = new Proxy(Real, { construct: (target, args, made) => Reflect.construct(target, args.length ? args : [Real.now()], made) });
}

function stall(most) {
  const later = setTimeout, roll = dice(), cell = new Int32Array(new SharedArrayBuffer(4));
  const next = () => later(() => { Atomics.wait(cell, 0, 0, roll() * most); next(); }, roll() * 20).unref();
  next();
}
