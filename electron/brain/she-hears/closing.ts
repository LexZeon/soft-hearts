// I-316 (2026-12-28): the user says in their own words that she should stop looking or listening. What the card closes is the sense that is really open,
// by the user's own switches (I-137's cards, electron/senses/sense-cards.ts), never a setting that only looks like it: a card that turns her swaying to
// the music down, while she still hears the computer, would let them think she does not. Closing only: what opens a sense keeps its own rules.
import { uiCopy } from '../../../shared/foundation/ui-language';
import type { ChatSettingCardChoice, ChatSettingCardView } from '../../../shared/brain/chat-settings';
import { SENSE_CARD_IDS, senseCard, type SenseAllowance, type SenseCardId, type SenseFacts } from '../../senses';

/** What of the user's a card can close. Two are settings: the microphone, because "stop listening" may mean it, and where their windows are, only when the user names that beside a sense. */
export type ClosingSetting = 'voice_input' | 'window_places';
export type ClosingId = SenseCardId | ClosingSetting;
const SETTINGS: Readonly<Record<ClosingSetting, { name: string; off: string }>> = {
  voice_input: { name: '麦克风', off: '关掉麦克风' }, window_places: { name: '别的程序的窗口在哪', off: '不让她知道窗口在哪' },
};
export const isSetting = (id: ClosingId): id is ClosingSetting => id in SETTINGS;
const CLOSING: Readonly<Record<Exclude<ClosingId, 'window_places'>, { name: string; about: string }>> = {
  sense_camera: { name: '摄像头', about: '看得到用户本人：样子、动作、在做什么' },
  sense_screen: { name: '屏幕画面', about: '看得到用户屏幕上开着什么、写着什么' },
  sense_system_audio: { name: '电脑声音', about: '听得到电脑里放出来的声音：歌、视频、会议' },
  sense_face_check: { name: '认脸', about: '用摄像头认是不是用户本人' },
  voice_input: { name: '麦克风', about: '听得到用户说话' },
};
const TOLD = Object.keys(CLOSING) as (keyof typeof CLOSING)[], IDS: readonly ClosingId[] = [...TOLD, 'window_places'];
/** Near one of those and not it: on a message that asks for a sense to be off, never offered in its place. */
export const LOOKALIKES: ReadonlySet<string> = new Set(['music_strength', 'window_places', 'proactive_vision', 'self_look']);

/** What the small call is told of them (pick.ts). Not whether they are on: an item that is off must not send it to its neighbour. */
export const CLOSING_TEXT = '\n【她在看、在听的】编号｜名字｜说明。只能让她停，不能打开\n' + TOLD.map(id => `${id}｜${CLOSING[id].name}｜${CLOSING[id].about}`).join('\n');
export const CLOSING_RULE = '先看这一条：用户不想让她再看、再听、再知道上面「她在看、在听的」哪一样，不管怎么绕着说、有没有说出名字，都写 off。一句话说到几样就几样都写；'
  + '拿不准是哪一样，把说得通的都写上。同一句里还要改别的，也只写 off。要打开它们的是 null。\n'
  + '有几项长得像，但不是一回事：music_strength 只管她身子跟着音乐动多大，window_places 只管她知不知道有哪些窗口、摆在哪个位置，proactive_vision 和 self_look 只管她会不会自己起意看、看了主动开口。'
  + '用户说的就是这几项本身，才选它们；用户不想让她听到、看到时，不许拿它们代替。\n';

/** The answer's `off`: each one she is to stop with, or null when it is no such list. A neighbour written beside them is
 * left out, for it never stands in for one; where the windows are stays when the user's words name it (`named`). */
export function closingIds(value: unknown, named: (id: 'window_places') => boolean = () => false): ClosingId[] | null {
  const list = (Array.isArray(value) ? value : [value]).filter(item => !LOOKALIKES.has(item as string) || item === 'window_places' && named(item));
  return list.length > 0 && list.every(item => (IDS as unknown[]).includes(item)) ? IDS.filter(id => list.includes(id)) : null;
}

