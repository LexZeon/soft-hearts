// soft hearts gem (I-246 step 5): the internal channel on the user's own Antigravity CLI (`agy`), in the "registered at install time"
// shape (../link-slot.ts installedChannelLink, I-242).
//
// The agent that installed soft hearts gem (the user's own Antigravity, asked by the user) adds the entry to agy's own settings then,
// with the command the panel also shows (`agy mcp add … <name> -- <launch>`). From then on the app never writes agy's configuration: at run
// time it only looks, with the one read-only command `agy mcp list`, and says whether the entry is there. To disconnect, the user (or their
// agy) runs `agy mcp remove <name>`; the panel says so next to a linked entry. The app never runs add or remove.
//
// What is known about agy's commands, from `agy mcp <sub> --help` (agy 1.5.18, 2026-11-26, in the gem clone's M4):
//   agy mcp add [flags] <name> <commandOrUrl> [args...]   flags (`--env KEY=value`, repeatable) before the name; `--` before a command or
//                                                          arguments that begin with '-' (ours has `--profile`)
//   agy mcp list                                           its output format is not documented and was never seen (agyListed reads any
//                                                          sane list and refuses to guess beyond it)
//   agy mcp remove <name>
// Antigravity specific (the brain-interface rule): agy's command lines and its list format live in this file only.
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';
import type { InstalledClient } from '../link-slot';
import type { ShimLaunch } from '../setup-text';

/** The read-only look: the only agy command the app ever runs for the channel. */
export const AGY_LIST_ARGS: readonly string[] = Object.freeze(['mcp', 'list']);

/** `agy mcp add` for this launch: flags first, then the name, then `--` and the launch line. Shown for copying; never run by the app. */
export function agyRegistrationArguments(launch: ShimLaunch, name: string): string[] {
  return ['mcp', 'add', ...Object.entries(launch.env).flatMap(([key, value]) => ['--env', `${key}=${value}`]), name, '--', launch.command, ...launch.args];
}
/** `agy mcp remove`: only ever shown to the user for copying. */
export function agyRemoveArguments(name: string): string[] { return ['mcp', 'remove', name]; }

const quote = (value: string) => /^[\w./:=@\\-]+$/u.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
/** A command line for the user's terminal. */
export const agyCommandLine = (args: readonly string[]) => ['agy', ...args].map(quote).join(' ');

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&');

function inJson(data: unknown, name: string): boolean | null {
  const lookIn = (servers: unknown): boolean | null => {
    if (Array.isArray(servers)) return servers.some(item => item && typeof item === 'object' && (item as Record<string, unknown>).name === name);
    if (servers && typeof servers === 'object') return Object.hasOwn(servers as object, name);
    return null;
  };
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    for (const key of ['mcpServers', 'servers']) if (key in record) return lookIn(record[key]);
  }
  return lookIn(data);
}

/**
 * Whether `agy mcp list` (stdout and stderr together) names this server: JSON lists are read exactly; in text, a line where the name
 * stands as a whole word at the start of a row (`soft-hearts-gem` is not `soft-hearts-gem-dev`, and the name inside a path is not a row).
 * A "no servers" sentence, empty output or a list that never names it: false. Output that says it failed: null (not known).
 */
export function agyListed(output: string, name: string): boolean | null {
  const text = String(output ?? '').replace(ANSI, '').trim();
  if (/^[[{]/u.test(text)) { try { return inJson(JSON.parse(text), name); } catch { /* not JSON after all */ } }
  const row = new RegExp(`^[\\s\\-*•·✓✔✗✘×⚠!│|>⏸⊘]*(?:\\[[^\\]\\n]{0,20}\\]\\s*)?${escape(name)}(?![\\w.-])`, 'u');
  if (text.split(/\r?\n/u).some(line => row.test(line))) return true;
  if (!text || /no (?:mcp )?servers?|not configured|nothing configured|\b0 servers?\b/iu.test(text)) return false;
  return /\b(?:error|unknown (?:command|flag)|usage:|panic|failed)\b/iu.test(text) ? null : false;
}

/** What the panel says next to a linked entry: how to disconnect, by the user's own hand. */
export const agyDisconnectHint = (name: string) => `要断开：在终端运行 ${agyCommandLine(agyRemoveArguments(name))}（soft hearts 自己不会改 Antigravity 的配置）。`;

/**
 * How the panel looks at the user's agy, and what it offers to copy (the add line, the same server as JSON, the remove line). Plugged in by
 * ./edition-clients.ts; the link slot wraps it in the look-only 'install' shape, and a linked entry carries how to disconnect it.
 */
export const AGY_INSTALLED_CLIENT: InstalledClient = Object.freeze({
  program: SLOT_AGENTS.channel.program,
  listArgs: AGY_LIST_ARGS,
  listed: (stdout: string, name: string) => agyListed(stdout, name),
  setup: (launch: ShimLaunch, name: string) => ({
    claudeCode: agyCommandLine(agyRegistrationArguments(launch, name)),
    desktopConfig: JSON.stringify({ mcpServers: { [name]: { command: launch.command, args: launch.args, env: launch.env } } }, null, 2),
  }),
  linkedNote: (name: string) => agyDisconnectHint(name),
});
