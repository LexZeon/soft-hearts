// 「她的一天」 (I-287 step 1, the page; docs/claude/2026-12-11-i287-step1-her-day-page.md): the words of the page and the little pure functions that make them. The page is the user's
// little diary of hers: what she did, what nobody saw, what she keeps to herself, her world. It says things the way a person would, never the host's own names
// (no "block", no "ledger", no ids, no file names). Chinese is the source; English is registered here. All of it goes through uiText; her own words and the user's
// are never translated (they are set with textContent by the panel).
import { registerUiMessages } from '../../shared/foundation/ui-language';
import type { HerDayBlock, HerWorldBy, HerWorldKind, UnseenReason } from '../../shared/memory/her-day/types';
import type { HerLifeActivity } from '../../shared/stage';
import type { HerDayChangeWhy, HerDayNotRecording, HerDayPageBar, HerDayPageFile, HerDayPageFileKind, HerDayPageStretch } from '../../shared/memory/her-day/page-view';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
import { currentUiLanguage, uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '她每天做了什么，像一本小日记：屏幕上的，和没人看见的时候的。你可以翻、可以改、可以删，也可以叫她别写。超过 30 天的不删，收起来，她不再读。':
      'What she did each day, like a little diary: on the screen, and when nobody was watching. You can read it, change it, delete from it, or tell her not to write. Days past the last 30 are not deleted: they are put away, and she does not read them any more.',
    '更早日子的文件现在读不了，原样留着，没有动它。': 'The file of earlier days cannot be read right now. It is left exactly as it is.',
    '存更早日子的文件快满了。满了以后不会删任何一天，只是不再往里挪；可以删掉一些不想留的。': 'The file for earlier days is nearly full. When it is, no day is deleted; days just stop moving into it. You can delete some you do not want to keep.',
    '更早的 {0} 天收起来了：没有删，她聊天时不再读，你在这里照样能翻、能改、能删。': 'Earlier days put away: {0}. They are not deleted. She no longer reads them in chat; you can still read, change and delete them here.',
    '翻看更早的日子': 'Show earlier days',
    '收起更早的日子': 'Fold earlier days away',
    '让她记下自己的一天': 'Let her write down her day',
    '开着，她会把一天里做的事写进这里；关着，她就不写，那段时间不会补写，会留成一段空白。「允许记录」是总开关，它关着时谁的一天都不记；这个开关只管她。':
      'On, she writes what she did into this page; off, she does not write, and that time is not filled in afterwards: it stays a blank. “Profile recording” is the main switch: while it is off nobody’s day is written. This one is only for her.',
    '她正在记。': 'She is writing it down.',
    '这个版本还没有打开她的一天，所以现在什么也没记。': 'Her day is not switched on in this version yet, so nothing is being written.',
    '「允许记录」关着，所以她现在什么也没记。想让她记，先把它打开。':
      '“Profile recording” is off, so nothing is being written. To let her write, turn it on first.',
    '带我去「允许记录」': 'Take me to “Profile recording”',
    '现在还看不出「允许记录」是开着还是关着，所以她先不记。': 'It cannot be seen yet whether “Profile recording” is on, so she is not writing for now.',
    '你把她这一项关着，所以她现在没在记。打开上面的开关，她就接着记。': 'You have switched this off for her, so she is not writing now. Turn the switch above on and she carries on.',
    '她的一天有一份文件现在写不了，所以她先停着。下面「文件」里有说明。': 'One of the files of her day cannot be written right now, so she is waiting. See “Files” below.',
    '今天': 'Today',
    '今天还没有记下什么。': 'Nothing is written down for today yet.',
    '和你在一起': 'With you',
    '她在桌面上': 'On the desktop',
    '没人看见她': 'Nobody saw her',
    '这段时间没记下来': 'Not written down',
    '应用没在运行': 'the app was not running', '她藏起来了': 'she was hidden', '屏幕锁着': 'the screen was locked', '电脑睡着了': 'the computer was asleep',
    '没人看见她的时候，{0}': 'When nobody saw her, {0}',
    '「没记下来」是不知道那段时间发生了什么，也不会补写。': '“Not written down” means nobody knows what happened then, and it is not filled in later.',
    '原因可能是她的一天关着，或者当时没能记。': 'Either her day was off, or it could not be written then.',
    '{0} 小时 {1} 分': '{0} h {1} min', '{0} 分': '{0} min', '不到 1 分': 'under a minute',
    '{0}：{1}': '{0}: {1}',
    '她写的日子': 'The days she wrote',
    '她还没写过。她会在你们相处、她自己待着、晚上收尾的时候写。': 'She has not written any yet. She writes when you are together, when she is on her own, and in the evening.',
    '昨天': 'Yesterday',
    '{0} 条': '{0} entries', '1 条': '1 entry',
    '改': 'Edit', '删掉': 'Delete', '保存': 'Save', '取消': 'Cancel',
    '在你的屏幕上': 'On your screen', '在你的屏幕上陪着你': 'On your screen, keeping you company', '在你的屏幕上发呆': 'On your screen, daydreaming',
    '在你的屏幕上哼歌': 'On your screen, humming', '在你的屏幕上想事情': 'On your screen, thinking something over', '在你的屏幕上犯困': 'On your screen, getting sleepy',
    '在你的屏幕上跟着看': 'On your screen, watching along with you', '在她自己的世界里': 'In her own world',
    '你改过': 'You changed this',
    '她自己留着的（{0} 条）': 'She keeps these to herself ({0})',
    '这几条她想自己留着。你想看才看。': 'She would like to keep these to herself. Look only if you want to.',
    '她接下来想做的': 'What she wants to do next',
    '改的是她写下的字。她之后再读到这一条，看到的就是你改过的字。': 'You are changing the words she wrote. When she reads this one later, she sees your words.',
    '还能写 {0} 字': '{0} more characters', '还能写 1 字': '1 more character',
    '最多 {0} 字，现在多了 {1} 字': 'At most {0} characters; this is {1} over.',
    '字数超了，删掉一些才能保存。': 'Too long: take some out to save.',
    '空的不能保存。': 'An empty entry cannot be saved.',
    '已放进「最近删除的」，可以找回。': 'Put in “Recently deleted”; you can bring it back.',
    '太长了：一条最多 {0} 个字。不会替你缩短，请自己删掉一些。': 'Too long: an entry can hold at most {0} characters. It will not be shortened for you; please take some out.',
    '删掉了。放进了回收站，能在最下面的「最近删除的」找回。': 'Deleted. It went into the recycle bin; bring it back under “Recently deleted” at the bottom.',
    '改好了。': 'Changed.',
    '已经改了，稍后写进文件。': 'Changed; it will be written to the file shortly.',
    '她的世界': 'Her world',
    '她的家、常去的地方、身边的人、常做的事和喜欢的东西。她写日子时会用到。你写的、改过的，她不会改掉。':
      'Her home, the places she goes, the people around her, what she often does and what she likes. She uses these when she writes. What you wrote or changed, she never changes.',
    '她的世界还没写。她会在安静的时候照角色卡自己写；你也可以现在让她写。': 'Her world is not written yet. She writes it from her card when things are quiet; you can also ask her to now.',
    '她的家': 'Her home', '常去的地方': 'Places she goes', '身边的人和小动物': 'People and animals around her', '常做的事': 'What she often does', '喜欢的东西': 'What she likes',
    '来自角色卡': 'from her card', '她自己加的': 'added by her', '你写的': 'written by you',
    '名字': 'Name', '一句话说说它': 'A line about it', '加上': 'Add', '加一项': 'Add one',
    '按角色卡重新写一遍': 'Write it again from her card', '她正在写…': 'She is writing…', '先让她写一遍': 'Let her write it now',
    '会用掉一次你的 {2} 用量。你写的、改过的不会被换掉。今天她自己已经写了 {0}/{1} 次（你点的不算）。':
      'This uses up one call of your {2} usage. What you wrote or changed is kept. She has tried by herself {0} of {1} times today (your clicks do not count).',
    '重新写好了。': 'Written again.',
    '她不说的话': 'What she does not say',
    '她写日子时不会用这些说法。你改过以后，这份清单就是你自己的，重新写世界页也不会换掉它。': 'She does not use these expressions when she writes. Once you change the list it is yours, and writing her world again does not replace it.',
    '这份清单来自角色卡。': 'This list comes from her card.', '这份清单是你自己写的。': 'This list is yours.', '还没有这份清单。': 'There is no list yet.',
    '一行一个词或一小句': 'One word or short phrase a line', '保存我的清单': 'Save my list',
    '文件': 'Files',
    '她的一天里有一份文件有问题。点「重新开始」，旧的会先放进回收站，不会丢。': 'A file of her day has a problem. “Start over” puts the old one into the recycle bin first, so nothing is lost.',
    '她的世界页': 'Her world', '谁看见她、什么时候的记录': 'When she was seen', '她这一项的开关': 'Her switch',
    '文件坏了，读不出来。': 'The file is damaged and cannot be read.', '文件太大，读不了。': 'The file is too large to read.', '打不开。': 'The file cannot be opened.',
    '这是更新版本的应用写的。请先更新软件；在这之前这里不能重新开始。': 'A newer version of the app wrote this. Please update the app first; it cannot be started over here until then.',
    '这份文件有问题，她会把它当成空的，下一次写入时换成新的。': 'This file has a problem. She reads it as empty and a new one is written next time.',
    '她会接着记。': 'She will carry on writing.', '她先不记了。': 'She will not write for now.',
    '重新开始…': 'Start over…', '确认，重新开始': 'Yes, start over', '先不': 'Not now',
    '旧的那份会先放进回收站，能找回；新的日子从空的开始。她的世界页不动。': 'The old one goes into the recycle bin first and can be brought back; new days start empty. Her world is left as it is.',
    '旧的那份会先放进回收站，能找回；她的世界页会在她安静的时候照角色卡重新写。': 'The old one goes into the recycle bin first and can be brought back; her world is written again from her card when things are quiet.',
    '旧的那份会先放进回收站，能找回；新的从空的开始，不知道的那段时间会留成空白。': 'The old one goes into the recycle bin first and can be brought back; a new one starts empty and the time nobody knows about stays a blank.',
    '旧的那份会先放进回收站，能找回；新的从空的开始，她的一天会先关着，等你打开。': 'The old one goes into the recycle bin first and can be brought back; a new one starts empty and her day stays off until you turn it on.',
    '已经重新开始，旧的放进了回收站。': 'Started over; the old one went into the recycle bin.',
    '删掉了这一项。放进了回收站，能在最下面的「最近删除的」找回。': 'Removed. It went into the recycle bin; bring it back under “Recently deleted” at the bottom.',
    '正在读取…': 'Reading…',
    '现在改不了：她的一天没在记（「允许记录」或她这一项关着）。': 'Cannot change that now: her day is not being written (“Profile recording” or her switch is off).',
    '找不到这个角色。': 'That character cannot be found.',
    '那一天已经不在了。': 'That day is no longer kept.',
    '文件现在写不了，没有改成。见下面「文件」。': 'The file cannot be written right now, so nothing was changed. See “Files” below.',
    '页面上的和现在的不一样了（她刚改过，或者这一条已经没有了），没有改。页面已经刷新。': 'What the page showed is not what is there now (she just changed it, or it is gone), so nothing was changed. The page is refreshed.',
    '这份文件是更新版本写的，请先更新软件。': 'This file was written by a newer version; please update the app first.',
    '这一页还没有开放。': 'This page is not open yet.',
    '这次请求不对，没有改。': 'That request was not right, so nothing was changed.',
    '她的一天还没准备好，稍后再试。': 'Her day is not ready yet; try again in a moment.',
    '现在没有可用的聊天模型（这一步要用 {0}）。': 'There is no chat model to use right now (this needs {0}).',
    '她正在写，等一下再点。': 'She is writing now; wait a moment.',
    '这次写出来的东西不能用，原来的没有换。可以再点一次。': 'What came out this time was not usable, and the old one is kept. You can press again.',
    '没写成（{0} 没有回答，或者超时了）。可以再点一次。': 'It did not work ({0} did not answer, or it timed out). You can press again.',
    '写的时候设定换了，这次作废了。': 'The settings changed while she wrote, so this try was dropped.',
    '没能存下来。': 'It could not be saved.',
    '没有成功。': 'That did not work.',
  },
  'zh-CN': {},
});

