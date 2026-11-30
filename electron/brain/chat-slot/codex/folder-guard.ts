// I-246 open (11-29): her Codex folder lives where every local account can reach, so it is made hers alone before use, swept of what
// ended runs left, and checked right before Codex starts. Ported from soft hearts gem's electron/brain/chat-slot/antigravity/workspace.ts
// (secureWorkspaceBase, daclIsPrivate, verifySessionFiles, sweepWorkspace; edition/gem), rewritten for open's run folders.
//
// Why: workroot.ts puts the folder under %PUBLIC% (C:\Users\Public\soft-hearts-open) so that Codex's working directory, which Codex
// reports to OpenAI, carries no user name. C:\Users\Public lets every local account create and change what is made inside it (the
// inherited ACL; mkdir's mode is ignored on Windows). Codex reads project files from its working directory and the folders above it up
// to the project root (codex-cli 0.167 strings: AGENTS.override.md / AGENTS.md, .codex/config.toml, .codex/hooks, .codex/agents,
// .rules exec policies, .agents/skills), so another account could plant instructions for her there. Therefore:
//   - secureWorkRoot: before a run folder is made in a root, the root becomes ours alone. Windows: owner = the current user,
//     inheritance cut, full control for the current user, SYSTEM and Administrators only, read back as SDDL (no localized names) and
//     checked; elsewhere a real folder we own, 0700. A root that cannot be made so is not used (server.ts tries the next place, then
//     refuses). whoami and icacls run from the brain's launch worker (never on the main thread, never through a harness's hook).
//   - sweepRunFolders: run folders carry the app's pid; each start removes those of app processes that no longer run. Name pattern
//     only, lstat, a link is removed as a link and never followed, never this pid or a live one; an old-format folder (no pid) only when
//     it holds no file at any depth.
//   - verifyRunFolder: right before the app-server starts, the run folder holds exactly models.json (byte for byte what was written),
//     an empty chat/ and the checks' CODEX_HOME (probe-home/, which Codex's own catalog run may write into), with no link anywhere.
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, readdir, rm, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchClaudeOffMain, type ClaudeChild, type ClaudeLaunch } from '../../claude-launch';

export const SYSTEM_SID = 'S-1-5-18';
export const ADMINISTRATORS_SID = 'S-1-5-32-544';
const SDDL_ALIASES: Record<string, string> = { SY: SYSTEM_SID, BA: ADMINISTRATORS_SID };

/** What a run folder holds: the thread's working directory, the checks' empty CODEX_HOME, the stripped catalog. */
export const RUN_FOLDER_PARTS = Object.freeze({ work: 'chat', home: 'probe-home', catalog: 'models.json' });
export const RUN_FOLDER_PREFIX = 'soft-hearts-codex-';
/** The mkdtemp prefix of a run folder made by app process `pid`. */
export const runFolderPrefix = (pid: number): string => `${RUN_FOLDER_PREFIX}${pid}-`;
const RUN_FOLDER = /^soft-hearts-codex-(\d{1,10})-[A-Za-z0-9]{6}$/;
const OLD_RUN_FOLDER = /^soft-hearts-codex-[A-Za-z0-9]{6}$/;
/** A tree bigger or deeper than this is not swept (nothing of ours is). */
const MAX_ENTRIES = 10_000, MAX_DEPTH = 32;

/** The folder is not usable (its permissions, a planted or changed file). The reason names no path. */
export class CodexFolderError extends Error {
  constructor(readonly reason: string) { super(`her Codex folder is not usable: ${reason}`); this.name = 'CodexFolderError'; }
}

/** The current user's SID from `whoami /user /fo csv /nh` ("domain\\user","S-1-5-21-…"). */
export function parseWhoamiSid(text: string): string | null {
  const match = /"(S-1-[\d-]+)"\s*$/m.exec(String(text ?? '').trim());
  return match ? match[1]! : null;
}

/** True when the SDDL has a protected DACL whose every entry allows only `userSid`, SYSTEM or Administrators, and one is `userSid`. */
export function daclIsPrivate(sddl: string, userSid: string): boolean {
  const dacl = /D:([A-Z]*)((?:\([^()]*\))+)/.exec(String(sddl ?? ''));
  if (!dacl || !dacl[1]!.includes('P') || !userSid) return false;
  const allowed = new Set([userSid, SYSTEM_SID, ADMINISTRATORS_SID]);
  const aces = [...dacl[2]!.matchAll(/\(([^()]*)\)/g)].map(match => match[1]!.split(';'));
  const sidOf = (ace: string[]) => SDDL_ALIASES[ace[5]!] ?? ace[5]!;
  return aces.length > 0 && aces.every(ace => ace.length === 6 && ace[0] === 'A' && allowed.has(sidOf(ace))) && aces.some(ace => sidOf(ace) === userSid);
}

/** Runs a system command (whoami, icacls) and gives back its exit code and output. */
export type RunCommand = (file: string, args: readonly string[]) => Promise<{ code: number; stdout: string }>;

