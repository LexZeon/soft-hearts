// The logic of the fake `claude mcp ...` (tests/claude-code-repoint.test.ts and the other link tests), as one pure function over a
// state object. Two things use it, so they cannot drift apart:
//   - tests/fixtures/fake-claude-mcp.mjs: the process entry (reads and writes the JSON file named by FAKE_CLAUDE_STATE, prints, exits);
//   - tests/helpers/fake-claude-inprocess.ts: the same logic over an in-memory state, with no process started.
// Nothing here reads ~/.claude.json or any real setting.
//
// State: { servers: string[], calls: string[][], commands?: {name: launch line}, status?: {name: status},
//   rows?: string[] (extra raw list lines), wrap?: columns (wrap long list rows like Ink), failList?, failAdd?: true | names,
//   failRemove?: names, hang?: ["add:<name>" | "remove:<name>"] (do it, then never exit),
//   env?: {name: ["KEY=value", ...]} (what "--env=" gave; `mcp get` prints it), collide?: {name: launch line} (another entry takes the name just before the next add of it) }.
// The list prints a stdio server the way Claude Code 2.1.316 does: `${name}: ${command} ${args.join(" ")} - ${status}`.

const has = (list, name) => list === true || (Array.isArray(list) && list.includes(name));
const wrapRow = (line, width) => {
  const out = [];
  while (width && line.length > width) {
    const space = line.lastIndexOf(' ', width);
    const cut = space > 0 ? space : width;
    out.push(line.slice(0, cut)); line = line.slice(space > 0 ? cut + 1 : cut);
  }
  out.push(line);
  return out.join('\n');
};

/**
 * One command. Changes `state` (the call is recorded, the servers and commands change) and says what the process would have done:
 * `{ code, stdout, stderr, hang }`. The caller saves the state afterwards (every path of the old fake saved before it ended).
 * `hang`: the change was made, and the process never ends (a timeout after the change).
 */
export function runFake(args, state) {
  state.commands ??= {};
  state.calls.push(args);
  const done = (code, stdout = '', stderr = '', hang = false) => ({ code, stdout, stderr, hang });
  const maybeHang = (operation, name, stdout) => done(0, stdout, '', has(state.hang, `${operation}:${name}`));

  if (args[0] === 'mcp' && args[1] === 'list') {
    if (state.failList) return done(1, '', 'error: not logged in\n');
    if (!state.servers.length && !state.rows?.length) return done(0, 'No MCP servers configured. Use `claude mcp add` to add a server.\n');
    const rows = state.servers.map(name => `${name}: ${state.commands[name] ?? '"C:\\some\\server.exe"'} - ${state.status?.[name] ?? '✓ Connected'}`);
    return done(0, 'Checking MCP server health…\n\n' + [...rows, ...(state.rows ?? [])].map(row => wrapRow(row, state.wrap)).join('\n') + '\n');
  }
  if (args[0] === 'mcp' && args[1] === 'get') {
    // Claude Code 2.1.316's `mcp get`: fixed "  Label: value" lines; Command is the program, Args the rest joined by one space.
    const name = args[2];
    if (state.failGet || !state.servers.includes(name)) return done(1, '', `No MCP server found with name: ${name}\n`);
    const [program, rest] = state.getParts?.[name] ?? [state.commands[name] ?? '"C:\\some\\server.exe"', ''];
    return done(0, [`${name}:`, `  Scope: ${state.getScope ?? 'User config (available in all your projects)'}`, `  Status: ✔ Connected`, '  Type: stdio',
      `  Command: ${program}`, `  Args: ${rest}`, '  Environment:', ...(state.env?.[name] ?? ['ELECTRON_RUN_AS_NODE=1']).map(pair => `    ${pair}`), '', `To remove this server, run: claude mcp remove ${name} -s user`, ''].join('\n'));
  }
  if (args[0] === 'mcp' && args[1] === 'add') {
    // Options before the name, the launch line after `--` (as the real command requires).
    const split = args.indexOf('--');
    const name = args[split - 1];
    if (has(state.failAdd, name)) return done(1, '', 'Error: Invalid configuration\n');
    if (split < 0 || !name || name.startsWith('-')) return done(1, '', 'error: missing name\n');
    // Someone else registers the name just before this add (Codex round 033 B02): theirs stays, this one is refused.
    if (state.collide?.[name] !== undefined) {
      if (!state.servers.includes(name)) state.servers.push(name);
      state.commands[name] = state.collide[name]; delete state.collide[name];
    }
    if (state.servers.includes(name)) return done(1, '', `MCP server ${name} already exists in user config\n`);
    state.servers.push(name);
    state.commands[name] = args.slice(split + 1).join(' ');
    (state.env ??= {})[name] = args.slice(0, split).filter(arg => arg.startsWith('--env=')).map(arg => arg.slice('--env='.length));
    return maybeHang('add', name, `Added stdio MCP server ${name} to user config\n`);
  }
  if (args[0] === 'mcp' && args[1] === 'remove') {
    const name = args[2];
    const scope = args[args.indexOf('--scope') + 1];
    if (scope !== 'user' || !name) return done(1, '', 'error: expected --scope user\n');
    if (has(state.failRemove, name)) return done(1, '', 'Error: could not write the user config\n');
    if (!state.servers.includes(name)) return done(1, '', `No user-scoped MCP server found with name: ${name}\n`);
    state.servers = state.servers.filter(entry => entry !== name);
    delete state.commands[name]; delete state.env?.[name];
    return maybeHang('remove', name, `Removed MCP server "${name}" from user config\n`);
  }
  return done(1, '', `unknown command: ${args.join(' ')}\n`);
}