export type Tr = (source: string, ...values: readonly unknown[]) => string;

/** Why her day is not being written now: only the outermost reason is said (the user can act on that one first). */
export function notRecordingWords(reasons: readonly HerDayNotRecording[], tr: Tr = uiText): string {
  switch (reasons[0]) {
    case undefined: return tr('她正在记。');
    case 'master-off': return tr('这个版本还没有打开她的一天，所以现在什么也没记。');
    case 'recording-off': return tr('「允许记录」关着，所以她现在什么也没记。想让她记，先把它打开。');
    case 'recording-unknown': return tr('现在还看不出「允许记录」是开着还是关着，所以她先不记。');
    case 'character-off': return tr('你把她这一项关着，所以她现在没在记。打开上面的开关，她就接着记。');
    case 'files': return tr('她的一天有一份文件现在写不了，所以她先停着。下面「文件」里有说明。');
  }
}

/** "{n} 条" with the English singular. */
export const entryCountWords = (count: number, tr: Tr = uiText): string => count === 1 ? tr('1 条') : tr('{0} 条', count);
/** How many more characters may be typed. */
export const charsLeftWords = (left: number, tr: Tr = uiText): string => left === 1 ? tr('还能写 1 字') : tr('还能写 {0} 字', left);

/** Her own switch cannot be changed: "允许记录" (or the whole feature) is not on, which the host refuses first. */
export function switchLocked(reasons: readonly HerDayNotRecording[]): boolean {
  return reasons.includes('master-off') || reasons.includes('recording-off') || reasons.includes('recording-unknown');
}

