// One temporary folder per run of many tests, deleted whole when the run ends.
//
// 2026-12-27: 109,178 folders of our tests lay in the system's temporary folder. Each test clears its own, but one that fails, is stopped or
// forgets leaves it for good, and the suite runs many times a day. A run now gets a folder of its own (TEMP, TMP and TMPDIR of its tests point
// there), so what they leave goes with it. A run that was itself killed leaves one folder; the next run deletes it once its process is gone.
// tsx keeps what it compiled in the temporary folder too (tsx-<user>): the run's folder links to it, or every run would compile everything anew.
// Deleting never goes through a folder link: Node takes the link away and leaves what it points to (tests/suite-temp.test.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREFIX = 'sh-suite-';
const NAME = /^sh-suite-(\d+)-[A-Za-z0-9]{6}$/u;
const COMPILED = /^tsx-[^\\/]+$/u;

const remove = (folder) => { try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held by something: the next run tries again */ } };
/** Anything but "no such process" counts as alive: a folder that may be in use is left alone. */
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error?.code !== 'ESRCH'; } };

/** Folders of runs whose process is gone. */
export function clearDeadRuns(base = os.tmpdir(), isAlive = alive) {
  let names = [];
  try { names = fs.readdirSync(base); } catch { return []; }
  const dead = names.filter((name) => { const pid = NAME.exec(name)?.[1]; return pid !== undefined && !isAlive(Number(pid)); });
  for (const name of dead) remove(path.join(base, name));
  return dead;
}

/** A folder for this run: `env` for its test processes, `clear()` when it is over. */
export function suiteTemp(base = os.tmpdir()) {
  clearDeadRuns(base);
  const folder = fs.mkdtempSync(path.join(base, `${PREFIX}${process.pid}-`));
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (entry.isDirectory() && COMPILED.test(entry.name)) try { fs.symlinkSync(path.join(base, entry.name), path.join(folder, entry.name), 'junction'); } catch { /* compiled anew */ }
  }
  return { folder, env: { TEMP: folder, TMP: folder, TMPDIR: folder }, clear: () => remove(folder) };
}
