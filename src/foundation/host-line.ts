// Lines the main process or saved data writes in Chinese, shown in the interface language (2026-12-22). Only lines this program authored:
// a line that matches none of them stays exactly as it came, and user text never goes through here.
import { ENGLISH_RECYCLE_REFUSALS_UI_COPY } from '../../shared/foundation/ui-copy.recycle-refusals.en';
import { TASK_PREVIEW_NOTES } from '../../shared/foundation/task-preview-notes';
import { currentUiLanguage, uiText } from './ui-language';

/** Task and Claude Code link states; {n} is a part that changes (a program or entry name, a reason). */
const HOST_TEMPLATES: readonly string[] = [
  '默认关闭。打开后，桌宠可以把任务交给你本机的 {0}，只在你选定的文件夹里操作。',
  '没有找到 {0}。请先安装官方 {0} 并在终端运行 claude 登录。',
  '还没有选择文件夹。请先选择一个文件夹，{0} 只能在这个文件夹里操作。',
  '三方互通或内部通道关着，不会自动接上你的 {0}。',
  '正在检查你的 {0}…',
  '这是测试用的配置目录，不会自动接上你的 {0}。',
  '没找到你的 {0}。装好并登录后重新打开 soft hearts，或者复制下面的命令自己运行一次。',
  '已接上你的 {0}（{1}）。',
  '已接上你的 {0}：刚把 {1} 加了进去，新开的 {0} 会话里就能用。',
  '你的 {0} 里现在没有 {1}（以前自动接上过，可能是你移除了），所以没有再加。需要时点「重新接上」。',
  '没能自动接上你的 {0}（{1}）。可以复制下面的命令自己运行一次。',
  '已接上你的 {0}：{1} 原来指向别的版本，刚改成了这个版本，新开的 {0} 会话里就能用。',
  '已接上你的 {0}：{1} 刚改成了这个版本；多出来的临时登记 {2} 没能删掉，下次打开 soft hearts 会再清理。',
  '你的 {0} 里的 {1} 指向的不是这个版本。没有它是自动登记的记录，所以没有改；要改成这个版本，点「重新接上」。',
  '你的 {0} 里有 {1}，但没能读出它指向哪个程序，没有核对是不是这个版本。用不了时点「重新接上」。',
  '没能把 {0} 改成这个版本（{1}）。原来的登记没动，原来的程序还在时照样能用；可以点「重新接上」再试。',
  '{0} 暂时没能改好（{2}），现在先用临时名字 {1} 接着这个版本。下次打开 soft hearts 会自动改回 {0}，也可以点「重新接上」。',
  '没能确认 {0} 改好了没有（{1}）。下次打开 soft hearts 会自动再检查一次；用不了时点「重新接上」。',
  '没能在配置目录里记下改动进度，为了不弄丢登记，这次没有改 {0}。可以点「重新接上」再试。',
  '你的 {0} 里的 {1} 指向的不是这个版本；要用来过渡的名字 {2} 已经被占用（不是自动加的），所以没有改。',
  '你的 {0} 里的 {1} 指向另一个配置目录里的 soft hearts，不是这个配置自动登记的，所以没有改；要改成这个版本，点「重新接上」。',
  '没能把 {0} 改成这个版本（{2}），原来的 {0} 没动；现在先用临时名字 {1} 接着这个版本。下次打开 soft hearts 会再试，也可以点「重新接上」。',
  '{0} 刚被别的登记占用了（不是这个配置自动登记的），没有动它；现在先用临时名字 {1} 接着这个版本。要改回 {0}，点「重新接上」。',
];
/** What the recycle bin refuses or cannot put back, with names or a number in it. */
const BIN_TEMPLATES: readonly string[] = Object.keys(ENGLISH_RECYCLE_REFUSALS_UI_COPY).filter(line => line.includes('{0}'));
/** Why a character card was refused (shared/cards/character-cards.ts, electron/cards/), with names or numbers in it. */
const CARD_TEMPLATES: readonly string[] = [
  '{0}最多 {1} 字，这张有 {2} 字。', '角色卡的{0}必须是文字。', '角色卡的{0}里有不能用的字符。', '没有导入：现在只支持基础文字，还不支持{0}。',
  '角色卡组合后的人设超过 {0} 字，请缩短文字。', '最多保存 {0} 张角色卡。',
];
/** What the approval of a task's file change says around the changed lines. */
const PREVIEW_TEMPLATES: readonly string[] = Object.values(TASK_PREVIEW_NOTES);
/** A sentence the link check appends to another of the lines. */
const HOST_SUFFIXES: readonly string[] = [
  '临时名字 {0} 指向这个版本，先留着它，这期间照样能用。',
  '以前改到一半留下的临时名字 {0} 先留着。',
];
/** Reasons of ours that sit inside one of the lines above. */
const HOST_REASONS: readonly string[] = ['退出码 {0}', '临时名字 {0} 没能读出来'];