export function fileName(kind: HerDayPageFileKind, tr: Tr = uiText): string {
  return tr(kind === 'days' ? '她写的日子' : kind === 'world' ? '她的世界页' : kind === 'ledger' ? '谁看见她、什么时候的记录' : '她这一项的开关');
}

/** What is wrong with a file, to follow its name ("…的文件" + this). */
export function fileProblemWords(file: HerDayPageFile, tr: Tr = uiText): string {
  if (file.problem === 'newer') return tr('这是更新版本的应用写的。请先更新软件；在这之前这里不能重新开始。');
  if (!file.startOver) return tr('这份文件有问题，她会把它当成空的，下一次写入时换成新的。');
  return tr(file.problem === 'damaged' ? '文件坏了，读不出来。' : file.problem === 'too-large' ? '文件太大，读不了。' : '打不开。');
}

/** What "重新开始" does to this file (said before the user presses the confirming button). */
export function startOverWords(kind: HerDayPageFileKind, tr: Tr = uiText): string {
  return tr(kind === 'days' ? '旧的那份会先放进回收站，能找回；新的日子从空的开始。她的世界页不动。'
    : kind === 'world' ? '旧的那份会先放进回收站，能找回；她的世界页会在她安静的时候照角色卡重新写。'
    : kind === 'ledger' ? '旧的那份会先放进回收站，能找回；新的从空的开始，不知道的那段时间会留成空白。'
    : '旧的那份会先放进回收站，能找回；新的从空的开始，她的一天会先关着，等你打开。');
}