/** Of these, the ones that are open now. What cannot be read is not said to be open. */
export function openOf(ids: readonly ClosingId[], facts: SenseFacts | null, setting: (id: ClosingSetting) => boolean): ClosingId[] {
  const perception = facts?.perception;
  return ids.filter(id => isSetting(id) ? setting(id) : !!perception && !senseCard(id)!.satisfied(perception, 'off'));
}
/** For a neighbour named by her or the small call: what this message itself asks to be off (`off`), which it may not stand in for. */
export const insteadOf = (id: string | null | undefined, off: readonly ClosingId[]): readonly ClosingId[] => id && LOOKALIKES.has(id) ? off : [];
/** The senses this message itself asks to be off, by name (sense-ask.ts). */
export const askedOff = (allowed: SenseAllowance | undefined): SenseCardId[] => SENSE_CARD_IDS.filter(id => allowed?.get(id)?.includes('off'));

/** Both lists as one, each once, in the card's order. */
export const together = (some: readonly ClosingId[], more: readonly ClosingId[]): ClosingId[] => IDS.filter(id => some.includes(id) || more.includes(id));

/** She may write only one item a turn: that the card holds every open one the user named (told only while she hears by herself). */
export const severalNote = (open: readonly ClosingId[]): string => open.length > 1 ? '用户这次要关几样：写其中一样就行，应用会把开着的那几样放在同一张卡上。' : '';

/** And of what they named beside it that is open, where the app has yet to read what they want (also.ts): she sends nobody to the switch for it, nor takes it for off. */
export const besideNote = (open: readonly ClosingId[]): string => open.length
  ? `用户还说到${open.map(plainName).join('、')}（现在开着）：要不要一起关，应用会再读一遍用户这句话，要关的会放在同一张卡上；你不用叫用户自己去点它的开关，也别说它已经关了。` : '';

export const plainName = (id: ClosingId): string => isSetting(id) ? SETTINGS[id].name : senseCard(id)!.label;
const closeLabel = (id: ClosingId): string => uiCopy(isSetting(id) ? SETTINGS[id].off : senseCard(id)!.choices.find(item => item.value === 'off')!.label);
export const nameOf = (id: ClosingId): string => uiCopy(plainName(id));
export const list = (names: readonly string[]): string => names.reduce((all, name) => uiCopy('{0}、{1}', all, name));

/** A setting that is near a sense, and the sense: switched off, it leaves her seeing or hearing as before, and its card says that. */
const NEAR: Readonly<Record<string, readonly ClosingId[]>> = { music_strength: ['sense_system_audio'], proactive_vision: ['sense_camera', 'sense_screen'], window_places: ['sense_screen'],
  pose_sensing: ['sense_camera'], local_asr: ['voice_input'] };
export const besideSetting = (id: string, values: readonly unknown[]): readonly ClosingId[] => values.every(value => value === false || value === 0 || value === 'not-installed') ? NEAR[id] ?? [] : [];

/** What the card leaves open of what the user named (also.ts), or of what the setting is near. */
export const stillOpen = (ids: readonly ClosingId[]): string => ids.length ? uiCopy('另外，{0}还开着，这张卡不会关它。', list(ids.map(nameOf))) : '';

/** One card for several open ones: all of them with one tap, or only one. `values` says which choice closes which. */
export function closingCard(ids: readonly ClosingId[], proposalId: string, replyId: string): { card: ChatSettingCardView; closes: Map<string, readonly ClosingId[]> } {
  const closes = new Map<string, readonly ClosingId[]>([['c0', ids]]), choices: ChatSettingCardChoice[] = [{ choiceId: 'c0', label: uiCopy('都关掉'), proposed: true, current: false }];
  if (ids.length <= 3) ids.forEach((id, index) => { closes.set(`c${index + 1}`, [id]); choices.push({ choiceId: `c${index + 1}`, label: closeLabel(id), proposed: false, current: false }); });
  return { closes, card: { kind: 'chat-setting-card', version: 1, proposalId, replyId, settingId: 'sense_several', label: list(ids.map(nameOf)), current: uiCopy('都开着'), proposed: uiCopy('都关掉'),
    reason: '', confirm: false, choices, state: 'open', detail: uiCopy('点了才会关；没点之前，这几样都还开着。') } };
}
