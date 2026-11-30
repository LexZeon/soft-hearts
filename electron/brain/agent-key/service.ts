// I-246 shared pieces (item 7, after deep's DeepSeekKeyService and DeepSeekKeyPanel): the API key of an agent the app talks to directly,
// for an edition whose chat-slot agent says `signIn: "api-key"` (shared/foundation/edition.json). The Claude edition signs in through
// the user's own Claude Code and has none of this on screen.
//
// Where the key lives and who sees it:
//   - only in the main process: `<profile>/<agent>-key.json` `{ "version": 1, "keyEncrypted": "<base64>" }`, encrypted with Electron's
//     safeStorage (the box every other saved key goes through). Plaintext is never written, logged or put in a journal;
//   - the settings page only ever learns `{ stored, wanted }` (status/save/clear never return the key, and the page never fills it in);
//   - never through her chat, the internal channel or the edition file (tests/agent-key.test.ts scans the channel's code for this module);
//   - a development run (not packaged) may take it from the main process environment `SOFT_HEARTS_<AGENT>_API_KEY` instead
//     (SOFT_HEARTS_DEEPSEEK_API_KEY for the agent id `deepseek`); a packaged app never reads the environment, only the encrypted file.
//     2026-11-29 (I-261): only the project's own prefixed name. A public install runs from source, which is a development run, and
//     many users already have GEMINI_API_KEY or DEEPSEEK_API_KEY set for other tools: read silently, her chat would have moved onto
//     their paid key (and onto Google's free tier, whose prompts are used to improve its products) without them choosing it.
// No Electron import: the wiring passes safeStorage and `app.isPackaged` (electron/wiring/settings-wiring.ts, agentKeyFromApp below).
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';

/** What the secure storage offers (Electron's safeStorage). */
export interface SecretBox {
  isEncryptionAvailable(): boolean;
  decryptString(value: Buffer): string;
  encryptString(value: string): Buffer;
}

/**
 * The edition block's one plain line for the key section (what the provider does with the chats, where the key comes from), in both
 * interface languages: public words of the edition's own, never the key (electron/brain/edition-blocks.ts EDITION_KEY_NOTES, by agent id).
 */
export interface AgentKeyNote { readonly zh: string; readonly en: string }

/** What the settings page may know: whether a key is stored, whether this edition wants one, and its note when it has one. Never the key. */
export interface AgentKeyStatus { readonly stored: boolean; readonly wanted: boolean; readonly note?: AgentKeyNote }

const AGENT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The file that holds this agent's encrypted key, in the profile folder. */
export function agentKeyFile(agent: string): string {
  if (!AGENT_ID.test(agent)) throw new Error('agent id');
  return `${agent}-key.json`;
}

/** The only environment variable a development run reads for this agent (SOFT_HEARTS_DEEPSEEK_API_KEY for `deepseek`). */
export function agentKeyVariable(agent: string): string {
  if (!AGENT_ID.test(agent)) throw new Error('agent id');
  return `SOFT_HEARTS_${agent.replace(/-/g, '_').toUpperCase()}_API_KEY`;
}

/** A usable key: one line, no spaces, not empty, not huge. null otherwise (the page says why). */
export function usableAgentKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  return key && key.length <= 512 && !/[\s\u0000-\u001f\u007f]/u.test(key) ? key : null;
}

/** The environment's key: only in a development run; a packaged app never reads it. */
export function environmentAgentKey(agent: string, environment: NodeJS.ProcessEnv, packaged: boolean): string | null {
  if (packaged) return null;
  return usableAgentKey(environment[agentKeyVariable(agent)]);
}

interface KeyFile { version: 1; keyEncrypted?: string; updatedAt?: string; clearedAt?: string }

