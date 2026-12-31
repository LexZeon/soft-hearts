// I-246 step 3: the channel's link slot (brain interface 3-1 to 3-3): how this edition connects the internal channel to the user's
// own agent. One interface, two shapes:
//   'self'     the app registers the channel in the user's agent by itself. The Claude edition: once while 三方互通 is on, and it
//              points its own registration at each new version (I-014; electron/safety/agent-channel/claude-code-link.ts, unchanged).
//   'install'  the agent that installed the app (the user's own agent, asked by the user) registered the channel then; from then on
//              the app never writes another client's configuration (I-242).
//              At run time it may only look (one read-only command, or reading one file) and show the entry to copy.
// Which one an edition gets: the agent plugged into the channel slot of the edition file. An agent with its own 'self' link is listed in
// the clients table (clients/index.ts; a branch adds its own InstalledClient in clients/edition-clients.ts); every other agent gets the
// generic 'install' entry. Every 'install' link cannot write.
//
// The contract both keep (tests/channel-link-slot.test.ts runs it against each, with a fake agent and fake file and command ports):
//   - only this one channel is registered (at most one entry for it is left, under its own name);
//   - a same-named entry someone else made is never changed or removed by itself;
//   - the 'install' shape runs nothing but its read-only look and writes no file, whatever it is asked (重新接上 included).
// No Electron import: the wiring (electron-wiring.ts) finds the user's agent program and passes its runner.
import type { AgentClaudeCodeLink } from '../../../shared/safety/agent-channel';
import { SLOT_AGENTS } from '../../../shared/foundation/edition.mjs';
import { readFile } from 'node:fs/promises';
import { programWordForTerminal } from '../../brain'; // the brain's front door, not its inner file (the layer check counts those)
import { autoLinkAllowed, type ClaudeCodeRunner } from './claude-code-link';
import { channelClients, type ChannelClientEntry } from './clients';
import { agentServerName, type ShimLaunch } from './setup-text';

export type ChannelLinkMode = 'self' | 'install';
/** The copyable text the panel shows: a command for the agent's own terminal, and a JSON entry for clients configured by a file. */
export interface ChannelLinkSetup { claudeCode: string; desktopConfig: string }

export interface ChannelLinkRequest {
  name: string;
  launch: ShimLaunch;
  profileDirectory: string;
  appDataDirectory: string;
  /** 「重新接上」: the user asked again. A 'self' link may then add back what the user removed; an 'install' link still only looks. */
  force: boolean;
  /** This profile registered `name` by itself before (InterconnectStore.autoRegistered). */
  registeredBefore: boolean;
  /** A re-point of `name` was started and not finished (InterconnectStore.repointing). */
  repointPending: boolean;
  /** Write-ahead mark of a re-point (true before its first change, false once nothing is left over); false when it could not be written. */
  journal(pending: boolean): Promise<boolean>;
  /** The user's agent program, run without a shell; null when it was not found. */
  runner: ClaudeCodeRunner | null;
  env?: NodeJS.ProcessEnv;
}

export interface ChannelLink {
  readonly mode: ChannelLinkMode;
  /** The server name for this profile: the development name for the edition's development profile folder, the stable name otherwise. */
  serverName(profileDirectory: string): string;
  /**
   * What the panel offers to copy. `program`: what a terminal needs typed for the agent's program when its bare command would not be
   * found there (the full path the app found: a Mac whose only copy sits inside a desktop app); absent: the bare command.
   */
  setup(launch: ShimLaunch, name: string, program?: string): ChannelLinkSetup;
  /** Looks (and, for 'self', registers or re-points): what the panel says. Never throws for a failed command. */
  link(request: ChannelLinkRequest): Promise<AgentClaudeCodeLink>;
}

/** How an agent whose channel was registered at install time can be looked at. Nothing here can write. */
export interface InstalledClient {
  /** The program's name in sentences (「你的 X」). */
  readonly program: string;
  /** Read-only: the arguments that list the agent's servers; null when the app cannot ask the program. */
  readonly listArgs: readonly string[] | null;
  /** Whether that list names this server; null when the output is not a list. */
  listed?(stdout: string, name: string): boolean | null;
  /**
   * Read-only: a configuration file the agent keeps its servers in, and how to tell whether it names this server. `others`: when
   * that file cannot be read (the agent is installed in another form that has no such file), the other files it may keep them in:
   * the server counts as named when one of them names it, as absent when at least one could be read and none does.
   */
  readonly configFile?: { readonly path: string; readonly others?: () => Promise<readonly string[]>; listed(text: string, name: string): boolean | null };
  /**
   * What the user (or their agent) would run or paste to register it again; shown for copying, never run by the app. `program`:
   * given only when the agent's bare command would not be found in a terminal: the full path to write in its place.
   */
  setup(launch: ShimLaunch, name: string, program?: string): ChannelLinkSetup;
  /** Said after 「已接上」 (how to take it out again, in the agent's own terminal); never run by the app. */
  linkedNote?(name: string): string;
}

/** The only file access an 'install' link gets: reading. */
export interface ChannelLinkFiles { readFile(file: string): Promise<string> }