/** A command run from the brain's launch worker (never on the main thread), at most 20 seconds. */
export function runOffMain(launch: ClaudeLaunch): RunCommand {
  return (file, args) => new Promise(resolve => {
    let stdout = '', done = false;
    const settle = (code: number) => { if (!done) { done = true; clearTimeout(timer); resolve({ code, stdout: stdout.slice(0, 1_000_000) }); } };
    let child: ClaudeChild;
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } settle(1); }, 20_000);
    timer.unref?.();
    try { child = launch(file, args, { cwd: path.dirname(file), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env }); }
    catch { settle(1); return; }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { if (stdout.length < 1_000_000) stdout += chunk; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => {});
    try { child.stdin.end(); } catch { /* closed */ }
    child.once('error', () => settle(1));
    child.once('close', code => settle(typeof code === 'number' ? code : 1));
  });
}

/** Test seams (the app uses none): the platform, the command runner (or the launch it runs through), folders, which pids live. */
export interface FolderGuardDeps {
  platform?: NodeJS.Platform;
  run?: RunCommand;
  launch?: ClaudeLaunch;
  /** Where icacls saves the DACL it reads back (default: the system's temporary folder, the user's own). */
  tmpdir?: string;
  system32?: string;
  /** This app process (default process.pid). */
  pid?: number;
  isAlive?: (pid: number) => boolean;
}

const processAlive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (error) { return (error as { code?: string })?.code === 'EPERM'; } };

/** The folder's identity (device and file index), or '' when it is a link or not a folder. */
async function identityOf(folder: string): Promise<string> {
  const info = await lstat(folder, { bigint: true }).catch(() => null);
  return info && info.isDirectory() && !info.isSymbolicLink() ? `${info.dev}:${info.ino}` : '';
}

/** Makes `root` (created if missing) writable by the current user only, or rejects with a CodexFolderError. */
export async function secureWorkRoot(root: string, deps: FolderGuardDeps = {}): Promise<void> {
  const platform = deps.platform ?? process.platform;
  // A place that cannot be made at all is not a refusal (server.ts goes on to the next place as it always did).
  try { await mkdir(root, { recursive: true, ...(platform === 'win32' ? {} : { mode: 0o700 }) }); }
  catch (error) { if (!await lstat(root).catch(() => null)) throw error; }
  const before = await identityOf(root);
  if (!before) throw new CodexFolderError('it is missing, a link or not a folder');
  if (platform !== 'win32') {
    const info = await lstat(root);
    if (typeof process.getuid === 'function' && info.uid !== process.getuid()) throw new CodexFolderError('another account owns it');
    if ((info.mode & 0o077) !== 0) await chmod(root, 0o700);
    if (((await lstat(root)).mode & 0o077) !== 0) throw new CodexFolderError('its permissions could not be narrowed');
  } else {
    const run = deps.run ?? runOffMain(deps.launch ?? launchClaudeOffMain);
    const system32 = deps.system32 ?? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    const whoami = path.join(system32, 'whoami.exe'), icacls = path.join(system32, 'icacls.exe');
    const sid = parseWhoamiSid((await run(whoami, ['/user', '/fo', 'csv', '/nh'])).stdout);
    if (!sid) throw new CodexFolderError('the current user could not be identified');
    if ((await run(icacls, [root, '/setowner', `*${sid}`])).code !== 0) throw new CodexFolderError('it could not be made ours (another account may own it)');
    const full = (principal: string) => `*${principal}:(OI)(CI)F`;
    if ((await run(icacls, [root, '/inheritance:r', '/grant:r', full(sid), full(SYSTEM_SID), full(ADMINISTRATORS_SID)])).code !== 0) throw new CodexFolderError('its permissions could not be set');
    const saved = path.join(deps.tmpdir ?? os.tmpdir(), `sh-open-acl-${process.pid}-${randomUUID().slice(0, 8)}.txt`);
    let sddl = '';
    try {
      if ((await run(icacls, [root, '/save', saved])).code !== 0) throw new CodexFolderError('its permissions could not be read back');
      sddl = (await readFile(saved)).toString('utf16le');
    } finally { await rm(saved, { force: true }).catch(() => {}); }
    if (!daclIsPrivate(sddl, sid)) throw new CodexFolderError('other accounts can still write it');
  }
  // The same folder all along (not swapped for a link or another folder while it was being secured).
  if (await identityOf(root) !== before) throw new CodexFolderError('it changed while it was being secured');
}

/**
 * The roots this app process already secured, by identity: a root is secured again when it is no longer the same folder (removed and
 * made again by someone else). Owned by one app-server keeper (server.ts).
 */
export class CodexFolderGuard {
  private readonly secured = new Map<string, string>();
  constructor(readonly deps: FolderGuardDeps = {}) {}
  get pid(): number { return this.deps.pid ?? process.pid; }
  isAlive(pid: number): boolean { return (this.deps.isAlive ?? processAlive)(pid); }

  /** `root` made ours alone (once while it stays the same folder), or a CodexFolderError. */
  async secure(root: string): Promise<void> {
    const key = path.resolve(root);
    const known = this.secured.get(key);
    if (known && known === await identityOf(root)) return;
    this.secured.delete(key);
    await secureWorkRoot(root, this.deps);
    this.secured.set(key, await identityOf(root));
  }
}

