// soft hearts open (I-246 step 7): the internal channel and the user's own Codex, in the 'install' shape (link-slot.ts
// installedChannelLink; I-242).
//
// The agent that installs the app (the user's own Codex, asked by the user) registers the channel in its own settings then, with the
// command below. From then on the app never writes Codex's configuration: at run time it only looks, with one read-only command
// (`codex mcp list --json`), and offers the same command to copy, and the one that removes it. The old open clone's click-to-register
// (soft-hearts-open 3eb32d4, codex-link.ts: `codex mcp add` / `remove` on the user's click) is not carried over; its command lines and
// its reading of Codex's JSON are.
//
// Her chat never reaches this server: her Codex (one app-server kept open) starts every thread with each MCP server Codex lists turned
// off, reports any that still starts as a tool left on, and stops on any tool (electron/brain/chat-slot/codex/, tests/open-codex-*.test.ts).
// Codex specific: the command lines and the JSON reading live here only (handbook/brain-interface.md, the edition's own block).
import type { ChannelLinkSetup, InstalledClient } from '../link-slot';
import type { ShimLaunch } from '../setup-text';

/** The arguments after `codex` that register this server (`--env` takes one KEY=VALUE each; options come before the name). */
export function codexRegistrationArguments(launch: ShimLaunch, name: string): string[] {
  return ['mcp', 'add', ...Object.entries(launch.env).flatMap(([key, value]) => ['--env', `${key}=${value}`]), name, '--', launch.command, ...launch.args];
}

const quote = (value: string) => /^[A-Za-z0-9_./:=@+-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
/** The same as one line the user (or their Codex) can paste into a terminal. */
export function codexSetupLine(launch: ShimLaunch, name: string): string {
  return ['codex', ...codexRegistrationArguments(launch, name)].map(quote).join(' ');
}
/** The line that takes it out of Codex again (断开). */
export function codexRemoveLine(name: string): string {
  return ['codex', 'mcp', 'remove', name].map(quote).join(' ');
}

/** The same entry as a config.toml table, for a user who edits ~/.codex/config.toml by hand, with how to take it out. */
export function codexConfigSnippet(launch: ShimLaunch, name: string): string {
  const s = (value: string) => JSON.stringify(value);
  const env = Object.entries(launch.env);
  return [
    `# 加进 ~/.codex/config.toml（或在终端运行上面那一行）。断开：${codexRemoveLine(name)}，或删掉这一段。`,
    `[mcp_servers.${s(name)}]`, `command = ${s(launch.command)}`, `args = [${launch.args.map(s).join(', ')}]`,
    ...(env.length ? [`env = { ${env.map(([key, value]) => `${s(key)} = ${s(value)}`).join(', ')} }`] : []),
  ].join('\n');
}

/**
 * Whether `codex mcp list --json` names this server, enabled. The text may carry Codex's warnings around the JSON (stderr is read
 * too); anything that is not a list of servers is "cannot tell" (null). Only the names are read: the rest of the user's entries (their
 * environment values included) is never kept or shown.
 */
export function codexListNames(text: string, name: string): boolean | null {
  const start = text.indexOf('[');
  if (start < 0) return null;
  for (let end = text.lastIndexOf(']'); end > start; end = text.lastIndexOf(']', end - 1)) {
    let parsed: unknown;
    try { parsed = JSON.parse(text.slice(start, end + 1)); } catch { continue; }
    if (!Array.isArray(parsed) || !parsed.every(entry => entry && typeof entry === 'object' && typeof (entry as { name?: unknown }).name === 'string')) return null;
    const entry = (parsed as { name: string; enabled?: unknown }[]).find(server => server.name === name);
    return !!entry && entry.enabled !== false;
  }
  return null;
}

/** The user's Codex, looked at only. */
export const CODEX_INSTALLED_CLIENT: InstalledClient = Object.freeze({
  program: 'Codex',
  listArgs: Object.freeze(['mcp', 'list', '--json']),
  listed: codexListNames,
  setup: (launch: ShimLaunch, name: string): ChannelLinkSetup => ({ claudeCode: codexSetupLine(launch, name), desktopConfig: codexConfigSnippet(launch, name) }),
});
