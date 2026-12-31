import path from 'node:path';
import os from 'node:os';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { discoverClaude } from './claude-discovery.mjs';
import { EDITION, SLOT_AGENTS } from '../shared/foundation/edition.mjs';

export function platformTarget(platform, arch) {
  const supported = { win32: ['x64', 'arm64'], darwin: ['x64', 'arm64'], linux: ['x64'] };
  if (!supported[platform]?.includes(arch)) throw new Error(`Unsupported target: ${platform}/${arch}. Use Windows x64, macOS x64/arm64 or Linux x64. Windows arm64 is additional.`);
  return { platform, arch, os: { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[platform] };
}

export function pinnedPnpm(packageManager) {
  const match = /^pnpm@(\d+\.\d+\.\d+)(?:\+sha\d+\.[a-fA-F0-9]+)?$/.exec(packageManager ?? '');
  if (!match) throw new Error('package.json must pin an exact pnpm version.');
  return match[1];
}

export function checkNode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match || Number(match[1]) < 22 || (Number(match[1]) === 22 && Number(match[2]) < 12)) {
    throw new Error('Install Node.js 22.12+ with npm from https://nodejs.org/en/download before running setup.');
  }
}

export async function executableFile(file) {
  try {
    if (!(await stat(file)).isFile()) return false;
    await access(file, constants.X_OK);
    return true;
  } catch { return false; }
}

export async function findOnPath(name, env, isExecutable = executableFile) {
  for (const directory of (env.PATH ?? '').split(path.delimiter)) {
    // Never implicitly search the working directory through an empty PATH item.
    if (!directory) continue;
    const file = path.resolve(directory.replace(/^"|"$/g, ''), name);
    if (await isExecutable(file)) return file;
  }
  return null;
}

// Reference for other platforms: same rules as the Windows side (scripts/claude-discovery.mjs):
// CLAUDE_PATH override (a wrong one stops, no fallback), then PATH, then a finite list of
// official install locations. Metadata only; nothing is executed here.
export async function findUnixClaude(env, options = {}) {
  return discoverClaude({ env, ...options });
}

// Installed and which version, nothing else: runs `claude --version` only. No login check,
// no account files, no model call. A failure is reported as 'unknown', never retried.
export function claudeVersion(file, run = defaultVersionRunner) {
  return run(file).then(
    out => (/\d+\.\d+\.\d+\S*/.exec(String(out)) ?? [null])[0] ?? 'unknown',
    () => 'unknown',
  );
}
function defaultVersionRunner(file) {
  return new Promise((resolve, reject) => {
    execFile(file, ['--version'], { timeout: 10000, windowsHide: true, env: { ...process.env, NO_COLOR: '1', DISABLE_AUTOUPDATER: '1' } },
      (error, stdout) => error ? reject(error) : resolve(stdout));
  });
}

// Only the Claude desktop app's own copy of Claude Code is here (scripts/claude-discovery.mjs 'desktop-bundled'). scripts/setup.ps1
// prints the same sentence (tests/claude-env-launch.test.ts compares them).
export const CLAUDE_DESKTOP_BUNDLED_NEXT_STEP = "Only the Claude desktop app's own copy of Claude Code was found. soft hearts cannot use it: it is not signed in on its own, and soft hearts never uses the desktop app's connection or sign-in. Install the official Claude Code (https://code.claude.com/docs/en/setup) and sign in once by running \"claude\" in a terminal; then chat will work.";

// What the next agent should do when Claude Code is not usable. Written for an agent that
// adapts this script to its own platform; safety floor: docs/PORTING.md section 5.
export function claudeNextStep(status) {
  if (status === 'invalid-override') return 'CLAUDE_PATH points at something that is not an executable file. Fix or unset it; no fallback was selected.';
  if (status === 'desktop-bundled') return CLAUDE_DESKTOP_BUNDLED_NEXT_STEP;
  return 'Claude Code was not found on CLAUDE_PATH, PATH or the usual install folders (~/.local/bin, /opt/homebrew/bin, /usr/local/bin, /usr/bin). Install it from https://code.claude.com/docs/en/setup, or set CLAUDE_PATH to the executable. If you are adapting this script for another platform or model, edit scripts/claude-discovery.mjs and keep the safety floor in docs/PORTING.md section 5. The user logs in themselves by running claude once in a terminal; this script never does.';
}

