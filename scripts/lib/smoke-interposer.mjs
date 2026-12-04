// The packaging smoke's interposer (maintainer QA only), moved out of smoke-isolation.mjs on 2026-11-28 (I-246 third batch: that file had
// reached the size limit; gem found it first). smoke-isolation.mjs re-exports it, and it is one of the smoke harness files pinned to the
// trusted updater's bytes (SMOKE_HARNESS_FILES). The pretrial (scripts/pretrial/launcher.mjs), the test environment and the source smokes
// install the same function.
//
// What changed in the move, for editions (docs/claude/2026-11-28-i246-shared-pieces.md, "冒烟和预试用按版本（第三批）"):
//   - `expected.launch`: the argv shape the edition's chat block starts its program with (scripts/lib/smoke-stand-in.mjs `launch`); unset,
//     Claude Code's companion chat argv, exactly as before.
//   - every real agent program is refused, not only Claude Code: by program name (REAL_AGENTS below plus the stand-in's `programs`), on the
//     main thread's child-process functions and on the app's off-main launch (electron/brain/claude-launch CLAUDE_LAUNCH_GUARD). In an
//     isolated profile nothing may start a real agy, Codex, DeepSeek Harness or Claude Code; only the declared stand-in runs.
// This function is passed unchanged to Playwright's actual processes; it must stay self-contained.

/**
 * Turns the app's own chat-program launch into the fake. The app starts its chat program only through its launch hook
 * (electron/brain/claude-launch: from a worker thread, so the main thread never waits for a process to start), which
 * asks `globalThis.__softHeartsClaudeLaunch` first: installed here, it starts `node <fake script>` instead of exactly
 * the owned placeholder with the declared chat argv and shell:false, with the app's own options (sanitized env, empty
 * turn folder, pipes) untouched, through the app's own off-main launch. Any other launch through the hook is refused.
 * The main thread's own child-process functions (the bundled host, esbuild CJS, reads them at call time) and the off-main
 * launch itself (its refusal-only guard) refuse every real agent launch and pass everything else through. Installed only
 * from a harness, after launch, by evaluating in the app's main process: the app itself has no fake transport and no
 * switch that could enable one.
 */
