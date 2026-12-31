// I-266 (the plan's text approved "做"):
// she picked an emoji in her own state tail, and 「只在玩闹的时候发」 is on: haiku is asked once whether this exchange is playful, and only its
// yes lets the emoji out. Asked only then (no emoji picked, or the switch off: no call). On the reactions' warm haiku when it is free
// (route.ts), else a one-off call. A new message, or the host's own time limit, drops it: an emoji never comes late.
// A turn whose book the haiku keeps is not asked twice: its own question says it (shared/stage/single-emoji.ts emojiFieldSentence).
import type { SpeakOnlyAsk } from './judge-host';

/** haiku's fixed system prompt (constant app text). */
export const PLAYFUL_SYSTEM = '你替一个桌面陪伴角色看气氛。每次给你：用户刚说的一句话、她刚说完的回答。你只判断这一来一回是不是在玩闹：互相逗、开玩笑、斗嘴、撒娇耍赖、闹着玩都算；认真说事、难过、生气、担心、安慰、平常问答、单纯高兴或想念都不算；拿不准就算不是。只输出yes或no，不写别的字，不调用任何工具。';
/** The longest message / reply handed over (characters). */
export const PLAYFUL_TEXT_MAX = 600;
export const PLAYFUL_TIMEOUT_MS = 6_000;
/** Memory only, like the mood book's own cap (judge-host.ts). */
export const PLAYFUL_DAILY_CAP = 400;

export interface PlayfulExchange { user: string; reply: string; /** Who replied. */ characterId?: string }
const line = (value: string) => { const chars = [...value.replace(/\s+/gu, ' ').trim()]; return chars.length > PLAYFUL_TEXT_MAX ? chars.slice(0, PLAYFUL_TEXT_MAX).join('') + '…' : chars.join(''); };

export function playfulPrompt(exchange: PlayfulExchange): string {
  return `用户：${line(exchange.user)}\n她：${line(exchange.reply)}\n是不是在玩闹？只输出yes或no。`;
}
/** As a second step on the reactions' warm haiku: that process was started with another system prompt (as judge.ts speakOnlyWarmStepPrompt). */
export function playfulWarmStep(prompt: string): string {
  return `【看气氛】这一步不是反应判定：她已经说完了，不挑反应，不写event和reactions。${PLAYFUL_SYSTEM}\n${prompt}`;
}
/** Exactly yes or no (any case, a full stop or quotes around it); anything else is no answer. */
export function playfulAnswer(text: unknown): boolean | null {
  const word = typeof text === 'string' ? /^["'“‘`]?(yes|no)["'”’`]?[.。!！]?$/iu.exec(text.trim())?.[1]?.toLowerCase() : undefined;
  return word === 'yes' ? true : word === 'no' ? false : null;
}

export interface PlayfulGateOptions { timeoutMs?: number; dailyCap?: number; clock?: () => number; localDate?: (ms: number) => string }

/** One question at a time; a newer one, or `drop`, ends the one that runs. */
export class PlayfulGate {
  private running: AbortController | null = null;
  private day = '';
  private count = 0;
  constructor(private readonly ask: SpeakOnlyAsk, private readonly options: PlayfulGateOptions = {}) {}

  drop(): void { this.running?.abort(); this.running = null; }

  /** haiku's yes or no; null: dropped, failed, too slow, today's cap, or no yes and no no. */
  async playful(exchange: PlayfulExchange): Promise<boolean | null> {
    this.drop();
    const now = (this.options.clock ?? Date.now)(), day = (this.options.localDate ?? (ms => new Date(ms).toDateString()))(now);
    if (day !== this.day) { this.day = day; this.count = 0; }
    if (this.count >= (this.options.dailyCap ?? PLAYFUL_DAILY_CAP)) return null;
    this.count++;
    const controller = this.running = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? PLAYFUL_TIMEOUT_MS);
    (timer as { unref?: () => void }).unref?.();
    try {
      const gone = new Promise<null>(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true }));
      const answer = await Promise.race([this.ask(playfulPrompt(exchange), PLAYFUL_SYSTEM, controller.signal, exchange.characterId), gone]);
      if (controller.signal.aborted || answer === null) return null;
      return playfulAnswer(typeof answer === 'object' ? answer.text : answer);
    } catch { return null; }
    finally { clearTimeout(timer); if (this.running === controller) this.running = null; }
  }
}