export const INSTALLED_LINK_TEXT = Object.freeze({
  skipped: (program: string) => `这是测试用的配置目录，不会去看你的 ${program}。`,
  missing: (program: string) => `没找到你的 ${program}。内部通道是安装时由你的 ${program} 接上的；装好后重新打开 soft hearts，或者照下面的条目让它再接一次。`,
  linked: (program: string, name: string) => `已接上你的 ${program}（${name}）。`,
  absent: (program: string, name: string) => `你的 ${program} 里现在没有 ${name}。它是安装时由你的 ${program} 接上的，soft hearts 自己不改它的配置；要再接上，请让你的 ${program} 照下面的条目重新登记一次。`,
  unknown: (program: string, name: string) => `看不出你的 ${program} 里有没有 ${name}。它是安装时由你的 ${program} 接上的，soft hearts 自己不改它的配置；用不了时，请让你的 ${program} 照下面的条目重新登记一次。`,
});

const LOOK_TIMEOUT_MS = 60_000;

/** The agent's usual file could not be read: its other files, read only. True when one names the server, false when one could be read and none does. */
async function listedElsewhere(config: NonNullable<InstalledClient['configFile']>, files: ChannelLinkFiles, name: string): Promise<boolean | null> {
  let seen: boolean | null = null;
  for (const file of await config.others!().catch(() => [])) {
    const text = await files.readFile(file).catch(() => null);
    const here = text === null ? null : config.listed(text, name);
    if (here === true) return true;
    if (here === false) seen = false;
  }
  return seen;
}

/** The 'install' shape: it looks once (a read-only command or one file) and says what it saw; it never registers, changes or removes. */
export function installedChannelLink(client: InstalledClient, files: ChannelLinkFiles | null = null): ChannelLink {
  return {
    mode: 'install',
    serverName: profileDirectory => agentServerName(profileDirectory),
    setup: (launch, name, program) => client.setup(launch, name, program),
    async link(request) {
      const { name } = request, program = client.program;
      const view = (state: AgentClaudeCodeLink['state'], message: string): AgentClaudeCodeLink => ({ state, name, message, registers: 'install' });
      if (!autoLinkAllowed(request.profileDirectory, request.appDataDirectory, request.env)) return view('skipped', INSTALLED_LINK_TEXT.skipped(program));
      let seen: boolean | null = null, looked = false;
      if (client.listArgs && client.listed) {
        if (!request.runner) return view('missing', INSTALLED_LINK_TEXT.missing(program));
        const listed = await request.runner(client.listArgs, LOOK_TIMEOUT_MS).catch(() => null);
        looked = true;
        seen = listed && listed.code === 0 ? client.listed(`${listed.stdout}\n${listed.stderr}`, name) : null;
      }
      if (seen === null && client.configFile && files) {
        const text = await files.readFile(client.configFile.path).catch(() => null);
        looked = true;
        seen = text === null ? null : client.configFile.listed(text, name);
        if (text === null && client.configFile.others) seen = await listedElsewhere(client.configFile, files, name);
      }
      if (!looked && !request.runner) return view('missing', INSTALLED_LINK_TEXT.missing(program));
      if (seen === true) return view('linked', INSTALLED_LINK_TEXT.linked(program, name) + (client.linkedNote?.(name) ?? ''));
      if (seen === false) return view('removed', INSTALLED_LINK_TEXT.absent(program, name));
      return view('unverified', INSTALLED_LINK_TEXT.unknown(program, name));
    },
  };
}

/**
 * What `setup` is given as `program` (I-272 step 1b): nothing for a 'self' link (it registers by itself and its line is its own), and
 * nothing while the agent's bare command is what a terminal would find; otherwise the full path the app found. Windows: always nothing.
 */
export function setupProgramWord(mode: ChannelLinkMode, command: string, found: string | null | undefined,
  options: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}): string | undefined {
  if (mode !== 'install') return undefined;
  const word = programWordForTerminal(command, found, options);
  return word === command ? undefined : word;
}

/** The entry for an agent the app knows nothing about: it cannot look, and offers the stdio server as JSON to paste. */
export function genericInstalledClient(program: string): InstalledClient {
  return {
    program, listArgs: null,
    setup: (launch, name) => {
      const json = JSON.stringify({ mcpServers: { [name]: launch } }, null, 2);
      return { claudeCode: json, desktopConfig: json };
    },
  };
}

/** The file access the app gives an 'install' link: reading one file, nothing else (there is no write method to call). */
export const READ_ONLY_CHANNEL_FILES: ChannelLinkFiles = Object.freeze({ readFile: (file: string) => readFile(file, 'utf8') });

/**
 * This edition's link (I-246 shared pieces, item 1): the channel slot's agent's entry in the clients table (clients/index.ts: the
 * Claude edition's own 'self' link, or an edition's InstalledClient in the 'install' shape), or the generic 'install' entry.
 */
export function channelLinkFor(agent: { readonly id: string; readonly program: string } = SLOT_AGENTS.channel,
  clients: readonly ChannelClientEntry[] = channelClients(), files: ChannelLinkFiles = READ_ONLY_CHANNEL_FILES): ChannelLink {
  const entry = clients.find(item => item.agent === agent.id);
  if (entry && 'self' in entry) return entry.self;
  return installedChannelLink(entry ? entry.installed : genericInstalledClient(agent.program), files);
}