/** Files (links counted as files) and folders under `folder`, or null when it is a link, not a folder, or too big or deep. */
async function scanTree(folder: string): Promise<{ files: number; folders: number } | null> {
  const top = await lstat(folder).catch(() => null);
  if (!top || top.isSymbolicLink() || !top.isDirectory()) return null;
  const count = { files: 0, folders: 0 };
  const walk = async (dir: string, depth: number): Promise<boolean> => {
    if (depth > MAX_DEPTH) return false;
    let names: string[];
    try { names = await readdir(dir); } catch { return false; }
    for (const name of names) {
      if (count.files + count.folders >= MAX_ENTRIES) return false;
      const info = await lstat(path.join(dir, name)).catch(() => null);
      if (!info) return false;
      if (info.isDirectory() && !info.isSymbolicLink()) { count.folders++; if (!await walk(path.join(dir, name), depth + 1)) return false; }
      else count.files++;
    }
    return true;
  };
  return await walk(folder, 1) ? count : null;
}

/** Removes a link itself (a junction or a symbolic link, to a folder or a file), never what it points at. */
async function removeLink(target: string): Promise<void> {
  try { await unlink(target); } catch { await rmdir(target); }
}

/** Removes `folder` bottom-up with lstat at every step: a link is removed as a link, never followed. True when it is gone. */
export async function removeTree(folder: string, depth = 1): Promise<boolean> {
  if (depth > MAX_DEPTH) return false;
  try {
    for (const name of await readdir(folder)) {
      const entry = path.join(folder, name);
      const info = await lstat(entry);
      if (info.isSymbolicLink()) await removeLink(entry);
      else if (info.isDirectory()) { if (!await removeTree(entry, depth + 1)) return false; }
      else await unlink(entry);
    }
    await rmdir(folder);
    return true;
  } catch { return false; }
}

/**
 * Removes the run folders that app processes no longer running left in `root` (and old-format ones that hold no file). Never this pid's,
 * never a live pid's, never an entry that is itself a link, never anything not named like a run folder. In use or gone: kept for next time.
 */
export async function sweepRunFolders(root: string, guard: Pick<CodexFolderGuard, 'pid' | 'isAlive'>): Promise<{ removed: number; kept: number }> {
  let names: string[];
  try { names = await readdir(root); } catch { return { removed: 0, kept: 0 }; }
  let removed = 0, kept = 0;
  for (const name of names) {
    const match = RUN_FOLDER.exec(name);
    const old = !match && OLD_RUN_FOLDER.test(name);
    if (!match && !old) continue;
    if (match) {
      const owner = Number(match[1]);
      if (owner === guard.pid || guard.isAlive(owner)) continue;
    }
    const full = path.join(root, name);
    const tree = await scanTree(full);
    if (!tree || (old && tree.files > 0)) { kept++; continue; }
    if (await removeTree(full)) removed++; else kept++;
  }
  return { removed, kept };
}

/**
 * Right before the app-server starts: `folder` holds exactly what the app wrote (models.json equal to `catalog`, an empty chat/, the
 * checks' probe-home/) and no link anywhere. Throws a CodexFolderError otherwise.
 */
export async function verifyRunFolder(folder: string, catalog: Buffer): Promise<void> {
  const top = await lstat(folder).catch(() => null);
  if (!top || top.isSymbolicLink() || !top.isDirectory()) throw new CodexFolderError('the run folder is a link or not a folder');
  const expected = [RUN_FOLDER_PARTS.work, RUN_FOLDER_PARTS.catalog, RUN_FOLDER_PARTS.home].sort();
  if ((await readdir(folder)).sort().join('\n') !== expected.join('\n')) throw new CodexFolderError('the run folder does not hold exactly what was written');
  const work = await lstat(path.join(folder, RUN_FOLDER_PARTS.work));
  if (work.isSymbolicLink() || !work.isDirectory() || (await readdir(path.join(folder, RUN_FOLDER_PARTS.work))).length !== 0) throw new CodexFolderError('the work folder is not an empty folder');
  const file = path.join(folder, RUN_FOLDER_PARTS.catalog), info = await lstat(file);
  if (info.isSymbolicLink() || !info.isFile() || !(await readFile(file)).equals(catalog)) throw new CodexFolderError('models.json changed after it was written');
  const home = await scanTree(path.join(folder, RUN_FOLDER_PARTS.home));
  if (!home || await hasLink(path.join(folder, RUN_FOLDER_PARTS.home))) throw new CodexFolderError('a link appeared in the checks\' folder');
}

async function hasLink(dir: string, depth = 1): Promise<boolean> {
  if (depth > MAX_DEPTH) return true;
  for (const name of await readdir(dir)) {
    const info = await lstat(path.join(dir, name));
    if (info.isSymbolicLink()) return true;
    if (info.isDirectory() && await hasLink(path.join(dir, name), depth + 1)) return true;
  }
  return false;
}