/** One line for a change that was not made; `limit` is the longest an entry may be. */
export function refusalWords(why: HerDayChangeWhy | undefined, limit = 0, tr: Tr = uiText): string {
  switch (why) {
    case 'off': return tr('现在改不了：她的一天没在记（「允许记录」或她这一项关着）。');
    case 'no-card': return tr('找不到这个角色。');
    case 'no-day': return tr('那一天已经不在了。');
    case 'blocked': return tr('文件现在写不了，没有改成。见下面「文件」。');
    case 'unchanged': return tr('页面上的和现在的不一样了（她刚改过，或者这一条已经没有了），没有改。页面已经刷新。');
    case 'too-long': return tr('太长了：一条最多 {0} 个字。不会替你缩短，请自己删掉一些。', limit);
    case 'newer': return tr('这份文件是更新版本写的，请先更新软件。');
    case 'hidden': return tr('这一页还没有开放。');
    case 'bad-request': return tr('这次请求不对，没有改。');
    case 'not-ready': return tr('她的一天还没准备好，稍后再试。');
    case 'no-model': return tr('现在没有可用的聊天模型（这一步要用 {0}）。', ASSISTANT_NAME);
    case 'busy': return tr('她正在写，等一下再点。');
    case 'bad-answer': return tr('这次写出来的东西不能用，原来的没有换。可以再点一次。');
    case 'failed': return tr('没写成（{0} 没有回答，或者超时了）。可以再点一次。', ASSISTANT_NAME);
    case 'changed': return tr('写的时候设定换了，这次作废了。');
    case 'refused': return tr('没能存下来。');
    default: return tr('没有成功。');
  }
}

