// Portable maintainer QA only. Importing this module starts no app or server.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isOwnExecutable } from './app-identity.mjs';
import { FAKE_CLAUDE_MARKER, readFakeClaudeLogs } from './fake-claude.mjs';
import { installClaudeInterposer } from './smoke-interposer.mjs';
import { makeTestHome, testHomeEnvironment } from './test-home.mjs';
import { EDITION } from '../../shared/foundation/edition.mjs';
export { installClaudeInterposer };

// Re-pinned after the Claude fork's profile-folder isolation, and again when the file moved to electron/safety/codex.ts (overhaul parts 2,
// 2026-11-16: its three import paths only; the missing-path/no-fallback branch is unchanged).
export const LOCATOR_SHA256 = '0ffb673f75d7729c57c2f6842909aa33708509fe77db95f0908c7a86e0ecd993';
export const DISCOVERY_SHA256 = '06d2908b534d1c010bcb82e35fb18c0de224b8172ca00fc64237792e4aaf8a95';
// scripts/claude-discovery.mjs: with CLAUDE_PATH set it returns exactly that file, 'invalid-override', or (a path inside the
// Claude desktop app's own copy) 'desktop-bundled', and never searches PATH or the official install folders. The smoke points
// CLAUDE_PATH at an owned placeholder, so review that branch before updating this pin. Re-pinned 2026-11-25 for 'desktop-bundled'
// (docs/claude/2026-11-25-claude-env-from-session.md); the exact-file / no-fallback branch is unchanged.
// Re-pinned 2026-11-26 (docs/claude/2026-11-26-install-small-fixes.md): the Microsoft Store layout joins the 'desktop-bundled' path rule and
// a last-resort evidence check was added after the official locations; the CLAUDE_PATH exact-file / no-fallback branch is byte-identical.
// Re-pinned 2026-11-27 (docs/claude/2026-11-27-i246-step2-chat-slot.md): the program name on PATH and in the official folders comes from
// the edition file's chat slot (`claude` in this edition); the CLAUDE_PATH exact-file / no-fallback branch is byte-identical.
export const CLAUDE_DISCOVERY_SHA256 = 'd15e75a07e7fb77c5019900a854a6953aa7f9ea1dd47d64ca1d08e844f484ba5';
/** Smoke-owned files whose bytes must match the trusted updater's own copies (update-desktop.mjs). */
export const SMOKE_HARNESS_FILES = Object.freeze(['scripts/smoke.mjs', 'scripts/lib/smoke-isolation.mjs', 'scripts/lib/fake-claude.mjs', 'scripts/lib/smoke-stand-in.mjs', 'scripts/lib/smoke-interposer.mjs',
  'scripts/lib/smoke-chat-shape.mjs', 'scripts/lib/test-home.mjs']);
/** I-246: an edition's own stand-in folder (scripts/editions/<id>/: smoke-stand-in.mjs and its fakes) is pinned the same way. None on the Claude edition. */
export async function editionHarnessFiles(root, edition = EDITION) {
  if (edition.slots.chat === 'claude-code') return [];
  const folder = `scripts/editions/${edition.id}`;
  return (await readdir(path.join(root, folder)).catch(() => [])).filter(name => name.endsWith('.mjs')).sort().map(name => `${folder}/${name}`);
}
/** The model the synthetic profile selects; the fake checks it arrives as `--model`. */
export const SMOKE_CLAUDE_MODEL = 'haiku';
// Inert stand-in for CLAUDE_PATH: discovery accepts it, but it is not a program on Windows, and on other systems it
// only exits. The app reaches the fake Claude Code only through installClaudeInterposer.
export const CLAUDE_PLACEHOLDER_TEXT = '#!/bin/sh\n# soft hearts next smoke: CLAUDE_PATH placeholder, never a real Claude Code.\nexit 97\n';
// Variables a parent Claude Code session would leave behind. The packaged app must drop them before starting Claude Code.
export const CLAUDE_SESSION_DECOYS = Object.freeze({ CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'soft-hearts-smoke-decoy' });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (root, file) => { const relative = path.relative(root, file); return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative); };
const osKeys = new Set(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'USERDOMAIN', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA', 'COMMONPROGRAMFILES', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ']);

/** The synthetic profile's chat connection: Claude-only, a fixed alias, no address or key. */
export function fixtureProvider() { return { kind: 'claude', model: SMOKE_CLAUDE_MODEL }; }
export function rejectExternalSmokeFlags(environment) {
  // SOFT_HEARTS_CLAUDE_LIVE would let the unit-test stage spend the user's own Claude quota.
  for (const key of ['MMD_TEST_CODEX', 'MMD_TEST_LOCAL_URL', 'MMD_TEST_LOCAL_MODEL', 'SOFT_HEARTS_CLAUDE_LIVE'])
    assert.ok(!environment[key], 'Default smoke is synthetic only; run separately reviewed external-service QA instead of ' + key + '.');
}
export function operatingSystemEnvironment(parent) {
  const result = {};
  for (const key of Object.keys(parent)) if (osKeys.has(key.toUpperCase())) result[key.toUpperCase()] = parent[key];
  return result;
}
/**
 * The variable an edition's stand-in names for its program's place: `<NAME>_PATH`, never one Node, Electron or the app reads for itself,
 * never one shaped like a credential (inspectRunning refuses those in the app's environment). Throws otherwise.
 */