// Other agents' command lines the install script can recognise (hint only; the app's chat connects to Claude Code).
// To recognise another one, add a row: { id, command, label }.
export const OTHER_AGENTS = Object.freeze([
  { id: 'codex', command: 'codex', label: 'Codex' },
  { id: 'deepseek-harness', command: 'dsh', label: 'DeepSeek Harness' },
]);

// Which of those are on PATH. Only looks up files, never runs them.
export async function findOtherAgents(env, isExecutable = executableFile, table = OTHER_AGENTS) {
  const found = [];
  for (const agent of table) {
    const file = await findOnPath(agent.command, env, isExecutable);
    if (file) found.push({ ...agent, path: file });
  }
  return found;
}

// Plain-words hint for when Claude Code is not found. Never an error: setup goes on either way.
export function otherAgentHint(agents) {
  if (!agents.length) return 'No agent command line was found. Install Claude Code (https://code.claude.com/docs/en/setup), or read docs/PORTING.md to connect another one.';
  const names = agents.map(a => a.label).join(', ');
  return `Found ${names} (${agents.map(a => a.path).join(', ')}). soft hearts chat only connects to Claude Code; to use ${names} instead, follow docs/PORTING.md to swap the interface. Setup continues with the rest.`;
}

export function setupPlan({ platform, arch, nodeVersion, packageManager, args }) {
  platformTarget(platform, arch);
  if (platform === 'win32') throw new Error('On Windows use scripts/setup.ps1 under the current permitted policy. This entry cannot replace a refused PowerShell operation.');
  checkNode(nodeVersion);
  if (args.length > 1 || args.some(arg => !['--check-only', '--no-launch', '--start'].includes(arg))) throw new Error('Usage: node scripts/setup.mjs [--check-only | --no-launch | --start]');
  const version = pinnedPnpm(packageManager);
  if (args.includes('--check-only')) return { version, commands: [], launch: false };
  // A later start (I-272, macOS): the built app as it is, nothing installed or built.
  if (args.includes('--start')) return { version, commands: [], launch: true };
  // As scripts/setup.ps1: install, prepare Electron, type check (a warning only: an error must not keep her from starting), build.
  return {
    version,
    commands: [
      ['install', '--frozen-lockfile'],
      ['run', 'build:app'],
    ],
    typecheck: ['run', 'typecheck'],
    launch: !args.includes('--no-launch'),
  };
}

// A parent Claude Code session's variables (docs/claude/2026-11-25-claude-env-from-session.md): the same lists as
// shared/brain/claude-session-env.ts and scripts/setup.ps1 (tests/setup-platform.test.mjs compares them). Started from inside a
// session (a marker is set), the programs setup starts for the user (the app, "claude auth status") get neither that session's
// own CLAUDE* variables nor its endpoint and credential plumbing; the user's own choices (CLAUDE_USER_VARIABLES) stay. Without a
// marker nothing is removed. Names only: no value is ever printed.
export const CLAUDE_SESSION_MARKERS = Object.freeze(['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', 'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID', 'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_DESKTOP_APP_VERSION', 'CLAUDE_AGENT_SDK_VERSION']);
export const CLAUDE_SESSION_PLUMBING = Object.freeze(['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_BEDROCK_BASE_URL', 'ANTHROPIC_VERTEX_BASE_URL', 'ANTHROPIC_FOUNDRY_BASE_URL', 'ANTHROPIC_FOUNDRY_API_KEY',
  'ANTHROPIC_UNIX_SOCKET', 'CLAUDE_CODE_OAUTH_TOKEN']);