export function installClaudeInterposer(_electron, expected) {
  if (globalThis.__safeSmokeClaude) throw Error('Claude Code interposer already installed.');
  const childProcess = process.getBuiltinModule('node:child_process');
  const paths = process.getBuiltinModule('node:path')[process.platform === 'win32' ? 'win32' : 'posix'];
  const original = childProcess.spawn;
  const key = value => { const resolved = paths.resolve(value); return process.platform === 'win32' ? resolved.toLowerCase() : resolved; };
  const placeholder = key(expected.claudePlaceholder);
  // The packaging smoke keeps the default 8; source smokes (claude-smoke-fixture.mjs) switch characters often and pass more.
  const maxSpawns = Number.isSafeInteger(expected.maxSpawns) && expected.maxSpawns > 0 && expected.maxSpawns <= 256 ? expected.maxSpawns : 8;
  const state = { marker: expected.marker, spawned: [], denied: [], passedThrough: 0, offMainPassed: 0 };
  const deny = reason => { if (state.denied.length < 32) state.denied.push(reason); throw Error('Smoke refused a Claude Code launch: ' + reason); };
  // Real agent programs, whatever this edition plugs in: Claude Code, Codex, Antigravity (agy), Gemini, DeepSeek Harness (dsh), DeepSeek.
  const REAL_AGENTS = ['claude', 'codex', 'agy', 'antigravity', 'gemini', 'dsh', 'deepseek', 'deepseek-harness'];
  const declared = Array.isArray(expected.programs) ? expected.programs.filter(name => typeof name === 'string' && /^[a-z0-9][a-z0-9.-]{0,39}$/.test(name)) : [];
  const names = '(?:' + [...REAL_AGENTS, ...declared].map(name => name.replace(/[.-]/g, '\\$&')).join('|') + ')';
  const programName = new RegExp('^' + names + '(?:\\.(?:exe|cmd|bat|ps1|js|mjs|cjs))?$');
  // A shell or interpreter carrying an agent program in its arguments (cmd /c dsh.cmd, node …\codex.js, powershell -c agy).
  const carrier = /^(?:cmd|powershell|pwsh|bash|sh|wsl|node|wscript|cscript)(?:\.exe)?$/;
  const carried = new RegExp('(?:^|[\\\\/\\s"\'&|])' + names + '(?:\\.(?:exe|cmd|bat|ps1|js|mjs|cjs))?(?=$|[\\s"\'&|])', 'i');
  const base = file => typeof file === 'string' ? paths.basename(file).toLowerCase() : '';
  const realAgent = (file, list) => (typeof file === 'string' && file.length > 0 && key(file) === placeholder)
    || programName.test(base(file))
    || (carrier.test(base(file)) && list.some(value => typeof value === 'string' && carried.test(value)))
    || list.some(value => typeof value === 'string' && /^--(?:input-format|output-format|strict-mcp-config|safe-mode|mcp-config|permission-prompt-tool)$/.test(value));
  const argsOf = value => Array.isArray(value) ? value : [];
  const guarded = (name, call) => function (file, args) {
    // exec/execSync take one command line: it is checked as a shell's argument.
    const list = name === 'exec' || name === 'execSync' ? [String(file ?? '')] : argsOf(args);
    if (!realAgent(name === 'exec' || name === 'execSync' ? 'cmd.exe' : file, list)) { state.passedThrough++; return Reflect.apply(call, this, arguments); }
    deny('not through the app\'s launch hook');
  };
  const guard = guarded('spawn', original);
  const shape = expected.launch ?? { first: '-p', flags: ['--strict-mcp-config'], pairs: [], empty: ['--tools'], turnFolder: '[\\\\/]claude-chat[\\\\/](?:session|turn)-[^\\\\/]+$' };
  const turnFolder = new RegExp(shape.turnFolder);
  const interposer = function claudeLaunch(file, args, options, launch) {
    const list = Array.isArray(args) ? args : [];
    if (!(typeof file === 'string' && file.length > 0 && key(file) === placeholder)) deny('not the owned placeholder');
    const after = flag => list.indexOf(flag) >= 0 ? list[list.indexOf(flag) + 1] : undefined;
    // At most 128 arguments: open's app-server carries every tool switch as its own -c pair (92 arguments; its check 96).
    if (list.length > 128 || !list.every(value => typeof value === 'string') || (shape.first !== null && list[0] !== shape.first)) deny('not the companion chat argv');
    if (!shape.flags.every(flag => list.includes(flag)) || !shape.empty.every(flag => after(flag) === '') || !shape.pairs.every(([flag, value]) => after(flag) === value)) deny('tools or MCP servers not disabled');
    if (!options || typeof options !== 'object' || options.shell !== false || !options.env || typeof options.env !== 'object') deny('unsafe launch options');
    if (typeof launch !== 'function') deny('no launch to route through');
    if (state.spawned.length >= maxSpawns) deny('too many Claude Code processes');
    const env = options.env, envNames = Object.keys(env).map(value => value.toUpperCase());
    const index = state.spawned.length;
    state.spawned.push({ index, model: list.includes('--model') ? list[list.indexOf('--model') + 1] : '', findings: {
      electronRunAsNode: envNames.includes('ELECTRON_RUN_AS_NODE'),
      sessionVariables: envNames.filter(value => value.startsWith('CLAUDE') && value !== 'CLAUDE_CONFIG_DIR').length,
      configDirMatches: env.CLAUDE_CONFIG_DIR === expected.claudeHome,
      noColor: env.NO_COLOR === '1', noAutoUpdater: env.DISABLE_AUTOUPDATER === '1',
      ownedTurnFolder: typeof options.cwd === 'string' && turnFolder.test(options.cwd),
      hidden: options.windowsHide === true,
    } });
    const child = launch(expected.fakeNode, [expected.fakeScript, expected.fakeMarker, paths.join(expected.fakeLog, 'spawn-' + index + '.jsonl'), ...list], options);
    // What the app's side saw of it, for launchesAccountedFor: whether it closed, and whether it ever printed anything. Listeners only.
    const life = { closed: false, printed: 0 };
    Object.defineProperty(state.spawned[index], 'life', { value: life });
    try { child.stdout.on('data', () => { life.printed++; }); child.stderr.on('data', () => { life.printed++; }); child.once('close', () => { life.closed = true; }); }
    catch { /* A child without streams is never taken for one that ended before it ran. */ }
    return child;
  };
  // The off-main launch's guard (electron/brain/claude-launch CLAUDE_LAUNCH_GUARD): only this harness's own fake, routed above, and
  // launches that are no real agent. Refusing throws before the worker is asked to start anything.
  const fakeNode = typeof expected.fakeNode === 'string' && expected.fakeNode ? key(expected.fakeNode) : null;
  const offMainGuard = function launchGuard(file, args) {
    const list = argsOf(args);
    if (fakeNode !== null && typeof file === 'string' && file.length > 0 && key(file) === fakeNode && list[0] === expected.fakeScript && list[1] === expected.fakeMarker) return;
    if (realAgent(file, list)) deny('not through the app\'s launch hook');
    state.offMainPassed++;
  };
  Object.defineProperty(state, 'interposer', { value: interposer });
  Object.defineProperty(state, 'guard', { value: guard });
  Object.defineProperty(childProcess, 'spawn', { value: guard, writable: false, configurable: false, enumerable: true });
  for (const name of ['spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']) {
    if (typeof childProcess[name] === 'function') Object.defineProperty(childProcess, name, { value: guarded(name, childProcess[name]), writable: false, configurable: false, enumerable: true });
  }
  process.getBuiltinModule('node:module').syncBuiltinESMExports?.();
  // The app's launch hook (electron/brain/claude-launch/index.ts CLAUDE_LAUNCH_HOOK; tests/smoke-fake-claude.test.ts checks the name).
  Object.defineProperty(globalThis, '__softHeartsClaudeLaunch', { value: interposer, writable: false, configurable: false, enumerable: false });
  // Its off-main launch's refusal-only guard (CLAUDE_LAUNCH_GUARD; tests/smoke-interposer-editions.test.ts checks the name).
  Object.defineProperty(globalThis, '__softHeartsLaunchGuard', { value: offMainGuard, writable: false, configurable: false, enumerable: false });
  Object.defineProperty(globalThis, '__safeSmokeClaude', { value: state });
}