export function checkedProgramVariable(name) {
  if (typeof name !== 'string' || !/^[A-Z][A-Z0-9]{1,23}_PATH$/.test(name) || /^(?:NODE|ELECTRON|MMD|SOFT|NPM|PNPM|PYTHON|JAVA|LD|DYLD)_/.test(name) || /KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|BEARER|PROXY/.test(name))
    throw new Error(`冒烟用的假程序声明的 programVariable 不行：${String(name).slice(0, 40)}（要像 CODEX_PATH 这样，<程序>_PATH）。`);
  return name;
}
/**
 * I-246 fifth shared batch: the variable an edition's block reads for the folder it works in (its stand-in's workPlaceVariable, e.g. open's
 * thread folder, which the product makes under %PUBLIC%): `<NAME>_WORK_ROOT` or `<NAME>_WORK_DIR`, never one Node, Electron, the app or
 * Codex reads (inspectRunning refuses any other CODEX_ variable), never one shaped like a credential. Throws otherwise.
 */
export function checkedWorkPlaceVariable(name) {
  if (typeof name !== 'string' || !/^[A-Z][A-Z0-9]{1,23}_WORK_(?:ROOT|DIR)$/.test(name) || /^(?:NODE|ELECTRON|MMD|SOFT|NPM|PNPM|PYTHON|JAVA|LD|DYLD|CODEX|CLAUDE)_/.test(name)
    || /KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|BEARER|PROXY/.test(name))
    throw new Error(`冒烟用的假程序声明的 workPlaceVariable 不行：${String(name).slice(0, 40)}（要像 OPEN_WORK_ROOT 这样，<名字>_WORK_ROOT）。`);
  return name;
}
export function childEnvironment(parent, owned, programVariable = 'CLAUDE_PATH', workPlaceVariable = null) {
  for (const key of ['codexHome', 'sentinel', 'claudeHome', 'claudePlaceholder', 'profile', 'localAppData', 'home']) assert.equal(typeof owned?.[key], 'string', 'Owned child path required: ' + key);
  // I-246: another edition's chat block finds its program through its own variable (the stand-in's programVariable, smoke-stand-in.mjs);
  // it points at the same inert placeholder, which only the interposer turns into that edition's fake.
  const program = programVariable === 'CLAUDE_PATH' ? {} : { [checkedProgramVariable(programVariable)]: owned.claudePlaceholder };
  // Fifth batch: and its work folder inside the smoke's own folder (removed with it), never a shared place outside it. None on the Claude edition.
  if (workPlaceVariable !== null) assert.equal(typeof owned.workPlace, 'string', 'Owned child path required: workPlace');
  const place = workPlaceVariable === null ? {} : { [checkedWorkPlaceVariable(workPlaceVariable)]: owned.workPlace };
  // Codex: a missing sentinel. Claude Code: an inert owned placeholder (only the installed interposer turns it into
  // the fake) and an empty owned config folder, so even a wrongly started real CLI would find no login.
  // LOCALAPPDATA: the local pose-sensing components live under it (electron/senses/pose/component-store.ts); the smoke
  // gets its own empty one, so it never cleans up or reads the user's downloaded components.
  // And a user folder of its own (test-home.mjs): %USERPROFILE%, %APPDATA% and the desktop are not the user's either.
  return { ...testHomeEnvironment(operatingSystemEnvironment(parent), owned.home, { localAppData: owned.localAppData }), CODEX_HOME: owned.codexHome, CODEX_PATH: owned.sentinel,
    CLAUDE_PATH: owned.claudePlaceholder, CLAUDE_CONFIG_DIR: owned.claudeHome, ...CLAUDE_SESSION_DECOYS, MMD_DESK_USER_DATA: owned.profile, ...program, ...place,
    // Away from the user's own companion at the bottom right (electron/stage/pet-placement.ts).
    SOFT_HEARTS_TEST_PET_CORNER: 'top-left' };
}
export function assertLocatorBytes(bytes, discoveryBytes, claudeDiscoveryBytes) {
  assert.ok(Buffer.isBuffer(bytes) && Buffer.isBuffer(discoveryBytes) && Buffer.isBuffer(claudeDiscoveryBytes), 'All frozen Codex and Claude Code locator sources are mandatory.');
  assert.equal(sha(bytes), LOCATOR_SHA256, 'Codex host locator changed: review its explicit missing-path/no-fallback branch before updating this QA pin.');
  assert.equal(sha(discoveryBytes), DISCOVERY_SHA256, 'Shared Codex discovery changed: review its explicit missing-path/no-fallback branch before updating this QA pin.');
  assert.equal(sha(claudeDiscoveryBytes), CLAUDE_DISCOVERY_SHA256, 'Claude Code discovery changed: review its CLAUDE_PATH exact-file/no-fallback branch before updating this QA pin.');
}
const locatorSources = source => Promise.all(['electron/safety/codex.ts', 'scripts/codex-discovery.mjs', 'scripts/claude-discovery.mjs'].map(file => readFile(path.join(source, file))));
export function assertSafeDeploymentProof(proof) {
  assert.ok(proof?.version === 1 && proof.safeSmoke === 1 && proof.smokePending !== true
    && Array.isArray(proof.inputs) && proof.inputs.length > 0
    && ['preparedSha256', 'smokeReportSha256'].every(key => typeof proof[key] === 'string' && /^[a-f0-9]{64}$/.test(proof[key])),
  'This candidate lacks the current safe smoke proof. Prepare a new candidate with desktop:update --prepare; existing proofs and desktop deliveries were preserved.');
}
export async function assertSmokeHarnessIdentity(source, trustedRoot, pinned = null) {
  const sourceRoot = await realpath(source), trusted = await realpath(trustedRoot), rows = [];
  for (const file of [...SMOKE_HARNESS_FILES, ...await editionHarnessFiles(trusted)]) {
    const sourceFile = path.join(sourceRoot, file), trustedFile = path.join(trusted, file);
    const reason = 'Source smoke harness differs from this updater. Merge the reviewed safe smoke runner/helper before desktop:update --prepare; no smoke was executed.';
    try {
      assert.ok(inside(sourceRoot, await realpath(sourceFile)) && !(await lstat(sourceFile)).isSymbolicLink(), reason);
      assert.ok(inside(trusted, await realpath(trustedFile)) && !(await lstat(trustedFile)).isSymbolicLink(), reason);
      const expected = sha(await readFile(trustedFile));
      assert.equal(sha(await readFile(sourceFile)), expected, reason);
      rows.push([file, expected]);
    } catch (error) { throw Error(reason, { cause: error }); }
  }
  if (pinned) assert.deepEqual(rows, pinned, 'The trusted smoke harness changed during preparation. Prepare again from a stable source; no smoke was executed.');
  return rows;
}
export function assertSmokeReceipt(receipt, prepared, preparedSha256) {
  assert.ok(receipt?.version === 1 && receipt.status === 'PASS' && receipt.preparedSha256 === preparedSha256, 'Safe smoke did not return a successful receipt for this prepared package.');
  for (const key of ['sourceHash', 'asarSha256', 'executableSha256']) assert.equal(receipt.identity?.[key], prepared[key], 'Smoke package identity differs.');
  if (prepared.entryKind) assert.equal(receipt.identity?.entryKind, prepared.entryKind, 'Smoke product entry identity differs.');
  if (prepared.reusedFrom) assert.equal(receipt.identity?.validationSourceHash, prepared.validationIdentity?.sourceHash, 'Reused app lacks the complete validation identity.');
  // Receipts from the retired HTTP-fixture smoke recorded `serverClosed`; current ones record the fake Claude Code exits.
  const fixtureKey = receipt.cleanup && Object.hasOwn(receipt.cleanup, 'fakeClaudeExited') ? 'fakeClaudeExited' : 'serverClosed';
  for (const key of ['sdkCloseResolved', 'actualMainExited', fixtureKey, 'profileRemoved']) assert.equal(receipt.cleanup?.[key], true, 'Smoke cleanup was not confirmed.');
  assert.equal(receipt.cleanup?.main?.absent, true, 'Actual main exit was not observed.');
}
export async function assertOwnedProfile(owned) {
  const temp = await realpath(os.tmpdir());
  assert.ok(same(await realpath(owned.root), owned.root) && same(path.dirname(owned.root), temp) && path.basename(owned.root).startsWith('soft-hearts-smoke-'));
  assert.ok(same(owned.profile, path.join(owned.root, 'profile')) && same(owned.codexHome, path.join(owned.root, 'codex-home')) && same(owned.sentinel, path.join(owned.root, 'must-not-exist-codex.exe'))
    && same(owned.claudeHome, path.join(owned.root, 'claude-home')) && same(owned.claudePlaceholder, path.join(owned.root, 'claude-placeholder.exe'))
    && same(owned.fakeLog, path.join(owned.root, 'fake-claude')) && same(owned.localAppData, path.join(owned.root, 'local-app-data')), 'Owned child paths changed.');
  for (const name of ['profile', 'codexHome', 'claudeHome', 'fakeLog', 'localAppData']) {
    const directory = owned[name];
    assert.ok(!(await lstat(directory)).isSymbolicLink() && same(await realpath(directory), directory) && same(path.dirname(directory), owned.root), 'Owned profile/home boundary changed.');
  }
  assert.equal(await readFile(path.join(owned.profile, 'smoke-owner.json'), 'utf8'), owned.marker, 'Profile owner changed.');
  assert.deepEqual(await readdir(owned.codexHome), [], 'The scoped Codex home must remain empty.');
  // A real Claude Code would write its settings or login here; the fake never touches it.
  assert.deepEqual(await readdir(owned.claudeHome), [], 'The scoped Claude Code config folder must remain empty.');
  const placeholder = await lstat(owned.claudePlaceholder);
  assert.ok(placeholder.isFile() && !placeholder.isSymbolicLink() && same(await realpath(owned.claudePlaceholder), owned.claudePlaceholder), 'The Claude Code placeholder boundary changed.');
  assert.equal(await readFile(owned.claudePlaceholder, 'utf8'), CLAUDE_PLACEHOLDER_TEXT, 'The Claude Code placeholder changed.');
  try { await lstat(owned.sentinel); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw Error('The must-not-exist Codex locator appeared; no discovery is allowed.');
}
export async function sourceFingerprint(source, inputs) {
  assert.ok(Array.isArray(inputs) && inputs.length > 0 && new Set(inputs).size === inputs.length);
  const rows = [];
  for (const file of [...inputs].sort()) {
    assert.ok(typeof file === 'string' && !path.isAbsolute(file) && !file.includes('\\') && !file.split('/').some(part => part === '..' || part === '.') && !file.includes('\0'));
    const physical = await realpath(path.join(source, file));
    assert.ok(inside(source, physical) && !(await lstat(path.join(source, file))).isSymbolicLink());
    rows.push([file, sha(await readFile(physical))]);
  }
  return sha(JSON.stringify(rows));
}

const maintainerOnly = new Set(['scripts/update-desktop.mjs', 'scripts/pin-delivery.mjs', 'scripts/pin-delivery.d.mts', 'scripts/start-latest.ps1', 'scripts/refresh-desktop-shortcuts.ps1', 'scripts/smoke.mjs', 'scripts/lib/smoke-isolation.mjs', 'scripts/lib/fake-claude.mjs', 'scripts/lib/fake-claude.d.mts', 'scripts/lib/smoke-stand-in.mjs', 'scripts/lib/smoke-stand-in.d.mts', 'scripts/lib/smoke-interposer.mjs', 'scripts/lib/smoke-chat-shape.mjs',
  'scripts/lib/desktop-profiles.mjs']);
export function assertRuntimeSourceEquivalence(oldRows, nextRows) {
  const old = new Map(oldRows), next = new Map(nextRows);
  assert.equal(old.size, oldRows.length); assert.equal(next.size, nextRows.length);
  for (const [file, digest] of [...oldRows, ...nextRows]) {
    assert.ok(typeof file === 'string' && /^[a-f0-9]{64}$/.test(digest));
    if (!file.startsWith('tests/') && !maintainerOnly.has(file)) assert.equal(old.get(file), next.get(file), 'Runtime reuse would change production or its build recipe: ' + file);
  }
}
export async function assertPreparedSourceIdentity(source, proofFile, proof) {
  const validation = proof.validationIdentity;
  if (!proof.reusedFrom) return assert.equal(await sourceFingerprint(source, proof.inputs), proof.sourceHash);
  assert.ok(validation && Array.isArray(validation.inputs) && validation.inputs.some(file => file.startsWith('tests/')));
  assert.equal(await sourceFingerprint(source, validation.inputs), validation.sourceHash);
  const workspace = path.resolve(path.dirname(proofFile), '../../..'), staging = path.join(workspace, '.local', 'desktop-updates');
  const oldFile = path.resolve(workspace, proof.reusedFrom.prepared);
  assert.ok(path.basename(oldFile) === 'prepared.json' && path.dirname(path.dirname(oldFile)) === staging && oldFile !== proofFile);
  const oldBytes = await readFile(oldFile), old = JSON.parse(oldBytes);
  assert.equal(sha(oldBytes), proof.reusedFrom.sha256);
  assert.ok(!old.reusedFrom && old.sourceHash === proof.sourceHash && old.asarSha256 === proof.asarSha256 && old.executableSha256 === proof.executableSha256);
  assert.deepEqual(old.inputs, proof.inputs);
  const oldSource = path.join(path.dirname(oldFile), 'source');
  assert.equal(await sourceFingerprint(oldSource, old.inputs), old.sourceHash);
  const rows = async (base, inputs) => Promise.all(inputs.map(async file => [file, sha(await readFile(path.join(base, file)))]));
  assertRuntimeSourceEquivalence(await rows(oldSource, old.inputs), await rows(source, validation.inputs));
}

// These functions are passed unchanged to Playwright's actual processes; each must stay self-contained.
export function inspectRunning({ app }, expected) {
  const fs = process.getBuiltinModule('module').createRequire(expected.profile + '/smoke-require.cjs')('original-fs');
  const equal = (a, b) => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();
  const profileMatches = equal(fs.realpathSync(app.getPath('userData')), expected.profile);
  const forbidden = Object.keys(process.env).some(key => {
    const name = key.toUpperCase();
    return (name.startsWith('CODEX_') && !['CODEX_HOME', 'CODEX_PATH'].includes(name)) || /PROXY|NODE_OPTIONS|(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|BEARER)(?:_|$)/.test(name);
  });
  return { pid: process.pid, packaged: app.isPackaged, executable: fs.realpathSync(process.execPath), asar: fs.realpathSync(app.getAppPath()), profileMatches,
    markerMatches: profileMatches && fs.readFileSync(expected.profile + '/smoke-owner.json', 'utf8') === expected.marker,
    homeMatches: process.env.CODEX_HOME === expected.codexHome, locatorMatches: process.env.CODEX_PATH === expected.sentinel,
    claudeLocatorMatches: process.env.CLAUDE_PATH === expected.claudePlaceholder, programLocatorMatches: process.env[expected.programVariable ?? 'CLAUDE_PATH'] === expected.claudePlaceholder, claudeHomeMatches: process.env.CLAUDE_CONFIG_DIR === expected.claudeHome,
    profileEnvMatches: process.env.MMD_DESK_USER_DATA === expected.profile, localAppDataMatches: process.env.LOCALAPPDATA === expected.localAppData,
    workPlaceMatches: !expected.workPlaceVariable || (typeof expected.workPlace === 'string' && process.env[expected.workPlaceVariable] === expected.workPlace), forbiddenEnvironment: forbidden };
}
/** The Claude task channels the smoke replaces with refusals (installTaskRefusal). */
export const SMOKE_REFUSED_TASK_METHODS = Object.freeze(['startCodexTask', 'continueCodexTask', 'respondCodexApproval']);
// Installed right after the first window (the app may still be starting its parts then: overhaul step 8). The task refusal is
// not here: it replaces app handlers, so it waits until the app registered them (installTaskRefusal).
export function installMainBoundary({ app, session, desktopCapturer }, expected) {
  if (globalThis.__safeSmokeBoundary) throw Error('Smoke boundary already installed.');
  // Claude-only chat runs through a local process, so the main process has no reason to fetch at all.
  const state = { marker: expected.marker, fetchAttempts: 0, captureAttempts: 0, taskAttempts: 0, taskRefusal: false, taskProbes: 0, browserAttempts: 0, realtimeAttempts: 0, permissions: [], permissionOverflow: false, installedAt: Date.now() };
  const wrapper = async () => { state.fetchAttempts++; throw Error('Smoke blocked a main-process fetch.'); };
  Object.defineProperty(state, 'wrapper', { value: wrapper });
  Object.defineProperty(globalThis, 'fetch', { value: wrapper, writable: false, configurable: false });
  for (const name of ['WebSocket', 'EventSource']) Object.defineProperty(globalThis, name, { value: function () { state.realtimeAttempts++; throw Error('No main realtime connection in default smoke.'); }, writable: false, configurable: false });
  Object.defineProperty(desktopCapturer, 'getSources', { value: async () => { state.captureAttempts++; throw Error('No desktop capture in default smoke.'); }, writable: false, configurable: false });
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, done) => { state.browserAttempts++; done({ cancel: true }); });
  const permission = (kind, value) => { if (state.permissions.length < 64) state.permissions.push({ kind, name: typeof value === 'string' && /^[a-zA-Z-]{1,50}$/.test(value) ? value : 'other', returnedDenied: true }); else state.permissionOverflow = true; };
  session.defaultSession.setPermissionCheckHandler((_contents, value) => { permission('check', value); return false; });
  session.defaultSession.setPermissionRequestHandler((_contents, value, done) => { permission('request', value); done(false); });
  Object.defineProperty(globalThis, '__safeSmokeBoundary', { value: state });
}
/**
 * Replaces the Claude task channels with refusals that count every call: no agent execution in the default smoke. Only after the app
 * registered its own handlers (2026-11-17 candidate smoke: since overhaul step 8 the windows load while the parts still start, and a
 * desk: method then has an IPC shell, electron/wiring/ipc-wiring.ts openIpcShells, until registerQuit closes them; replacing a channel
 * then took the shell, the app's own registration threw "second handler" and the start failed behind a modal error box). The caller
 * (afterAppReady) first waits for a window's call to be answered: that happens only after the whole registration. A call carrying
 * exactly `expected.taskProbe` answers a receipt without counting: the smoke's proof that its refusal is the live handler.
 */
