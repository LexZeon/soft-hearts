import { helpTopicFor, type ChatAvailabilityView } from '../../shared/brain/chat-availability';
import type { ChatAvailability } from './chat-availability';
import { CLAUDE_CODE_HELP } from './chat-slot/claude-code/descriptor';
import type { ChatSlotHelp } from './chat-slot/contract';

/**
 * The repair buttons of the "needs attention" panel, as fixed operations. None of them takes an argument, none
 * runs a command, and the only things they can open are three addresses: the chat slot's two help pages (I-246 step 2:
 * the plugged block's ChatSlot.help, fixed in code; for Claude Code two pages of its own documentation) and Windows' own
 * network settings page.
 */
export const CLAUDE_SETUP_URL = CLAUDE_CODE_HELP.setup;
export const CLAUDE_NETWORK_CONFIG_URL = CLAUDE_CODE_HELP.networkConfig;
export const NETWORK_SETTINGS_URI = 'ms-settings:network';

export interface ChatAvailabilityHostDeps {
  availability: ChatAvailability;
  /** The plugged chat slot's help pages (electron/wiring/chat-slot-wiring.ts); default the Claude Code block's. */
  help?: ChatSlotHelp;
  /** One small, tool-less Claude call with the current chat model. Resolves when Claude answered; throws otherwise. */
  probe(signal: AbortSignal): Promise<void>;
  /** Electron's shell.openExternal. Only ever called with one of the fixed targets above. */
  openExternal(target: string): Promise<void> | void;
  platform?: NodeJS.Platform;
  timeoutMs?: number;
}

export class ChatAvailabilityHost {
  private checking: Promise<ChatAvailabilityView> | null = null;
  private readonly help: ChatSlotHelp;
  private readonly targets: ReadonlySet<string>;
  constructor(private readonly deps: ChatAvailabilityHostDeps) {
    this.help = Object.freeze({ setup: (deps.help ?? CLAUDE_CODE_HELP).setup, networkConfig: (deps.help ?? CLAUDE_CODE_HELP).networkConfig });
    // A slot's help page is a web page and nothing else (never a file, a program or another settings page).
    for (const page of [this.help.setup, this.help.networkConfig]) if (!/^https:\/\/[^\s/]+\//.test(page)) throw new Error('帮助页只能是网页地址。');
    this.targets = new Set([this.help.setup, this.help.networkConfig, NETWORK_SETTINGS_URI]);
  }

  view(): ChatAvailabilityView { return this.deps.availability.view(); }

  /**
   * "Retry": asks Claude one tiny question. It answers: chat is back (the panel clears). It does not: the
   * panel shows the newest reason. A press while one is running joins it. Nothing is said in the chat.
   */
  retry(): Promise<ChatAvailabilityView> {
    if (this.checking) return this.checking;
    const { availability } = this.deps;
    availability.setChecking(true);
    const run = (async () => {
      try {
        await this.deps.probe(AbortSignal.timeout(this.deps.timeoutMs ?? 45_000));
        availability.success();
      } catch (error) {
        availability.failure(error);
      } finally {
        availability.setChecking(false);
      }
      return availability.view();
    })().finally(() => { this.checking = null; });
    this.checking = run;
    return run;
  }

  /** The guide for the current problem: install and sign-in, or proxies and certificates. */
  async openHelp(): Promise<void> {
    await this.open(helpTopicFor(this.deps.availability.view().kind) === 'network-config' ? this.help.networkConfig : this.help.setup);
  }

  async openNetworkSettings(): Promise<void> {
    if ((this.deps.platform ?? process.platform) !== 'win32') throw new Error('这个设置页只在 Windows 上有。');
    await this.open(NETWORK_SETTINGS_URI);
  }

  private async open(target: string): Promise<void> {
    if (!this.targets.has(target)) throw new Error('不能打开这个地址。');
    await this.deps.openExternal(target);
  }
}

/** The IPC method names, and nothing else, the control window may use. */
export const CHAT_AVAILABILITY_METHODS = ['getChatAvailability', 'retryChatAvailability', 'openClaudeHelp', 'openNetworkSettings'] as const;

/**
 * Registers the four operations through `register` (main.ts passes its control-window-only `host`). Every one
 * refuses any argument at all: there is no parameter a window could use to choose what is opened or run.
 */
export function registerChatAvailabilityIpc(register: (method: string, operation: (...args: unknown[]) => unknown) => void, host: ChatAvailabilityHost): void {
  const fixed = (method: (typeof CHAT_AVAILABILITY_METHODS)[number], operation: () => unknown) =>
    register(method, (...args: unknown[]) => {
      if (args.length) throw new Error('这个操作不接受参数。');
      return operation();
    });
  fixed('getChatAvailability', () => host.view());
  fixed('retryChatAvailability', () => host.retry());
  fixed('openClaudeHelp', () => host.openHelp());
  fixed('openNetworkSettings', () => host.openNetworkSettings());
}
