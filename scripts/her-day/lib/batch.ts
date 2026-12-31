// I-287 step 0b: the batch a real model call belongs to, read from the command line. A real call needs a batch name and the batch's
// ceilings (both kinds, 0 for a kind it will not use); without them nothing is called and the message says how to give them.
import { LEGACY_BATCH, type Batch } from './ledger';

export const BATCH_USAGE = '真调用要先给批次：--batch 批次名 --small-limit 小模型最多几次 --chat-limit 聊天模型最多几次（不用的写 0）。批次名用小写字母、数字、短横线；同一个批次名的上限不能中途改大，要多调就起新批次。';

const NAME = /^[a-z0-9][a-z0-9-]{1,40}$/u;
const whole = (text: string | undefined): number | null => (text !== undefined && /^\d{1,3}$/u.test(text) ? Number(text) : null);

/** The batch named on the command line, or the sentence that says what is missing. */
export function parseBatch(args: readonly string[]): { batch: Batch } | { error: string } {
  const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const name = value('--batch'), small = whole(value('--small-limit')), chat = whole(value('--chat-limit'));
  if (!name || small === null || chat === null) return { error: `没给批次，没有调用模型。${BATCH_USAGE}` };
  if (!NAME.test(name)) return { error: `批次名 ${name} 不合格（小写字母、数字、短横线，2 到 41 个字符），没有调用模型。` };
  if (name === LEGACY_BATCH) return { error: `批次名 ${name} 是旧账本留下的历史记录，不能再用，没有调用模型。换一个名字。` };
  return { batch: { name, limits: { small, chat } } };
}