/** The pattern of one template: every {n} takes some text, the same {n} again the same text. */
function patternOf(template: string): { pattern: RegExp; order: number[] } {
  const order: number[] = [];
  const source = template.split(/(\{\d+\})/).map(piece => {
    const slot = /^\{(\d+)\}$/.exec(piece);
    if (!slot) return piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const index = Number(slot[1]), seen = order.indexOf(index);
    if (seen >= 0) return `\\${seen + 1}`;
    order.push(index);
    return '([\\s\\S]+?)';
  }).join('');
  return { pattern: new RegExp(`^${source}$`), order };
}

/** The line of the first template it matches; `ours`: which slots hold our own words and are translated too (all of them when not said). */
function fromTemplate(line: string, template: string, ours?: readonly number[]): string | null {
  const { pattern, order } = patternOf(template), found = pattern.exec(line);
  if (!found) return null;
  const values: string[] = [];
  order.forEach((index, group) => { values[index] = !ours || ours.includes(index) ? shownValue(found[group + 1]) : found[group + 1]; });
  return uiText(template, ...values);
}
function fromTemplates(line: string, templates: readonly string[]): string | null {
  for (const template of templates) { const said = fromTemplate(line, template); if (said !== null) return said; }
  return null;
}
function fromNamed(line: string, templates: ReadonlyArray<readonly [string, ...number[]]>): string | null {
  for (const [template, ...ours] of templates) { const said = fromTemplate(line, template, ours); if (said !== null) return said; }
  return null;
}
/** Why an 「撤回」 or a voice change of the internal channel did not happen, with a name in it. A number marks a slot that holds our own words, as in UNDO_TEMPLATES. */
const REFUSAL_TEMPLATES: ReadonlyArray<readonly [string, ...number[]]> = [
  ['「{0}」的声音之后又改过了，没有撤回。'], ['确认期间「{0}」的声音变了，这次什么都没改；需要的话请重新请求。'], ['「{0}」已经关联了模型，没有撤回。'],
  ['已经换成别的角色了，没有撤回；先换回「{0}」再试。'], ['「{0}」之后又改过了，没有撤回。', 0], ['{0}之后又改过了，没有撤回。', 0],
];
/** What the host puts between names; matched, never shown on an English page. */
const BETWEEN = '、'; // ui-zh-ok: the host's own separator, matched here
/** A part inside a line: a fixed reason of ours is translated too, and a list of our names; a name or a program's own message stays. */
function shownValue(value: string): string {
  const said = fromTemplates(value, HOST_REASONS) ?? uiText(value);
  // Names of the data map joined by 「、」; one of them has it inside (牵手、拉钩的小账).
  return said === value && value.includes(BETWEEN) ? namesIn(value.split(BETWEEN)) ?? said : said;
}
/** Every name in English, the longest that is one first; null when one of them is not ours. */
function namesIn(parts: readonly string[]): string | null {
  if (!parts.length) return '';
  for (let taken = parts.length; taken; taken--) {
    const name = parts.slice(0, taken).join(BETWEEN), said = uiText(name), rest = said === name ? null : namesIn(parts.slice(taken));
    if (rest !== null) return rest ? `${said}, ${rest}` : said;
  }
  return null;
}

export function uiHostLine(line: string): string {
  if (currentUiLanguage() !== 'en' || !line) return line;
  const fixed = uiText(line);
  if (fixed !== line) return fixed;
  const whole = fromTemplates(line, HOST_TEMPLATES) ?? fromTemplates(line, BIN_TEMPLATES) ?? fromTemplates(line, CARD_TEMPLATES) ?? fromNamed(line, REFUSAL_TEMPLATES);
  if (whole !== null) return whole;
  for (const suffix of HOST_SUFFIXES) {
    const at = line.lastIndexOf(suffix.slice(0, suffix.indexOf('{')));
    if (at <= 0) continue;
    const tail = fromTemplates(line.slice(at), [suffix]);
    if (tail !== null) return `${uiHostLine(line.slice(0, at))} ${tail}`;
  }
  return fromTemplates(line, HOST_REASONS) ?? uiText(line);
}

