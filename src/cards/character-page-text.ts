// Small pure helpers of the character wall, split out of CharacterPage.ts (it had reached its size ceiling; I-219). CharacterPage re-exports both.
import { currentUiLanguage, uiText, uiTemplate } from '../foundation/ui-language';
import { MEMORIES_AFTER_EXPIRY } from '../../shared/cards/card-delete-words';
import type { CharacterCard } from '../../shared/foundation/character-card';
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import { isPaidProvider, voiceCostLine } from '../../shared/voice';

/**
 * I-018: a card worth talking over on its own after it was imported or created: it has some persona besides the name
 * (a card made for a model with one line, C1, is not; "和 Claude 聊聊这个角色" still opens one any time).
 */
export function cardWorthDiscussing(card: Pick<CharacterCard, 'description' | 'personality' | 'scenario' | 'greeting' | 'examples' | 'systemPrompt'>): boolean {
  const text = [card.description, card.personality, card.scenario, card.greeting, card.examples, card.systemPrompt].map(value => value.trim()).join('');
  return [...text].length >= 40;
}

/** 今天 14:20 / 昨天 09:05 / 11月1日 (local time). */
export function lastChatText(at: number | null, now = Date.now()): string {
  if (at === null) return uiText('还没聊过');
  const day = (ms: number) => { const date = new Date(ms); return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); };
  const date = new Date(at), time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return uiTemplate`上次聊天：今天 ${time}`;
  if (days === 1) return uiTemplate`上次聊天：昨天 ${time}`;
  return uiTemplate`上次聊天：${date.getMonth() + 1}月${date.getDate()}日`;
}

/** What taking the file's voice costs, in the words the agent channel's dialog uses; '' for a free one. */
export const fileVoiceCost = (voice: CharacterVoice, now = Date.now()): string => isPaidProvider(voice.provider) ? voiceCostLine(voice.provider, new Date(now), uiText) : '';

/** Asked before a card is deleted (the box 「同时删除她的记忆」 is under it, not ticked): what goes, for how long it can come back, and what becomes of what stays. */
export function deleteCardQuestion(name: string, days: number): string {
  return uiTemplate`删除「${name}」？会先放进回收站，留 ${days} 天，期间可以完整找回；到期才真正删除。默认只删这张角色卡和模型关联，她的聊天记忆、日记和画像都会留着。`
    + (currentUiLanguage() === 'en' ? ' ' : '') + uiText(MEMORIES_AFTER_EXPIRY);
}