export function installTaskRefusal({ ipcMain }, expected) {
  const state = globalThis.__safeSmokeBoundary;
  if (!state || state.marker !== expected.marker) throw Error('Install the smoke boundary first.');
  if (state.taskRefusal) throw Error('Smoke task refusal already installed.');
  const probe = expected.taskProbe;
  if (typeof probe !== 'string' || probe.length < 16) throw Error('A task probe nonce is required.');
  for (const method of ['startCodexTask', 'continueCodexTask', 'respondCodexApproval']) {
    ipcMain.removeHandler('desk:' + method);
    ipcMain.handle('desk:' + method, (_event, first) => {
      if (first && typeof first === 'object' && first.smokeTaskProbe === probe) { state.taskProbes++; return { smokeTaskRefusal: method }; }
      state.taskAttempts++; throw Error('No agent execution in default smoke.');
    });
  }
  state.taskRefusal = true;
}
// The interposer lives in its own file (pinned with the harness files above); re-exported for the harnesses that import it from here.
export function inspectMainBoundary(_electron, expected) {
  const state = globalThis.__safeSmokeBoundary, descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  if (!state || state.marker !== expected.marker || descriptor?.value !== state.wrapper || descriptor.writable || descriptor.configurable) throw Error('Smoke fetch boundary changed.');
  const claude = globalThis.__safeSmokeClaude, spawn = Object.getOwnPropertyDescriptor(process.getBuiltinModule('node:child_process'), 'spawn');
  const hook = Object.getOwnPropertyDescriptor(globalThis, '__softHeartsClaudeLaunch');
  if (!claude || claude.marker !== expected.marker || spawn?.value !== claude.guard || spawn.writable || spawn.configurable
    || hook?.value !== claude.interposer || hook.writable || hook.configurable) throw Error('Smoke Claude Code interposer changed.');
  return { fetchAttempts: state.fetchAttempts, captureAttempts: state.captureAttempts, taskAttempts: state.taskAttempts, taskRefusal: state.taskRefusal, taskProbes: state.taskProbes,
    browserAttempts: state.browserAttempts, realtimeAttempts: state.realtimeAttempts, permissions: [...state.permissions], permissionOverflow: state.permissionOverflow, installedAt: state.installedAt,
    claude: { spawned: claude.spawned.map(entry => ({ index: entry.index, model: entry.model, findings: { ...entry.findings },
      ended: entry.life ? { closed: entry.life.closed === true, printed: entry.life.printed } : null })), denied: [...claude.denied], passedThrough: claude.passedThrough } };
}
/**
 * The smoke's receipt check (docs/claude/2026-11-27-packaged-smoke-fake-claude-start.md). Every Claude Code launch the interposer counted
 * (`spawned`, from inspectMainBoundary) is accounted for either by its fake's receipt (fake-claude.mjs writes `start` as its first act;
 * `logs` from readFakeClaudeLogs) or as ended before it ran: the app let go of it at once (a throwaway it no longer needed, a quit), the up
 * gate kept every input from it, and it closed having printed nothing, so its fake never got as far as the receipt. A launch still under
 * way, or one that closed after printing without a receipt, is not accounted for; nor is a receipt the count does not know yet.
 */