export const worldKindWords = (kind: HerWorldKind, tr: Tr = uiText): string =>
  tr(kind === 'home' ? '她的家' : kind === 'place' ? '常去的地方' : kind === 'being' ? '身边的人和小动物' : kind === 'habit' ? '常做的事' : '喜欢的东西');
export const worldByWords = (by: HerWorldBy, tr: Tr = uiText): string => tr(by === 'card' ? '来自角色卡' : by === 'her' ? '她自己加的' : '你写的');
export const unseenWords = (reason: UnseenReason, tr: Tr = uiText): string =>
  tr(reason === 'closed' ? '应用没在运行' : reason === 'hidden' ? '她藏起来了' : reason === 'locked' ? '屏幕锁着' : '电脑睡着了');

// ---- the day's bar -------------------------------------------------------------------------------------------------------------------------------

export type BarKind = 'with-you' | 'seen' | 'unseen' | 'hole';
export interface BarSegment { kind: BarKind; reason?: UnseenReason; from: number; to: number; left: number; width: number }

/** The local day 'YYYY-MM-DD' as [start, next start) in ms (the window and the host share the computer's clock and zone). */
export function dayBounds(date: string): { from: number; to: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  return { from: new Date(year, month, day).getTime(), to: new Date(year, month, day + 1).getTime() };
}

/**
 * Today's bar as pieces on a whole day (midnight to midnight, so the part still to come reads as empty): each piece with where it starts and how wide it is,
 * as a share of the day. Holes come last and sit over whatever they overlap (they are the time nobody knows about). Pieces outside the day are clipped.
 */
export function barSegments(bar: HerDayPageBar): BarSegment[] {
  const span = dayBounds(bar.date);
  if (!span) return [];
  const total = span.to - span.from;
  const piece = (kind: BarKind, from: number, to: number, reason?: UnseenReason): BarSegment[] => {
    const start = Math.max(from, span.from), end = Math.min(to, span.to);
    return end > start ? [{ kind, ...(reason ? { reason } : {}), from: start, to: end, left: (start - span.from) / total * 100, width: (end - start) / total * 100 }] : [];
  };
  const blocks = bar.blocks.flatMap((block: HerDayBlock) => piece(block.kind === 'unseen' ? 'unseen' : block.kind, block.from, block.to, block.kind === 'unseen' ? block.reason : undefined));
  return [...blocks, ...bar.holes.flatMap(hole => piece('hole', hole.from, hole.to))];
}