async function readKeyFile(file: string): Promise<KeyFile | null> {
  try {
    const value = JSON.parse(await readFile(file, 'utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as KeyFile : null;
  } catch { return null; }
}

export interface AgentKeyOptions {
  /** The edition-file agent id whose key this is. */
  readonly agent: string;
  /** This edition's chat agent says `signIn: "api-key"`: the page shows the panel and saving is allowed. */
  readonly wanted: boolean;
  /** The profile folder. */
  readonly directory: string;
  readonly secret: SecretBox;
  /** Packaged app: the environment is never read (Electron's app.isPackaged). */
  readonly packaged: boolean;
  readonly environment?: NodeJS.ProcessEnv;
  readonly writeAtomic?: AtomicFileWriter;
  readonly now?: () => number;
  /** The edition block's note for the key section (status only; null or unset: none). */
  readonly note?: () => AgentKeyNote | null | Promise<AgentKeyNote | null>;
}

/** The one place an agent's key is written, cleared and read. The page side (status/save/clear) never returns the key. */
export class AgentKeyService {
  private readonly file: string;
  private readonly write: AtomicFileWriter;
  private readonly now: () => number;
  constructor(private readonly options: AgentKeyOptions) {
    this.file = path.join(options.directory, agentKeyFile(options.agent));
    this.write = options.writeAtomic ?? atomicWriteFile;
    this.now = options.now ?? Date.now;
  }

  private stamp(): string { return new Date(this.now()).toISOString(); }

  private async stored(): Promise<string | null> {
    if (!this.options.secret.isEncryptionAvailable()) return null;
    const encoded = (await readKeyFile(this.file))?.keyEncrypted;
    if (typeof encoded !== 'string' || !encoded) return null;
    try { return usableAgentKey(this.options.secret.decryptString(Buffer.from(encoded, 'base64'))); } catch { return null; }
  }

  /** For the settings page: stored or not, wanted or not. */
  async status(): Promise<AgentKeyStatus> {
    const status = { stored: this.options.wanted && !!(await this.stored()), wanted: this.options.wanted };
    if (!this.options.wanted || !this.options.note) return status;
    let note: AgentKeyNote | null = null;
    try { note = await this.options.note(); } catch { note = null; }
    // Plain words only: two short strings, or nothing.
    return note && typeof note.zh === 'string' && typeof note.en === 'string' ? { ...status, note: { zh: note.zh.slice(0, 400), en: note.en.slice(0, 400) } } : status;
  }

  /** Encrypts and saves a key; the text is never echoed back. Throws a sentence the page shows. */
  async save(value: unknown): Promise<AgentKeyStatus> {
    if (!this.options.wanted) throw new Error('这一版不用填 API Key。');
    const key = usableAgentKey(value);
    if (!key) throw new Error('请填写一行 API Key（不带空格）。');
    if (!this.options.secret.isEncryptionAvailable()) throw new Error('这台电脑的系统加密不可用，API Key 没有保存。');
    const data: KeyFile = { version: 1, keyEncrypted: this.options.secret.encryptString(key).toString('base64'), updatedAt: this.stamp() };
    await mkdir(this.options.directory, { recursive: true });
    await this.write(this.file, JSON.stringify(data, null, 2));
    return { stored: true, wanted: true };
  }

  /** Removes the key (the file keeps only when it was cleared). */
  async clear(): Promise<AgentKeyStatus> {
    if (!this.options.wanted) return { stored: false, wanted: false };
    const now = this.stamp();
    await mkdir(this.options.directory, { recursive: true });
    await this.write(this.file, JSON.stringify({ version: 1, updatedAt: now, clearedAt: now } satisfies KeyFile, null, 2));
    return { stored: false, wanted: true };
  }

  /**
   * The key itself, for the edition's own block in the main process (the request it sends). A development run's environment first,
   * then the encrypted file; null when there is none. Never called for a window, the channel or a journal.
   */
  async key(): Promise<string | null> {
    if (!this.options.wanted) return null;
    return environmentAgentKey(this.options.agent, this.options.environment ?? process.env, this.options.packaged) ?? await this.stored();
  }
}

type AgentKeyHost = (method: string, operation: (...args: any[]) => unknown, controlOnly?: boolean) => void;

/**
 * The three window handlers, control window only. They answer `{ stored, wanted }` and nothing else: the page never gets the key back.
 * Registered on every edition (the IPC shells wait for them); on an edition that does not want a key, saving is refused.
 */
export function registerAgentKeyHandlers(host: AgentKeyHost, service: AgentKeyService): void {
  host('getAgentKey', () => service.status(), true);
  host('setAgentKey', (value: unknown) => service.save(value), true);
  host('clearAgentKey', () => service.clear(), true);
}
