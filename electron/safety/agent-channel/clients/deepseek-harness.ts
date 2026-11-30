// deep edition (after DeepSeek's deepseek-harness-link.ts, C-437; moved onto main's clients table): the internal channel's DeepSeek
// Harness client, in the 'install' shape (../link-slot.ts installedChannelLink). The user's own Harness registered the channel when it
// installed the app (D-016: one `@deepseek-ai/dsh-mcp-client` insert line in its desktop profile's patch file). At run time this only
// reads that one file to tell whether the server is named there, and offers the exact entry to copy. It never runs a Harness command
// (no read-only list command of Harness was verified) and never writes, adds or removes anything in Harness's configuration.
import { homedir } from 'node:os';
import path from 'node:path';
import type { ChannelLinkSetup, InstalledClient } from '../link-slot';
import { serverJson } from '../setup-file';
import type { ShimLaunch } from '../setup-text';

export const HARNESS_PROGRAM = 'DeepSeek Harness';

/** Where D-016 registers MCP servers: the desktop profile's patch file (read only). */
export function harnessPatchFile(home: string = homedir()): string {
  return path.join(home, '.dsh', 'profiles', 'desktop', 'cordis.patch.yml');
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether the patch file names this server: true when a line gives it as an id, a name or a key (`id: soft-hearts-deep`,
 * `soft-hearts-deep:`), false for a readable file that does not, null for an empty or unreadable one. Pure.
 */
export function harnessPatchListed(text: string, name: string): boolean | null {
  if (typeof text !== 'string' || !text.trim()) return null;
  const quoted = `['"]?${escape(name)}['"]?`;
  if (new RegExp(`(?:^|\\n)\\s*(?:-\\s*)?(?:id|name|server|serverName)\\s*:\\s*${quoted}\\s*(?:$|\\n|#)`, 'u').test(text)) return true;
  if (new RegExp(`(?:^|\\n)\\s*(?:-\\s*)?${quoted}\\s*:`, 'u').test(text)) return true;
  return false;
}

/** What the panel offers to copy: the stdio entry as JSON (the YAML form is in agent-channel-setup.json). The app never runs it itself. */
export function harnessSetup(launch: ShimLaunch, name: string): ChannelLinkSetup {
  const json = serverJson(launch, name);
  return { claudeCode: json, desktopConfig: json };
}

/** The channel client for DeepSeek Harness: one read-only file, no command. */
export function deepseekHarnessClient(home: string = homedir()): InstalledClient {
  return {
    program: HARNESS_PROGRAM,
    listArgs: null,
    configFile: { path: harnessPatchFile(home), listed: harnessPatchListed },
    setup: harnessSetup,
  };
}