/**
 * A piece of the bar is never thinner than `min` (percent of the day) so a short stretch can be seen; the bar's own length does not change: a piece that would
 * run past the right end is moved back inside it, and the pieces are laid over each other (nothing is made smaller), so no other piece is pushed out.
 */
export function visibleSpan(left: number, width: number, min: number): { left: number; width: number } {
  const wide = Math.min(100, Math.max(width, min));
  return { left: Math.max(0, Math.min(left, 100 - wide)), width: wide };
}

/** How long each kind of time was today, holes taken out of what they cover; unseen split by why. */
export function barTotals(segments: readonly BarSegment[]): { kinds: Record<BarKind, number>; reasons: Partial<Record<UnseenReason, number>> } {
  const kinds: Record<BarKind, number> = { 'with-you': 0, seen: 0, unseen: 0, hole: 0 };
  const reasons: Partial<Record<UnseenReason, number>> = {};
  const holes = segments.filter(s => s.kind === 'hole');
  for (const segment of segments) {
    let ms = segment.to - segment.from;
    if (segment.kind !== 'hole') for (const hole of holes) ms -= Math.max(0, Math.min(segment.to, hole.to) - Math.max(segment.from, hole.from));
    ms = Math.max(0, ms);
    kinds[segment.kind] += ms;
    if (segment.kind === 'unseen' && segment.reason) reasons[segment.reason] = (reasons[segment.reason] ?? 0) + ms;
  }
  return { kinds, reasons };
}

/** "1 小时 5 分" / "35 分" / "不到 1 分". */
export function durationWords(ms: number, tr: Tr = uiText): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return tr('不到 1 分');
  return minutes < 60 ? tr('{0} 分', minutes) : tr('{0} 小时 {1} 分', Math.floor(minutes / 60), minutes % 60);
}

/** The time of day in the interface language's own clock. */
export function clockWords(ms: number): string {
  try { return new Date(ms).toLocaleTimeString(currentUiLanguage(), { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

/** The hours of a stretch in the interface language's clock: "00:00–08:30" (an end at midnight reads 24:00). */
export function stretchWords(stretch: { from: number; to: number }): string {
  const end = new Date(stretch.to);
  return `${clockWords(stretch.from)}–${end.getHours() === 0 && end.getMinutes() === 0 ? '24:00' : clockWords(stretch.to)}`;
}

const ON_SCREEN: Readonly<Record<HerLifeActivity, string>> = {
  company: '在你的屏幕上陪着你', daydream: '在你的屏幕上发呆', humming: '在你的屏幕上哼歌', thinking: '在你的屏幕上想事情', drowsy: '在你的屏幕上犯困', watching: '在你的屏幕上跟着看',
};
/** Where she was in a stretch and, on the screen, what she was doing: the app's record, beside her own words (which may be about somewhere else). */
export function whereWords(stretch: Pick<HerDayPageStretch, 'kind' | 'activity'>, tr: Tr = uiText): string {
  if (stretch.kind === 'unseen') return tr('在她自己的世界里');
  return tr((stretch.kind === 'seen' && stretch.activity && ON_SCREEN[stretch.activity]) || '在你的屏幕上');
}

/** "今天" / "昨天" / "12月9日 周三" for the page's day heads (`today` is the page's own today). */
export function dayTitle(date: string, today: string, tr: Tr = uiText): string {
  if (date === today) return tr('今天');
  const here = dayBounds(date), now = dayBounds(today);
  if (!here || !now) return date;
  const before = new Date(now.from - 1); // some moment of the day before today
  if (here.from === new Date(before.getFullYear(), before.getMonth(), before.getDate()).getTime()) return tr('昨天');
  try { return new Date(here.from).toLocaleDateString(currentUiLanguage(), { month: 'long', day: 'numeric', weekday: 'short' }); } catch { return date; }
}
