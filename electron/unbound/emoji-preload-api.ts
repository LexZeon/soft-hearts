/** The standalone emoji in full screen (shared/unbound/emoji.ts): the page gets one at a time and answers whether it showed. Nothing else. */
import { UNBOUND_REQUESTS } from '../../shared/unbound/scene';
import { UNBOUND_EMOJI_EVENT, type UnboundEmojiReport } from '../../shared/unbound/emoji';

export interface UnboundEmojiApi {
  onEmoji(callback: (value: unknown) => void): () => void;
  emojiShown(report: UnboundEmojiReport): Promise<void>;
}
export const UNBOUND_EMOJI_API_KEYS = Object.freeze(['onEmoji', 'emojiShown'] as const);

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;
type Subscribe = <T>(channel: string, callback: (value: T) => void) => () => void;

export function createUnboundEmojiApi(invoke: Invoke, subscribe: Subscribe): UnboundEmojiApi {
  return {
    onEmoji: callback => subscribe(UNBOUND_EMOJI_EVENT, callback),
    emojiShown: report => invoke(UNBOUND_REQUESTS.emojiShown, report) as Promise<void>,
  };
}