export const CLAUDE_USER_VARIABLES = Object.freeze(['CLAUDE_PATH', 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH', 'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_SKIP_VERTEX_AUTH', 'CLAUDE_CODE_SKIP_FOUNDRY_AUTH']);

/** The variable names to leave out of a child started from setup (sorted); none when no marker is set. */
export function claudeSessionVariables(env) {
  const names = Object.keys(env);
  if (!names.some(name => CLAUDE_SESSION_MARKERS.includes(name.toUpperCase()) && String(env[name] ?? '').trim() !== '')) return [];
  return [...new Set(names.filter(name => {
    const upper = name.toUpperCase();
    const plumbing = CLAUDE_SESSION_PLUMBING.includes(upper) || /^ANTHROPIC_[A-Z0-9_]*(?:_URL|_TOKEN|_KEY|_HEADERS|_SOCKET)$/.test(upper);
    return plumbing || (upper.startsWith('CLAUDE') && !CLAUDE_USER_VARIABLES.includes(upper));
  }))].sort();
}

/** A copy of `env` without those variables, and their names (for one line of output). The given object is not changed. */
export function withoutClaudeSession(env) {
  const dropped = claudeSessionVariables(env);
  const child = { ...env };
  for (const name of dropped) delete child[name];
  return { env: child, dropped };
}

// Read-only, as setup.ps1's Test-ClaudeLogin: asks the official CLI whether it is signed in (`claude auth status`, JSON) without a
// parent session's variables. true / false, or null when it cannot tell. Never prints account details or touches credentials.
export function claudeLoggedIn(file, env, run = defaultStatusRunner) {
  return run(file, withoutClaudeSession(env).env).then(
    out => { try { return Boolean(JSON.parse(String(out)).loggedIn); } catch { return null; } },
    () => null,
  );
}
function defaultStatusRunner(file, env) {
  return new Promise((resolve, reject) => {
    execFile(file, ['auth', 'status'], { timeout: 15000, windowsHide: true, env: { ...env, NO_COLOR: '1', DISABLE_AUTOUPDATER: '1' } },
      (error, stdout) => stdout ? resolve(stdout) : reject(error ?? new Error('no answer')));
  });
}

// `variable`: the variable the app's own discovery reads as "exactly this file" (CLAUDE_PATH for Claude Code; an edition's own, or
// null when its agent has none: then the found program is not passed on and the app looks it up itself).
export function applicationEnvironment(env, nodeExecutable, agentPath, variable = 'CLAUDE_PATH') {
  const child = { ...env, PATH: `${path.dirname(nodeExecutable)}${path.delimiter}${env.PATH ?? ''}` };
  delete child.ELECTRON_RUN_AS_NODE;
  delete child.PSExecutionPolicyPreference;
  if (agentPath && variable) child[variable] = agentPath;
  return child;
}

// I-272 step 1b (the editions on a Mac): which agent this edition's chat uses (shared/foundation/edition.json, the chat slot). Its
// program name is what setup prints, its command what it looks up. The Claude edition keeps every check it had. Another edition's
// agent is only looked up as a file by this shared code and is never started by it (as scripts/setup.ps1: found or not, nothing
// else); what more an edition wants to ask its own agent, it brings itself (editionSetup below).
export const CHAT_AGENT = Object.freeze({ id: SLOT_AGENTS.chat.id, command: SLOT_AGENTS.chat.command, program: SLOT_AGENTS.chat.program });
export const CLAUDE_CODE_COMMAND = 'claude';
const AGENT_COMMAND = /^[a-z0-9][a-z0-9._-]{0,39}$/;

// An agent's program on macOS or Linux, the order the app itself uses (electron/brain/agent-program/discover.ts): PATH, then the
// usual install folders (a Dock or Finder start has only the short system PATH). File metadata only: nothing is run or opened.
export async function findAgentProgram(command, env, options = {}) {
  if (!AGENT_COMMAND.test(command)) return { status: 'missing', path: null };
  const platform = options.platform ?? process.platform;
  const isExecutable = options.isExecutable ?? executableFile;
  const home = options.home ?? env.HOME ?? os.homedir();
  for (const entry of (env.PATH ?? '').split(':')) {
    const folder = entry.replace(/^"|"$/g, '');
    // Never implicitly search the working directory through an empty PATH item.
    if (!folder) continue;
    const candidate = path.posix.resolve(folder, command);
    if (await isExecutable(candidate)) return { status: 'found', path: candidate };
  }
  const usual = [path.posix.join(home, '.local', 'bin', command), ...(platform === 'darwin' ? [`/opt/homebrew/bin/${command}`] : []), `/usr/local/bin/${command}`, `/usr/bin/${command}`];
  for (const candidate of usual) if (await isExecutable(candidate)) return { status: 'found', path: candidate };
  return { status: 'missing', path: null };
}

// An edition's own part of setup on macOS and Linux: scripts/editions/<edition id>/setup-unix.mjs, when the edition has one (the
// Claude edition has none, and an edition without one gets the plain lookup and nothing else). Its default export may hold:
//   find(env, options)   -> { status, path }: where its agent's program is, instead of the plain lookup (file metadata only);
//   pathVariable         the variable its own discovery reads as "exactly this file": setup names it when it is wrong and passes
//                        the found program on in it, as it does CLAUDE_PATH for Claude Code;
//   signedIn(file, env)  -> the lines to print about whether the agent is signed in. This is the one place another edition's agent
//                        may be started during setup, and the edition decides whether its agent's terms allow that.
export async function editionSetup(root, id = EDITION.id, load = file => import(pathToFileURL(file).href)) {
  const file = path.join(root, 'scripts', 'editions', id, 'setup-unix.mjs');
  if (!(await stat(file).then(found => found.isFile(), () => false))) return {};
  return (await load(file)).default ?? {};
}

// Where this edition's chat agent is: Claude Code the way it always was; another agent by its edition's own lookup, or the plain one.
export async function findChatAgent(env, { agent = CHAT_AGENT, own = {}, ...options } = {}) {
  if (agent.command === CLAUDE_CODE_COMMAND) return discoverClaude({ env, ...options });
  return own.find ? own.find(env, options) : findAgentProgram(agent.command, env, options);
}

// The line about another edition's agent: where it is, or what is missing (the sentence scripts/setup.ps1 prints on Windows).
export function chatAgentLine(agent, found, variable = null) {
  if (found.status === 'found') return `${agent.program}: ${found.path}`;
  if (found.status === 'invalid-override') return `${agent.program}: ${variable ?? 'its path variable'} points at something that is not an executable file. Fix or unset it; no fallback was selected.`;
  return `${agent.program} (${agent.command}) was not found. The app can start, but chat needs ${agent.program} installed and signed in (see START-HERE.md).`;
}

// What setup says about this edition's chat agent, and the only places it may start that agent. Claude Code is asked for its
// version and, read-only, whether it is signed in (as before). Another edition's agent is never started from here: one line says
// where its program is or that it is missing, and only the edition's own check, when it brings one, adds more. That check is left
// out of a later start (--start), which only starts her.
export async function chatAgentReport({ agent = CHAT_AGENT, found, env, own = {}, variable = null, start = false,
  otherAgents = () => findOtherAgents(env), version = claudeVersion, loggedIn = claudeLoggedIn }) {
  if (agent.command !== CLAUDE_CODE_COMMAND) {
    const lines = [chatAgentLine(agent, found, variable)];
    if (found.path && own.signedIn && !start) lines.push(...await own.signedIn(found.path, env));
    return lines;
  }
  const lines = [];
  if (found.status === 'missing') lines.push(otherAgentHint(await otherAgents()));
  lines.push(found.path ? `Claude Code: ${found.path} (version ${await version(found.path)})` : `Claude Code: ${found.status}. ${claudeNextStep(found.status)}`);
  const signedIn = found.path ? await loggedIn(found.path, env) : null;
  if (signedIn === true) lines.push('Claude Code reports that you are signed in. Chat will use your own login; this does not prove a reply works yet.');
  else if (signedIn === false) lines.push('Claude Code is installed but not signed in. Sign in once: run "claude" in a terminal and finish the official sign-in (https://code.claude.com/docs/en/setup), then chat will work. The Claude desktop app\'s own sign-in is not used.');
  return lines;
}

export function packagingArguments(platform, arch, args) {
  platformTarget(platform, arch);
  if (args.length === 1 && args[0] === '--dir') return ['--dir', `--${arch}`, '--publish', 'never'];
  const flag = { win32: '--win', darwin: '--mac', linux: '--linux' }[platform];
  const format = { win32: 'portable', darwin: 'zip', linux: 'tar.gz' }[platform];
  if (args.length !== 3 || args[0] !== flag || args[1] !== format || args[2] !== `--${arch}`) {
    throw new Error(`Package on the native target with: node scripts/package.mjs ${flag} ${format} --${arch}. Cross-platform/architecture builds are outside this entry.`);
  }
  return [...args, '--publish', 'never'];
}