export function launchesAccountedFor(spawned, logs) {
  const started = [], endedBeforeStart = [], waiting = [];
  for (const entry of spawned) {
    const log = logs.find(spawn => spawn.index === entry.index);
    if (log?.start) started.push(entry.index);
    else if (entry.ended?.closed === true && entry.ended.printed === 0) endedBeforeStart.push(entry.index);
    else waiting.push(entry.index);
  }
  const unknown = logs.filter(log => !spawned.some(entry => entry.index === log.index)).map(log => log.index);
  return { done: waiting.length === 0 && unknown.length === 0, started, endedBeforeStart, waiting, unknown };
}
export function installRendererBoundary() {
  if (window.__safeSmokeRenderer) return;
  const state = { speech: 0, media: [], realtime: 0, mediaAbsent: !navigator.mediaDevices };
  const seals = [];
  const seal = (owner, name, value) => { Object.defineProperty(owner, name, { value, writable: false, configurable: false }); seals.push({ owner, name, value }); };
  if (window.speechSynthesis) seal(window.speechSynthesis, 'speak', () => { state.speech++; throw Error('No system speech in default smoke.'); });
  for (const name of ['WebSocket', 'EventSource']) seal(window, name, function () { state.realtime++; throw Error('No renderer network in default smoke.'); });
  if (navigator.mediaDevices) {
    seal(navigator, 'mediaDevices', navigator.mediaDevices);
    for (const name of ['getUserMedia', 'getDisplayMedia']) seal(navigator.mediaDevices, name,
      async () => { state.media.push(name); throw Error('No physical or display capture in default smoke.'); });
  }
  Object.defineProperty(state, 'seals', { value: seals });
  Object.defineProperty(window, '__safeSmokeRenderer', { value: state });
}
export function inspectRendererBoundary() {
  const state = window.__safeSmokeRenderer;
  if (!state || state.seals.some(({ owner, name, value }) => { const descriptor = Object.getOwnPropertyDescriptor(owner, name); return descriptor?.value !== value || descriptor.writable || descriptor.configurable; })) throw Error('Renderer denial boundary changed.');
  return { speech: state.speech, media: [...state.media], realtime: state.realtime, mediaAbsent: state.mediaAbsent };
}
export async function inspectSenderProvider(expected) {
  const provider = (await window.desktop.getSettings()).provider;
  const nodes = document.querySelectorAll('#provider-model'), node = nodes[0];
  if (nodes.length !== 1 || node.tagName !== 'SELECT') throw Error('Sender controls absent or ambiguous.'); // I-222: the chat model is a select of four choices (was a text box)
  return { hostMatches: provider.kind === expected.kind && provider.model === expected.model, uiMatches: node.value === expected.model };
}

