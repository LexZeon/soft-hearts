'use strict';
// Under the app stand-in no program of this computer starts (docs/claude/2026-12-25-trial-repairs-standin.md). Every child_process call
// is pointed at a program that does not exist, so the app sees "not found", and the attempt is written to `log` with who asked; the run
// then fails on it (boot.ts at exit, spawn.ts in its report). Also installed inside eval workers (the app starts its processes from
// them), so it is plain CommonJS. esbuild under node_modules is let through: tsx transpiles with it.
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const workers = require('node:worker_threads');

const MISSING = path.join(os.tmpdir(), 'soft-hearts-stand-in-refused', 'no-such-program');
/** The stand-in's own answer for "where is the chat's program": not a real program, so trying it is not an attempt on one. */
const OWN = /^stand-in-claude\.exe$/i;

const installed = Symbol.for('soft-hearts.stand-in.no-programs');

/** The repository's own frames of a stack: who asked. */
const askedBy = () => String(new Error().stack).split('\n').slice(1)
  .filter(line => !line.includes('no-programs.cjs') && !line.includes('node:') && !line.includes('node_modules'))
  .slice(0, 6).map(line => line.trim()).join(' <- ');

module.exports = function refusePrograms(options) {
  if (childProcess[installed]) return;
  childProcess[installed] = true;
  const { log, by = '' } = options;
  const transpiler = file => /^esbuild(\.exe)?$/i.test(path.basename(file)) && /[\\/]node_modules[\\/]/.test(file);
  const note = (program, args) => {
    if (OWN.test(path.basename(program))) return;
    const row = { program, args: (Array.isArray(args) ? args : []).slice(0, 4).map(value => String(value).slice(0, 80)), by: [by, askedBy()].filter(Boolean).join(' <- ') };
    fs.appendFileSync(log, JSON.stringify(row) + '\n');
  };
  const redirect = (name, commandLine) => {
    const original = childProcess[name];
    childProcess[name] = function (file, ...rest) {
      if (typeof file === 'string' && !commandLine && transpiler(file)) return Reflect.apply(original, this, [file, ...rest]);
      note(String(file), rest[0]);
      return Reflect.apply(original, this, [MISSING, ...rest]);
    };
  };
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) redirect(name, false);
  for (const name of ['exec', 'execSync']) redirect(name, true);
  childProcess.fork = function (file, args) { note(String(file), args); throw Object.assign(new Error('fork refused under the app stand-in'), { code: 'ENOENT' }); };
  const RealWorker = workers.Worker;
  workers.Worker = class extends RealWorker {
    constructor(code, settings) {
      const starts = settings && settings.eval && /child_process/.test(String(code));
      super(starts ? `require(${JSON.stringify(__filename)})(${JSON.stringify({ log, by: askedBy() })});\n${code}` : code, settings);
    }
  };
  require('node:module').syncBuiltinESMExports();
};
