// Install and start soft hearts from source on macOS (and, unmaintained, Linux): what scripts/setup.ps1 does on Windows.
//   node scripts/setup.mjs --check-only   look only: system, Node, this edition's agent (Claude Code: and whether it is signed in); nothing is downloaded or written
//   node scripts/setup.mjs                install the dependencies, prepare Electron, type check (warning only), build, start her
//   node scripts/setup.mjs --no-launch    the same without starting her
//   node scripts/setup.mjs --start        a later start: the built app as it is (nothing installed or built), with the development profile
// macOS: run on a real Mac (I-272, Mac step 1, docs/claude/2026-12-03-mac-step1.md). Linux: a reference starting point only, never
// run on a real Linux desktop; keep the safety floor in docs/PORTING.md section 5 when adapting it.
// It never signs in, never asks for or prints a key or account detail, never makes a model call. Claude Code is only asked for its
// version and, read-only, whether it is signed in; another edition's agent (shared/foundation/edition.json, the chat slot) is only
// looked up as a file and never started here, unless that edition brings a check of its own (scripts/setup-platform.mjs
// editionSetup, chatAgentReport). Her profile is the development one (scripts/source-profile.mjs), never the stable one. Downloads
// (npm, pnpm, Electron) stay inside this folder's .local.
import { spawn, execFile } from 'node:child_process';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { setupPlan, findOnPath, applicationEnvironment, platformTarget, withoutClaudeSession,
  CHAT_AGENT, CLAUDE_CODE_COMMAND, editionSetup, findChatAgent, chatAgentReport } from './setup-platform.mjs';
import { prepareSourceProfile } from './source-profile.mjs';
import { PACKAGE_NAME, PRODUCT_NAME } from './lib/app-identity.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const require = createRequire(import.meta.url);
const present = file => access(path.join(root, file)).then(() => true, () => false);
function run(file, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: root, env, stdio: 'inherit', windowsHide: true, shell: false });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`Setup step failed (${signal ?? code}); keep the original output. No retry was attempted.`)));
  });
}

/** A running copy of this source app (the Electron runtime with this folder, not one of its helper processes), or null. */
function runningSourceApp(electron) {
  return new Promise(resolve => execFile('ps', ['-axo', 'pid=,command='], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
    if (error) return resolve(null);
    const line = String(stdout).split('\n').find(row => row.includes(electron) && row.includes(root) && !row.includes('--type='));
    resolve(line ? Number(line.trim().split(/\s+/)[0]) : null);
  }));
}

/** Starts her with the development profile and returns at once; she keeps running after this script and the terminal end. */
async function startSourceApp(env) {
  const electron = require('electron');
  const already = await runningSourceApp(electron);
  if (already) { console.log(`This source app is already running (PID ${already}); no duplicate was launched.`); return; }
  const profile = await prepareSourceProfile(root, env);
  if (profile.message) console.log(profile.message);
  const child = spawn(electron, [root, profile.argument], { cwd: root, env, stdio: 'ignore', detached: true });
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
  child.unref();
  console.log(`Started the ${PRODUCT_NAME} source app (PID ${child.pid}) with the development profile ${profile.directory}.`);
  console.log('She appears in a few seconds; her menu-bar icon (a heart) is at the top right. The stable profile is never used by a source run.');
}

try {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.name !== PACKAGE_NAME || !(await present('pnpm-lock.yaml')) || !(await present('START-HERE.md'))) throw new Error(`Open the complete ${PRODUCT_NAME} source folder.`);
  const plan = setupPlan({ platform: process.platform, arch: process.arch, nodeVersion: process.versions.node, packageManager: pkg.packageManager, args: process.argv.slice(2) });
  const target = platformTarget(process.platform, process.arch);
  if (process.platform === 'darwin' && Number(os.release().split('.')[0]) < 22) throw new Error('This Electron version requires macOS 13 Ventura or later.');
  const session = withoutClaudeSession(process.env);
  // This edition's chat agent (the edition file's chat slot) and, when the edition has one, its own part of setup.
  const claudeEdition = CHAT_AGENT.command === CLAUDE_CODE_COMMAND;
  const own = claudeEdition ? {} : await editionSetup(root);
  const agentVariable = claudeEdition ? 'CLAUDE_PATH' : own.pathVariable ?? null;
  const agent = await findChatAgent(process.env, { own });
  const npm = await findOnPath('npm', process.env);
  console.log(`${PRODUCT_NAME} setup | ${target.os} ${target.arch} | Node ${process.versions.node} | pnpm ${plan.version}`);
  for (const line of await chatAgentReport({ found: agent, env: process.env, own, variable: agentVariable, start: process.argv.includes('--start') })) console.log(line);
  console.log(`npm: ${npm ?? 'missing'} | dependencies: ${await present('node_modules')} | build: ${await present('dist-electron/main.cjs')}`);
  const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (!hasDisplay) console.log('No Linux desktop display session detected. A real desktop is required to launch; --no-launch only prepares sources.');
  const dropped = () => { if (session.dropped.length) console.log(`Started from inside a Claude Code session: these of its variables are not passed on: ${session.dropped.join(', ')}`); };
  if (process.argv.includes('--start')) {
    if (!(await present('dist-electron/main.cjs')) || !(await present('node_modules/electron'))) throw new Error('She is not built in this folder yet: run node scripts/setup.mjs first.');
    if (agent.status === 'invalid-override') throw new Error(`${agentVariable ?? 'The agent path variable'} is invalid; correct that explicit setting before continuing. No fallback was selected.`);
    dropped();
    await startSourceApp(applicationEnvironment(session.env, process.execPath, agent.path, agentVariable));
  } else if (process.argv.includes('--check-only')) {
    console.log('Check only: no downloads, installs, builds, logins, model calls, configuration writes or app launch.');
  } else {
    if (!npm) throw new Error('npm is missing. Install Node.js with npm from the official Node.js download page (https://nodejs.org/en/download).');
    if (plan.launch && !hasDisplay) throw new Error('Run setup from your Linux desktop session or use --no-launch for build preparation.');
    if (agent.status === 'invalid-override') throw new Error(`${agentVariable ?? 'The agent path variable'} is invalid; correct that explicit setting before continuing. No fallback was selected.`);
    dropped();
    const env = {
      ...applicationEnvironment(session.env, process.execPath, agent.path, agentVariable),
      npm_config_cache: path.join(root, '.local', 'npm-cache'),
      npm_config_update_notifier: 'false',
      electron_config_cache: path.join(root, '.local', 'electron-cache'), // the Electron download stays in this folder too
    };
    const pnpm = args => run(npm, ['exec', '--yes', `--package=pnpm@${plan.version}`, '--', 'pnpm', ...args], env);
    await pnpm(plan.commands[0]);
    // Electron installs its binary on demand; prepare it without opening the application.
    await run(process.execPath, ['--input-type=commonjs', '-e', "require('electron')"], env);
    try { await pnpm(plan.typecheck); }
    catch { console.log(`The type check reported errors (see above). She still starts; keep this output and ask ${claudeEdition ? 'Claude' : 'your agent'} to look at it.`); }
    await pnpm(plan.commands[1]);
    if (!plan.launch) console.log('Setup and build complete; no application launched.');
    else await startSourceApp(env);
  }
} catch (error) {
  console.error(`${PRODUCT_NAME} setup: ${error.message}`);
  process.exitCode = 1;
}