/**
 * What the interposer needs to know of an edition's stand-in (scripts/lib/smoke-stand-in.mjs): the argv shape, how many launches, more
 * program names to refuse, and the variable its block finds its program by. None of it on the Claude edition: the interposer's own defaults.
 */
export function standInExpectations(standIn) {
  return { programVariable: standIn?.programVariable ?? 'CLAUDE_PATH', ...(standIn?.workPlaceVariable ? { workPlaceVariable: standIn.workPlaceVariable } : {}), ...(standIn?.launch ? { launch: standIn.launch } : {}),
    ...(standIn?.maxSpawns ? { maxSpawns: standIn.maxSpawns } : {}), ...(standIn?.programs?.length ? { programs: [...standIn.programs] } : {}) };
}
export async function createSmokeIsolation({ source, executable, proofFile, proofSha256, standIn: chatStandIn = null }) {
  source = await realpath(source); executable = await realpath(executable); proofFile = await realpath(proofFile);
  assert.ok(/^[a-f0-9]{64}$/.test(proofSha256 ?? ''), 'Explicit prepared-proof hash required.');
  assert.ok(same(source, path.join(path.dirname(proofFile), 'source')) && path.basename(proofFile) === 'prepared.json', 'Use a frozen candidate prepared by desktop:update, not a daily entry.');
  const bytes = await readFile(proofFile); assert.equal(sha(bytes), proofSha256);
  const proof = JSON.parse(bytes);
  assert.ok(proof.version === 1 && proof.smokePending === true && /^[a-f0-9]{64}$/.test(proof.sourceHash) && /^[a-f0-9]{64}$/.test(proof.executableSha256), 'A pending package/source identity is required; this is not a smoke result.');
  await assertPreparedSourceIdentity(source, proofFile, proof);
  assertLocatorBytes(...await locatorSources(source));
  assert.ok(inside(path.join(source, 'release'), executable) && isOwnExecutable(executable));
  const asar = await realpath(path.join(path.dirname(executable), 'resources/app.asar'));
  assert.equal(sha(await readFile(executable)), proof.executableSha256); assert.equal(sha(await readFile(asar)), proof.asarSha256);
  if (proof.bundleInputs) assert.equal(await sourceFingerprint(path.dirname(executable), proof.bundleInputs), proof.bundleSha256, 'Complete compiled bundle changed.');
  // The fake runs from the frozen copy that update-desktop already matched to its own (SMOKE_HARNESS_FILES). I-246 shared pieces (item 9):
  // which fake is this edition's chat block's stand-in (scripts/lib/smoke-stand-in.mjs); the fake Claude Code when none is passed.
  const standIn = chatStandIn;
  const fakeScript = path.join(source, ...(standIn?.script ?? 'scripts/lib/fake-claude.mjs').split('/'));
  assert.ok(inside(source, await realpath(fakeScript)) && (await lstat(fakeScript)).isFile(), 'The reviewed fake Claude Code script is required.');
  const root = await realpath(await mkdtemp(path.join(await realpath(os.tmpdir()), 'soft-hearts-smoke-')));
  const owned = { root, profile: path.join(root, 'profile'), codexHome: path.join(root, 'codex-home'), sentinel: path.join(root, 'must-not-exist-codex.exe'),
    claudeHome: path.join(root, 'claude-home'), claudePlaceholder: path.join(root, 'claude-placeholder.exe'), fakeLog: path.join(root, 'fake-claude'),
    localAppData: path.join(root, 'local-app-data'), home: path.join(root, 'home'), ...(standIn?.workPlaceVariable ? { workPlace: path.join(root, 'work-place') } : {}),
    marker: JSON.stringify({ version: 1, nonce: randomUUID(), sourceHash: proof.sourceHash }) };
  for (const directory of [owned.profile, owned.codexHome, owned.claudeHome, owned.fakeLog, owned.localAppData, ...(owned.workPlace ? [owned.workPlace] : [])]) await mkdir(directory);
  makeTestHome(owned.home);
  await writeFile(path.join(owned.profile, 'smoke-owner.json'), owned.marker, { flag: 'wx' });
  await writeFile(owned.claudePlaceholder, CLAUDE_PLACEHOLDER_TEXT, { flag: 'wx', mode: 0o700 });
  const provider = fixtureProvider(), expected = { ...owned, ...provider, fakeNode: process.execPath, fakeScript, fakeMarker: standIn?.marker ?? FAKE_CLAUDE_MARKER, taskProbe: randomUUID(),
    ...standInExpectations(standIn) };
  let mainPid;
  const gone = pid => { try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; } };
  const absent = () => !!mainPid && gone(mainPid);
  const fakeClaude = () => (standIn?.readLogs ?? readFakeClaudeLogs)(owned.fakeLog);
  const fakePids = () => fakeClaude().spawns.map(spawn => spawn.pid).filter(pid => Number.isSafeInteger(pid) && pid > 0);
  return {
    ...owned, provider, proof, executable, asar, resultFile: path.join(path.dirname(proofFile), 'smoke-result.json'),
    environment: () => childEnvironment(process.env, owned, expected.programVariable, expected.workPlaceVariable ?? null),
    async beforeLaunch() { await assertOwnedProfile(owned); assertLocatorBytes(...await locatorSources(source)); },
    async running(instance) {
      await assertOwnedProfile(owned);
      const actual = await instance.evaluate(inspectRunning, expected);
      if (Number.isSafeInteger(actual.pid) && actual.pid > 0) mainPid ??= actual.pid;
      assert.ok(actual.pid === mainPid && actual.packaged && same(actual.executable, executable) && same(actual.asar, asar) && actual.profileMatches && actual.markerMatches
        && actual.homeMatches && (expected.programVariable === 'CODEX_PATH' || actual.locatorMatches) && actual.claudeLocatorMatches && actual.programLocatorMatches && actual.claudeHomeMatches && actual.profileEnvMatches && actual.localAppDataMatches
        && actual.workPlaceMatches && !actual.forbiddenEnvironment,
      'Actual packaged main/profile/environment mismatch.');
      return { mainPid, physicalProfileVerified: true };
    },
    async install(instance) {
      await this.running(instance); await instance.evaluate(installMainBoundary, expected); await instance.evaluate(installClaudeInterposer, expected);
      await instance.context().addInitScript(installRendererBoundary); for (const page of instance.windows()) await page.evaluate(installRendererBoundary);
    },
    /**
     * The task refusal, once the app registered its handlers: `page` (the control window, its bridge loaded) asks getSettings, which
     * answers only after the app's one synchronous registration ran to its end, shells closed (an early call waits in its IPC shell until
     * then; tests/ipc-shells.test.ts checks it on the whole app). Then each refused channel answers the smoke's probe from that window:
     * the refusal is what a window's call reaches.
     */
    async afterAppReady(instance, page) {
      await page.evaluate(() => window.desktop.getSettings());
      await instance.evaluate(installTaskRefusal, expected);
      const answers = await page.evaluate(async ({ methods, probe }) => {
        const result = [];
        for (const method of methods) result.push(await window.desktop[method]({ smokeTaskProbe: probe }).then(value => value?.smokeTaskRefusal ?? null, () => null));
        return result;
      }, { methods: [...SMOKE_REFUSED_TASK_METHODS], probe: expected.taskProbe });
      assert.deepEqual(answers, [...SMOKE_REFUSED_TASK_METHODS], 'The smoke\'s task refusal must be what a window\'s call reaches.');
      const boundary = await instance.evaluate(inspectMainBoundary, expected);
      assert.ok(boundary.taskRefusal && boundary.taskAttempts === 0 && boundary.taskProbes === SMOKE_REFUSED_TASK_METHODS.length, 'Task refusal not in place.');
    },
    /** What the fake Claude Code processes received and did (metadata only; see fake-claude.mjs). */
    fakeClaude,
    fakeClaudeGone: gone,
    /** All fake Claude Code processes ended (each exits when the app closes its stdin or ends it). */
    async waitForFakeClaudeExit(milliseconds = 4000) {
      const end = performance.now() + milliseconds;
      while (!fakePids().every(gone) && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 60));
      return fakePids().every(gone);
    },
    async beforeMessage(instance, page) {
      await this.running(instance); const boundary = await instance.evaluate(inspectMainBoundary, expected);
      assert.equal(boundary.fetchAttempts, 0); assert.equal(boundary.taskRefusal, true, 'The task refusal must be in place before any message.'); assert.deepEqual(boundary.claude.denied, [], 'A Claude Code launch was refused.');
      assert.ok(instance.windows().includes(page) && !page.isClosed());
      const renderer = await page.evaluate(inspectRendererBoundary); assert.equal(renderer.mediaAbsent, false, 'Owned sender index lost its media API.');
      const actual = await page.evaluate(inspectSenderProvider, provider); assert.ok(actual.hostMatches && actual.uiMatches, 'Host and actual sender UI must match the synthetic Claude connection before each message.');
      return { hostAndSenderVerified: true, nonAtomicPreflight: true };
    },
    evidence: instance => instance.evaluate(inspectMainBoundary, expected),
    /** One look at the launches the interposer counted, then at the fakes' receipts (in that order: see launchesAccountedFor). */
    async receipts(instance) { const now = await instance.evaluate(inspectMainBoundary, expected), logs = fakeClaude(); return { now, logs, launches: launchesAccountedFor(now.claude.spawned, logs.spawns) }; },
    mainExit: () => ({ pid: mainPid ?? null, absent: absent(), scope: 'actual-main-only; not full-tree proof' }),
    async waitForMainExit(milliseconds = 4000) { const end = performance.now() + milliseconds; while (!absent() && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 60)); return absent(); },
    async cleanup() { assert.ok(absent(), 'Keep the profile until actual main ESRCH is confirmed.'); await assertOwnedProfile(owned); await rm(root, { recursive: true, force: false }); },
    async finishIdentity() { assert.equal(sha(await readFile(proofFile)), proofSha256); await assertPreparedSourceIdentity(source, proofFile, proof); assert.equal(sha(await readFile(asar)), proof.asarSha256); assert.equal(sha(await readFile(executable)), proof.executableSha256); if (proof.bundleInputs) assert.equal(await sourceFingerprint(path.dirname(executable), proof.bundleInputs), proof.bundleSha256); return { sourceHash: proof.sourceHash, asarSha256: proof.asarSha256, executableSha256: proof.executableSha256, ...(proof.entryKind ? { entryKind: proof.entryKind } : {}), ...(proof.reusedFrom ? { validationSourceHash: proof.validationIdentity.sourceHash } : {}) }; },
  };
}
