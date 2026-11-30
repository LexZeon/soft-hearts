// soft hearts gem: the folder agy works in, and who may write the files it reads (ported from the gem clone's
// scripts/gem-relay-workspace.mjs and the workspace parts of scripts/gem-relay.mjs, M2 and M5).
//
// agy reports the folder it works in to Google (its init carries `cwd`), so that folder's path carries no user name and is not in the
// user's home: on Windows C:\Users\Public\soft-hearts-gem-chat (checkWorkspace). The custom agent file has to sit in that folder
// (`<cwd>/.agents/agents/companion.md`), and the deny list (`--settings <file>`) sits beside it because that is the placement verified on
// the real agy. But C:\Users\Public lets every local account change what is made inside it, so before any agy starts:
//   - the base folder is made ours alone (owner = the current user, inheritance cut, full control for the current user, SYSTEM and
//     Administrators only), checked by reading its DACL back (`icacls /save`, SDDL, no localized names); anything else refuses the start;
//   - right before agy reads them, the session folder holds exactly the agent file, and both files are byte for byte what was written.
// Elsewhere (macOS, Linux: /tmp/soft-hearts-gem-chat) the base must be a real folder we own; it is set to 0700.
import { randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchClaudeOffMain, type ClaudeChild, type ClaudeLaunch } from '../../claude-launch';

export const WORKSPACE_FOLDER = 'soft-hearts-gem-chat';
export const SYSTEM_SID = 'S-1-5-18';
export const ADMINISTRATORS_SID = 'S-1-5-32-544';
const SDDL_ALIASES: Record<string, string> = { SY: SYSTEM_SID, BA: ADMINISTRATORS_SID };

/** A workspace problem (a setting or the folder's permissions), never a missing agy. */
export class AgyWorkspaceError extends Error {
  constructor(reason: string) { super(`the agy workspace folder is not usable: ${reason}`); this.name = 'AgyWorkspaceError'; }
}

/** A folder whose path carries no user name: Windows' shared Public folder; elsewhere the system temp root. */
export function defaultWorkspaceBase(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return path.win32.join(env.PUBLIC || 'C:\\Users\\Public', WORKSPACE_FOLDER);
  return path.posix.join('/tmp', WORKSPACE_FOLDER);
}

/** Throws when the folder agy will see (and report to Google) names the user or sits in their home. */
export function checkWorkspace(folder: string, identity: { username: string; home: string }): void {
  const lower = String(folder).replaceAll('\\', '/').toLowerCase();
  const name = String(identity?.username ?? '').toLowerCase();
  const home = String(identity?.home ?? '').replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '');
  if (!lower) throw new AgyWorkspaceError('it is not set');
  if (home && (lower === home || lower.startsWith(home + '/'))) throw new AgyWorkspaceError('it is inside the user home');
  if (name.length >= 2 && lower.split('/').some(part => part.includes(name))) throw new AgyWorkspaceError('its path names the user');
}

/** The current user's SID from `whoami /user /fo csv /nh` ("domain\\user","S-1-5-21-…"). */
export function parseWhoamiSid(text: string): string | null {
  const match = /"(S-1-[\d-]+)"\s*$/m.exec(String(text ?? '').trim());
  return match ? match[1] : null;
}

/** True when the SDDL has a protected DACL whose every entry allows only `userSid`, SYSTEM or Administrators, and one is `userSid`. */
export function daclIsPrivate(sddl: string, userSid: string): boolean {
  const dacl = /D:([A-Z]*)((?:\([^()]*\))+)/.exec(String(sddl ?? ''));
  if (!dacl || !dacl[1].includes('P') || !userSid) return false;
  const allowed = new Set([userSid, SYSTEM_SID, ADMINISTRATORS_SID]);
  const aces = [...dacl[2].matchAll(/\(([^()]*)\)/g)].map(match => match[1].split(';'));
  const sidOf = (ace: string[]) => SDDL_ALIASES[ace[5]] ?? ace[5];
  return aces.length > 0 && aces.every(ace => ace.length === 6 && ace[0] === 'A' && allowed.has(sidOf(ace))) && aces.some(ace => sidOf(ace) === userSid);
}

/** Runs a system command (whoami, icacls) and gives back its exit code and output. */
export type RunCommand = (file: string, args: readonly string[]) => Promise<{ code: number; stdout: string }>;

/** A command run from the brain's launch worker (never on the main thread), at most 20 seconds. */
export function runOffMain(launch: ClaudeLaunch): RunCommand {
  return (file, args) => new Promise(resolve => {
    let stdout = '', done = false;
    const settle = (code: number) => { if (!done) { done = true; clearTimeout(timer); resolve({ code, stdout }); } };
    let child: ClaudeChild;
    try { child = launch(file, args, { cwd: path.dirname(file), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env }); }
    catch { resolve({ code: 1, stdout: '' }); return; }
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } settle(1); }, 20_000);
    timer.unref?.();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => {});
    try { child.stdin.end(); } catch { /* closed */ }
    child.once('error', () => settle(1));
    child.once('close', code => settle(typeof code === 'number' ? code : 1));
  });
}

