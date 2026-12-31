// 猜拳: the last match of each character, in memory only, so that she knows how it went: told once, on the user's next message
// (RpsHost.chatTurn). A fact for her, not words to say.
import type { RpsMatchEnd } from '../../../shared/initiative/rps-match';
import type { RpsGameRecord } from '../../../shared/initiative/rps-memory';
import { moveTimes } from '../../../shared/foundation/mood-clock';
import type { CardLanguage } from '../../../shared/foundation/character-card';

interface Last { at: number; her: number; user: number; draws: number; result: RpsGameRecord['result']; end: RpsMatchEnd | null; clears: number }

function line(last: Last, now: number, language: CardLanguage): string {
  const minutes = Math.max(0, Math.round((now - last.at) / 60_000)), hours = Math.round(minutes / 60), en = language === 'en';
  const when = minutes < 1 ? (en ? 'just now' : '刚才') : minutes < 120 ? (en ? `${minutes} min ago` : `${minutes} 分钟前`) : (en ? `${hours} hours ago` : `${hours} 小时前`);
  const how = last.end === 'timeout' ? (en ? 'it ended early because the user did not throw in time' : '用户一直没出拳，超时结束，没打完')
    : last.end === 'quit' ? (en ? 'the user closed it before it was over' : '没打完，用户点 × 收掉了')
    : last.end === 'abandoned' ? (en ? 'it was interrupted before it was over' : '没打完，中途被打断了')
    : last.result === 'her' ? (en ? 'it was played to the end and you won' : '打完了，你赢了')
    : last.result === 'user' ? (en ? 'it was played to the end and the user won' : '打完了，用户赢了')
    : (en ? 'it was played to the end with no winner' : '打完了，没分出胜负');
  return en ? `[Rock paper scissors] The last game (${when}): ${how}. Rounds won: you ${last.her}, the user ${last.user}; draws ${last.draws}.`
    : `【猜拳】上一局（${when}）：${how}。比分：你 ${last.her}，用户 ${last.user}，平 ${last.draws}。`;
}

export class RpsLastMatches {
  private readonly pending = new Map<string, Last>();
  /** `clears`: the store's count when the match began; records cleared since then take this with them. */
  note(characterId: string, record: RpsGameRecord, end: RpsMatchEnd | null, now: number, clears: number): void {
    const wins = (who: string) => record.rounds.filter(round => round.outcome === who).length;
    this.pending.set(characterId, { at: now, her: wins('her'), user: wins('user'), draws: wins('draw'), result: record.result, end, clears });
  }
  /** The computer's clock was set: how long ago the game was stays as it was. */
  clockMoved(by: number): void { for (const last of this.pending.values()) moveTimes(by, last, 'at'); }
  drop(characterId: string): void { this.pending.delete(characterId); }
  take(characterId: string, clears: number, now: number, language: CardLanguage): string | null {
    const last = this.pending.get(characterId);
    this.pending.delete(characterId);
    return last && last.clears === clears ? line(last, now, language) : null;
  }
}
