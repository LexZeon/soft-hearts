// "不在" sets no cap on heavy jobs, but two jobs in the SAME folder can still spoil each other: a mutation run changes a source file, runs
// its tests and puts the file back, and another run there would be testing the changed file (2026-12-24: with the tray turned to "不在",
// four mutation runs and a test run of one worktree were about to start together; until then "one heavy job at a time" had hidden it).
// So each slot and ticket names its folder (the checkout or worktree it was started in), and a job waits for the ones of its own folder,
// first come, first served. A job that only reads its folder may say so (heavy.mjs --beside): two such jobs run side by side.
// A slot or ticket without a folder (an older copy of these scripts, another repository's clone) is nobody's neighbour: as before.
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

/** The checkout `dir` is in: the nearest folder upwards with a `.git` (a folder, or a file in a worktree); null outside any. */
export function treeOf(dir = process.cwd()) {
  let at;
  try { at = realpathSync.native(dir); } catch { at = path.resolve(dir); }
  for (;;) {
    if (existsSync(path.join(at, '.git'))) return process.platform === 'win32' ? at.toLowerCase() : at;
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
}

/** Does this slot or ticket (its file's content) stand in our way? Same folder, unless both only read it. */
export const inOurWay = ({ tree = null, beside = false } = {}) => info => tree !== null && info?.tree === tree && !(beside && info.beside === true);

/** What a slot or ticket says about its folder; nothing when there is none to say. */
export const treeFields = ({ tree = null, beside = false } = {}) => (tree === null ? {} : { tree, ...(beside ? { beside: true } : {}) });
