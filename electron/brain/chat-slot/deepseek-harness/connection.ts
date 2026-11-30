// deep edition: default and fallback on one socket (owner, her chat borrows the user's signed-in DeepSeek Harness,
// the direct DeepSeek API with the user's own key stays as the fallback). The edition file names one agent per slot, so this block
// serves `deepseek-harness` and chooses per conversation:
//   - a DeepSeek API key is stored (the shared key entry, electron/brain/agent-key: the settings page's 「改用 API 密钥直连」 section):
//     the direct block;
//   - otherwise: the Harness block.
// So switching is saving or clearing that key: nothing else is stored and no new window call exists. Both blocks keep every rule of
// the board on their own; this only picks one. Pure (the tests pass their own parts).
import type { ChatEngine, ChatEngineOptions } from '../engine';
import type { ChatLine, ChatOpenOptions, ChatSlot } from '../contract';

export interface DeepConnectionParts {
  readonly harness: ChatSlot;
  readonly direct: ChatSlot;
  /** A DeepSeek API key is stored for the fallback (main process only; never the key itself here). */
  useDirect(): Promise<boolean>;
}

/** Which one a conversation would use now. */
export async function deepConnection(parts: Pick<DeepConnectionParts, 'useDirect'>): Promise<'harness' | 'api-key'> {
  try { return (await parts.useDirect()) ? 'api-key' : 'harness'; } catch { return 'harness'; }
}

/** The chooser block on the socket (the Harness block's agent id, help and words: the default's). */
export function createDeepConnectionSlot(parts: DeepConnectionParts, engine?: (slot: ChatSlot, options: ChatEngineOptions) => ChatEngine): ChatSlot {
  const slot: ChatSlot = {
    agent: parts.harness.agent,
    firstResponseMs: parts.harness.firstResponseMs,
    help: parts.harness.help,
    words: parts.harness.words,
    async open(options: ChatOpenOptions): Promise<ChatLine> {
      return (await deepConnection(parts)) === 'api-key' ? parts.direct.open(options) : parts.harness.open(options);
    },
    ...(engine ? { engine: (options: ChatEngineOptions) => engine(slot, options) } : {}),
  };
  return Object.freeze(slot);
}