/** The 「撤回」 labels of the internal channel; `ours` marks the slots that hold our own words (a sense, a setting, a value). Names stay as typed. */
const UNDO_TEMPLATES: ReadonlyArray<readonly [string, ...number[]]> = [
  ['换回模型「{0}」'], ['把「{0}」的声音改回原来的'], ['重新打开朗读'],
  ['换回「{0}」'], ['把她的反应倾向改回原来的值'], ['把「{0}」重新关联到「{1}」'], ['把「{0}」从回收站找回来'], ['把「{0}」删掉的记忆放回去'],
  ['把她记得的歌放回去'], ['再把桌宠藏起来'], ['把朗读声音的设置改回去'], ['关掉{0}', 0], ['把「{0}」的模型换回「{1}」'], ['把「{0}」改回原来的样子', 0], ['把「{0}」改回 {1}', 0, 1],
];
export function uiUndoLabel(label: string): string {
  return currentUiLanguage() !== 'en' ? label : fromNamed(label, UNDO_TEMPLATES) ?? label;
}

/** Tags the program itself puts on a memory; any other tag is the user's or her own word and stays. */
const PROGRAM_TAGS = new Set(['日常', '角色主动', '三人同框', '电影', '音乐', '游戏', '读书', '工作', '学习', '编程', '角色设定', '偏好', '感受', '陪伴', '雨天', '吃饭']);
export const uiMemoryTag = (tag: string): string => PROGRAM_TAGS.has(tag) ? uiText(tag) : tag;
/**
 * A memory with no topic of its own keeps the message's English words as tags (shared/memory/memory.ts deriveMemoryMetadata), which lets
 * 「are」「you」 through. They are only left unshown: what is stored, and so what recall matches, stays. No "may" or "will": those are names.
 */
const FILLER_TAGS = new Set(('the and that this these those with have has had about what which who whom whose when where why how hello please are was were been being am '
  + 'you your yours our ours they them their she her hers him his its for not but nor can could would should does did doing done from into onto than then there here '
  + 'too very just some any all also yes yeah hey okay thanks because while after before over under again only own same such each other more most few both '
  + "don doesn didn isn aren wasn weren won wouldn couldn shouldn haven hasn hadn ll ve re").split(' '));
export const uiMemoryTags = (tags: readonly string[]): string[] => tags.filter(tag => !FILLER_TAGS.has(tag.toLowerCase()));
/** What the tag box saves: it shows the tags without the filler, and saving it must not take those out of the record. */
export function keptHiddenTags(stored: readonly string[], typed: readonly string[]): string[] {
  const shown = uiMemoryTags(stored);
  if (shown.length === typed.length && shown.every((tag, index) => tag === typed[index])) return [...stored];
  const hidden = stored.filter(tag => !shown.includes(tag) && !typed.includes(tag));
  return [...typed, ...hidden.slice(0, Math.max(0, 5 - typed.length))];
}
/** Why she spoke first (the closed labels on a proactive record); a label unknown here stays. */
export function uiOriginLabels(labels: readonly string[]): string {
  if (currentUiLanguage() !== 'en') return labels.join(uiText('、'));
  return labels.map(label => fromTemplates(label, ['喂食：{0}']) ?? uiText(label)).join(', ');
}
/** The 「主动 · 」 or 「同框 · 」 the store writes in front of the title of a proactive or a stage record. */
export function uiMemoryTitle(title: string, record: { origin?: unknown; stage?: boolean }): string {
  // ui-zh-ok: the stored prefixes (electron/memory/memory.ts), matched here and shown through uiText
  const prefix = record.origin ? '主动 · ' : record.stage ? '同框 · ' : '';
  return prefix && title.startsWith(prefix) ? uiText(`${prefix}{0}`, title.slice(prefix.length)) : title;
}

/** A file change to approve: only the notes around it are ours; a line that starts with "+" or "-" is the file's own text and stays. */
export function uiChangePreview(diff: string): string {
  if (currentUiLanguage() !== 'en') return diff;
  return diff.split('\n').map(line => /^[+-]/.test(line) ? line : uiPreviewNote(line)).join('\n');
}
export const uiPreviewNote = (line: string): string => fromTemplates(line, PREVIEW_TEMPLATES) ?? line;
