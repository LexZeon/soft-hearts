// I-246 shared pieces (item 8, after deep's setup-file.ts, D-016/C-437): `agent-channel-setup.json` in the app's own profile, written
// when the channel starts on an edition whose agent registered the channel at install time (the 'install' shape of link-slot.ts). It
// holds the exact entry for that agent to read and register accurately: the server name, the stdio entry as JSON and as YAML, this
// profile's folder and when it was written. Nothing else, and never a secret:
//   - the channel's token lives in agent-channel.json (credentials.ts) and is never read here;
//   - the launch line's environment may hold ELECTRON_RUN_AS_NODE only; anything else is refused (channelSetupDocument throws), and so
//     is an argument that names a token, so a later change of the launch line cannot leak one into this file
//     (tests/agent-channel-setup-file.test.ts, mutations CSF1-CSF2).
// The Claude edition registers by itself (I-014) and writes no such file.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import type { ChannelLinkMode } from './link-slot';
import type { ShimLaunch } from './setup-text';

export const CHANNEL_SETUP_FILE = 'agent-channel-setup.json';

/** Exactly these fields: no version, no token. */
export interface ChannelSetupDocument {
  readonly serverName: string;
  readonly json: string;
  readonly yaml: string;
  readonly profileDirectory: string;
  readonly updatedAt: string;
}

/** The only environment variable the launch line may carry into the file. */
const ALLOWED_ENV = new Set(['ELECTRON_RUN_AS_NODE']);
/** A flag that would carry a secret on the command line (--token, --api-key=...). A folder name is not a flag. */
const TOKENISH = /^--?[\w-]*(?:token|secret|password|api[-_]?key|bearer)/i;

/** Whether this edition writes the file: only the 'install' shape (the agent that installed the app reads it). */
export function channelSetupWanted(mode: ChannelLinkMode): boolean { return mode === 'install'; }

/** The JSON entry for one stdio server. */
export function serverJson(launch: ShimLaunch, name: string): string {
  return JSON.stringify({ mcpServers: { [name]: launch } }, null, 2);
}

/** The same entry as YAML (JSON quoting is valid YAML for these strings). */
export function serverYaml(launch: ShimLaunch, name: string): string {
  const quote = (value: string) => JSON.stringify(value);
  const lines = ['mcpServers:', `  ${quote(name)}:`, `    command: ${quote(launch.command)}`, '    args:'];
  for (const arg of launch.args) lines.push(`      - ${quote(arg)}`);
  lines.push('    env:');
  for (const [key, value] of Object.entries(launch.env)) lines.push(`      ${quote(key)}: ${quote(value)}`);
  return lines.join('\n');
}

/** The document. Throws when the launch line carries anything that is not plainly safe to write down. */
export function channelSetupDocument(launch: ShimLaunch, name: string, profileDirectory: string, now = Date.now()): ChannelSetupDocument {
  const extra = Object.keys(launch.env).filter(key => !ALLOWED_ENV.has(key));
  if (extra.length) throw new Error(`内部通道的启动条目带了不该写进 ${CHANNEL_SETUP_FILE} 的环境变量：${extra.join(', ')}`);
  if (launch.args.some(arg => TOKENISH.test(arg))) throw new Error(`内部通道的启动条目像是带了口令，没有写 ${CHANNEL_SETUP_FILE}。`);
  return { serverName: name, json: serverJson(launch, name), yaml: serverYaml(launch, name), profileDirectory, updatedAt: new Date(now).toISOString() };
}

/** Writes it atomically under the profile. A failure goes to the caller (the channel still runs). */
export async function writeChannelSetup(options: { profileDirectory: string; launch: ShimLaunch; name: string; now?: number;
  writeAtomic?: AtomicFileWriter }): Promise<ChannelSetupDocument> {
  const document = channelSetupDocument(options.launch, options.name, options.profileDirectory, options.now);
  await mkdir(options.profileDirectory, { recursive: true });
  await (options.writeAtomic ?? atomicWriteFile)(path.join(options.profileDirectory, CHANNEL_SETUP_FILE), JSON.stringify(document, null, 2));
  return document;
}

/** At channel start: writes the file when this edition's link is the 'install' shape; nothing otherwise. Never throws. */
export async function writeChannelSetupIfWanted(mode: ChannelLinkMode, options: Parameters<typeof writeChannelSetup>[0]): Promise<ChannelSetupDocument | null> {
  if (!channelSetupWanted(mode)) return null;
  try { return await writeChannelSetup(options); } catch { return null; }
}
