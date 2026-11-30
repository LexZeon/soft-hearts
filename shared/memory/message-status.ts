import type { MemoryMessageStatus } from './memory';

/**
 * The line a person reads for the state of one stored message in the memory detail. The stored value is an English word
 * (streaming, complete, ...) that is not meant for the screen; this maps each one to Chinese wording that the interface
 * copy table (shared/foundation/ui-copy.memory-notes.en.ts) translates. A value from a newer or older store that is not
 * in the table reads as nothing rather than as a raw word.
 */
export const MESSAGE_STATUS_LINE: Readonly<Record<MemoryMessageStatus, string>> = {
  streaming: '还在写',
  complete: '完整',
  stopped: '写到一半停了',
  error: '出错了',
  interrupted: '被新的消息打断',
};

export function messageStatusLine(status: string): string {
  return Object.prototype.hasOwnProperty.call(MESSAGE_STATUS_LINE, status) ? MESSAGE_STATUS_LINE[status as MemoryMessageStatus] : '';
}
