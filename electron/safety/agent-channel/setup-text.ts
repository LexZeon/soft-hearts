// Registration text for the control window. Pure, so it is tested without Electron.
import { EDITION, isDevelopmentProfile } from '../../../shared/foundation/edition.mjs';

export interface ShimLaunch { command: string; args: string[]; env: Record<string, string> }

/**
 * The stable and development builds have separate profiles, pipes and tokens, so each registers under its own name. I-246 step 3:
 * the development name is for the edition file's development profile folder (Windows rules: case and trailing dots do not count);
 * every other folder (the stable profile, a test profile) gets the stable name. Until step 3 any folder ending in "-dev" counted.
 */
export function agentServerName(profileDirectory: string): string {
  return isDevelopmentProfile(profileDirectory) ? EDITION.product.channelServers.development : EDITION.product.channelServers.stable;
}

/**
 * The arguments after `claude` that register this edition in the user's Claude Code: options precede the server name,
 * as `claude mcp add` requires; everything after `--` is the launch line. The copyable text and the automatic
 * registration (I-014, agent-channel/claude-code-link.ts) are both built from this one list.
 */
export function registrationArguments(launch: ShimLaunch, name: string): string[] {
  return ['mcp', 'add', '--transport', 'stdio', '--scope', 'user',
    // `--env=K=V`, one value each: Claude Code 2.1.319 lets a bare `--env` take every following word up to the next option, so
    // the server name right after it was read as a second variable and the add failed (x64 install report, 2026-11-09).
    ...Object.entries(launch.env).map(([key, value]) => `--env=${key}=${value}`), name, '--', launch.command, ...launch.args];
}

/**
 * The app's own mark on a registration it makes by itself (2026-12-21, docs/claude/2026-12-21-connector-follow.md): one environment line
 * `claude mcp get` prints. The memory of "this profile registered it" (interconnect.json) lives in the profile folder and is lost when
 * that folder is replaced or restored; the mark stays with the entry. Never in the text to copy: an entry the user adds is the user's.
 */
export const REGISTERED_BY_APP = Object.freeze({ key: 'SOFT_HEARTS_REGISTERED_BY', value: 'app' });

/** registrationArguments as the app itself runs them: with its mark. */
export const ownRegistrationArguments = (launch: ShimLaunch, name: string): string[] =>
  registrationArguments({ ...launch, env: { ...launch.env, [REGISTERED_BY_APP.key]: REGISTERED_BY_APP.value } }, name);

export function setupSnippets(launch: ShimLaunch, name: string): { claudeCode: string; desktopConfig: string } {
  const quote = (value: string) => `"${value.replace(/"/g, '\\"')}"`;
  const env = Object.entries(launch.env).map(([key, value]) => `--env=${key}=${value}`).join(' ');
  return {
    claudeCode: `claude mcp add --transport stdio --scope user ${env} ${name} -- ${[launch.command, ...launch.args].map(quote).join(' ')}`,
    desktopConfig: JSON.stringify({ mcpServers: { [name]: launch } }, null, 2),
  };
}