/** Test seams: the platform, the command runner (or the launch it runs through), the temp folder and System32. */
export interface WorkspaceDeps { platform?: NodeJS.Platform; run?: RunCommand; launch?: ClaudeLaunch; tmpdir?: string; system32?: string }

const secured = new Set<string>();

/** Makes `base` (created if missing) writable by the current user only, or rejects. Once per base per process. */
export async function secureWorkspaceBase(base: string, deps: WorkspaceDeps = {}): Promise<void> {
  const platform = deps.platform ?? process.platform;
  const key = path.resolve(base);
  if (!deps.run && secured.has(key)) return;
  mkdirSync(base, { recursive: true, ...(platform === 'win32' ? {} : { mode: 0o700 }) });
  const stat = lstatSync(base);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new AgyWorkspaceError('it is a link or not a folder');
  if (platform !== 'win32') {
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new AgyWorkspaceError('another account owns it');
    if ((stat.mode & 0o077) !== 0) chmodSync(base, 0o700);
    if ((lstatSync(base).mode & 0o077) !== 0) throw new AgyWorkspaceError('its permissions could not be narrowed');
    if (!deps.run) secured.add(key);
    return;
  }
  const run = deps.run ?? runOffMain(deps.launch ?? launchClaudeOffMain);
  const system32 = deps.system32 ?? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const whoami = path.join(system32, 'whoami.exe'), icacls = path.join(system32, 'icacls.exe');
  const sid = parseWhoamiSid((await run(whoami, ['/user', '/fo', 'csv', '/nh'])).stdout);
  if (!sid) throw new AgyWorkspaceError('the current user could not be identified');
  if ((await run(icacls, [base, '/setowner', `*${sid}`])).code !== 0) throw new AgyWorkspaceError('it could not be made ours (another account may own it)');
  const full = (principal: string) => `*${principal}:(OI)(CI)F`;
  if ((await run(icacls, [base, '/inheritance:r', '/grant:r', full(sid), full(SYSTEM_SID), full(ADMINISTRATORS_SID)])).code !== 0) throw new AgyWorkspaceError('its permissions could not be set');
  const saved = path.join(deps.tmpdir ?? os.tmpdir(), `sh-gem-acl-${process.pid}-${randomUUID().slice(0, 8)}.txt`);
  let sddl = '';
  try {
    if ((await run(icacls, [base, '/save', saved])).code !== 0) throw new AgyWorkspaceError('its permissions could not be read back');
    sddl = readFileSync(saved).toString('utf16le');
  } finally { rmSync(saved, { force: true }); }
  if (!daclIsPrivate(sddl, sid)) throw new AgyWorkspaceError('other accounts can still write it');
  if (!deps.run) secured.add(key);
}

/** Test seam: forget which bases this process already secured. */
export function forgetSecuredBases(): void { secured.clear(); }

/**
 * Right before agy starts: the session folder holds exactly the files in `expected` (relative path → bytes we wrote) and nothing else (no
 * link, no extra file such as a planted MCP config), and every file in `outside` (absolute path → bytes) is unchanged. Throws otherwise.
 */
export function verifySessionFiles(folder: string, expected: ReadonlyMap<string, Buffer>, outside: ReadonlyMap<string, Buffer> = new Map()): void {
  const found: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name), rel = prefix ? `${prefix}/${name}` : name;
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) throw new AgyWorkspaceError(`a link appeared in the session folder (${rel})`);
      if (stat.isDirectory()) walk(full, rel);
      else found.push(rel);
    }
  };
  walk(folder, '');
  if (found.sort().join('\n') !== [...expected.keys()].sort().join('\n')) throw new AgyWorkspaceError('the session folder does not hold exactly what was written');
  for (const [rel, bytes] of expected) if (!readFileSync(path.join(folder, ...rel.split('/'))).equals(bytes)) throw new AgyWorkspaceError(`${rel} changed after it was written`);
  for (const [file, bytes] of outside) if (!readFileSync(file).equals(bytes)) throw new AgyWorkspaceError(`${path.basename(file)} changed after it was written`);
}

const SESSION_ENTRY = /^(?:s-(\d+)-[\w]+|deny-(\d+)-[\w]+\.json|log-(\d+)-[\w]+\.log)$/;
const processAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as { code?: string })?.code === 'EPERM'; } };

/**
 * Removes the session folders, deny files and agy logs of app processes that no longer run (never this one's, never anything else; a log
 * is read for the conversation ids it names first: history.ts harvest). The notes of conversations to delete (`forget-…`) are not touched.
 */
export function sweepWorkspace(base: string, isAlive: (pid: number) => boolean = processAlive): number {
  let entries: string[] = [];
  try { entries = readdirSync(base); } catch { return 0; }
  let removed = 0;
  for (const name of entries) {
    const match = SESSION_ENTRY.exec(name);
    if (!match) continue;
    const pid = Number(match[1] ?? match[2] ?? match[3]);
    if (pid === process.pid || isAlive(pid)) continue;
    try { rmSync(path.join(base, name), { recursive: true, force: true }); removed++; } catch { /* in use or gone */ }
  }
  return removed;
}
