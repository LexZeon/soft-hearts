// I-246 step 7 (soft hearts open, 11-28): where her Codex's own folder lives (the empty work folder every thread gets as its working
// directory, the empty CODEX_HOME of the checks, the stripped model catalog). Codex keeps a thread's working directory in the thread
// and in its own history, and Codex's request to its servers carries it: the folder's path must not carry the user's name.
// The system's temporary folder is under the user's own folder on Windows (C:\Users\<name>\AppData\Local\Temp), so it is the last resort.
// Pure: facts in, a list of places out (server.ts makes the first one that works).
import os from 'node:os';
import path from 'node:path';

export interface WorkRootFacts {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  /** The system's temporary folder (the last resort). */
  tmp: string;
  homeDir: string;
  userName: string;
  /** Places to try instead of the platform's own list (a test hands its own). */
  candidates?: readonly string[];
}

/** The folder the app makes inside the chosen place. */
export const CODEX_WORK_ROOT_NAME = 'soft-hearts-open';

/**
 * The one variable that moves her folder: open's smoke and pretrial point it at a folder inside their own throw-away folder, so a run leaves
 * nothing under %PUBLIC%. scripts/editions/open/smoke-stand-in.mjs declares the same name as its workPlaceVariable (a test keeps them equal).
 * Unset in a real run.
 */
export const CODEX_WORK_ROOT_VARIABLE = 'OPEN_WORK_ROOT';

const flat =(value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Whether a path or a text carries the user's name (as a folder name) or starts at the user's home folder. */
export function namesUser(text: string, who: { homeDir: string; userName: string }): boolean {
  const target = flat(text), home = flat(who.homeDir), name = who.userName.trim().toLowerCase();
  if (home && (target === home || target.startsWith(`${home}/`))) return true;
  return !!name && target.split('/').includes(name);
}

export function currentFacts(): WorkRootFacts {
  let userName = '';
  try { userName = os.userInfo().username; } catch { /* no user record: the home folder alone is checked */ }
  return { platform: process.platform, env: process.env, tmp: os.tmpdir(), homeDir: os.homedir(), userName };
}

/**
 * The places her folder may be made, best first: a folder every user shares (Windows: %PUBLIC%, then the program-data folder; elsewhere
 * /tmp, /var/tmp), none of which carries the user's name; the system's temporary folder comes last whatever it carries (`clean` says).
 * Each place is a folder of the app's own (CODEX_WORK_ROOT_NAME), the temporary folder's too: folder-guard.ts makes the place ours alone
 * before use, which must never be done to the system's temporary folder itself (11-29).
 */
export function workRootCandidates(facts: WorkRootFacts): { root: string; clean: boolean }[] {
  const paths = facts.platform === 'win32' ? path.win32 : path.posix;
  // Named by the run's own harness: that folder and no other (its path may carry the user's name; it is the harness's throw-away folder, not a choice made here).
  const given = facts.env[CODEX_WORK_ROOT_VARIABLE];
  if (given && paths.isAbsolute(given)) return [{ root: paths.normalize(given), clean: true }];
  const shared = facts.candidates ?? (facts.platform === 'win32'
    ? [facts.env.PUBLIC, 'C:\\Users\\Public', facts.env.ProgramData, 'C:\\ProgramData']
    : ['/tmp', '/var/tmp']);
  const found: { root: string; clean: boolean }[] = [];
  for (const place of shared) {
    if (!place || !paths.isAbsolute(place)) continue;
    const root = paths.join(place, CODEX_WORK_ROOT_NAME);
    if (!namesUser(root, facts) && !found.some(entry => entry.root === root)) found.push({ root, clean: true });
  }
  const last = paths.join(facts.tmp, CODEX_WORK_ROOT_NAME);
  if (!found.some(entry => entry.root === last)) found.push({ root: last, clean: !namesUser(last, facts) });
  return found;
}
