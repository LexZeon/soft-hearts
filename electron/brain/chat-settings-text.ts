// What is said about the settings in chat, and how her block is read (split out of chat-settings.ts for its size, 2026-12-28; the words and the rules are
// as they were): the fixed text of her system prompt, the gate on a message's words, this turn's values and format, and the strict parse of a proposal.
// The cards themselves are chat-settings.ts, which hands these on: other files import them from there.
import type { AppSettings } from '../../shared/foundation/settings';
import { AGENT_SETTINGS, validateAgentSettingValue, type AgentSettingId, type AgentSettingSpec, type AgentSettingValue } from '../../shared/safety';
import { settingViews, type SettingCards, type SettingExtras } from '../safety';

// A setting marked `chat: false` (体验记录) is for the agent channel only: never in her system prompt, never a chat card.
export const exposed = (spec: AgentSettingSpec) => ((spec.tier as string) === 'reversible' || (spec.tier as string) === 'confirm') && spec.chat !== false;
// I-025: `chat: 'turn'` (语音输入、本机语音识别) is offered only in the per-turn context, never in her fixed system prompt, so
// her first reply token does not change (a change there needs a first-token A/B first).
const fixed = (spec: AgentSettingSpec) => exposed(spec) && spec.chat !== 'turn';

/**
 * What she says about a change that is not in the list above. 2026-11-06 (docs/claude/2026-11-06-perception-line.md): the senses go to
 * the companion's own switches, not the control window. I-137 (option A): when the user asks for a sense, that turn carries the
 * format and she may offer the card; she never brings a sense up on her own, and nothing is on before the user taps it. Keys and running
 * commands never go through the channel.
 */
export const CHAT_SETTINGS_UNLISTED_TEXT = '列表里没有的，只有那一轮的私有上下文给了该项的格式，才按格式提议；没给格式时请用户自己改：'
  + '密钥、语音方案、删除记录、权限、运行命令到控制窗口，屏幕、摄像头、麦克风、电脑声音点桌宠上的开关。'
  + '用户自己开口要开关感知时那一轮会给格式；你不主动提议打开感知，用户点卡片之前别说已经开了。';
/** The 2026-11-06 sentence (I-137 replaced it; kept for the first-token A/B and the test that pins the change). */
export const CHAT_SETTINGS_UNLISTED_TEXT_1106 = '列表里没有的，只有那一轮的私有上下文给了该项的格式，才按格式提议；没给格式时请用户自己改：'
  + '密钥、语音方案、删除记录、权限、运行命令到控制窗口，屏幕、摄像头、麦克风、电脑声音点桌宠上的开关。不要主动劝用户打开这些。';
/** The sentence before 2026-11-06 (kept for the first-token A/B and the test that pins the change). */
export const CHAT_SETTINGS_UNLISTED_TEXT_BEFORE = '用户想改的东西不在这个列表里（例如密钥、模型、语音方案、屏幕/摄像头/麦克风、删除记录、权限）时，请用户到控制窗口自己改。';

function allowedText(spec: AgentSettingSpec): string {
  if (spec.kind === 'number') return `${spec.min}–${spec.max} 的整数（${spec.unit}）`;
  return spec.choices.map(choice => `${JSON.stringify(choice.value)}（${choice.label}）`).join(' / ');
}

/**
 * Fixed text for the persistent session's system prompt (constant app text built from
 * the catalog: no user data, no current values).
 */
export function chatSettingsSystemText(specs: readonly AgentSettingSpec[] = AGENT_SETTINGS): string {
  const lines = specs.filter(fixed).map(spec => `${spec.id}：${spec.label}，${allowedText(spec)}`);
  return '【聊天里调设置】用户可以请你调整下面几项桌宠设置（id：名称，可选值）：\n' + lines.join('\n')
    + '\n你自己不能改设置。只有某一轮的私有上下文里给出“设置提议”格式时，才可以按格式附加一个提议；应用会给用户一张选项卡片，由用户点按钮决定。'
    + '不要声称已经改好。' + CHAT_SETTINGS_UNLISTED_TEXT;
}

/**
 * Cheap gate for spending tokens on current values and the proposal protocol: does
 * this message plausibly concern one of the settings? Words for the settings
 * themselves (音量、朗读、置顶、鼠标、呼吸、帧率…), their symptoms (太吵、挡住、卡顿、
 * 费电…) and generic change verbs (调高、改成、关掉…). False positives only cost the
 * extra lines; a miss means Claude can only answer in words (and suggest wording).
 */
const SETTING_WORDS = new RegExp([
  '设置', '调(?:大|小|高|低|成|到|整|节|回|一下)', '改(?:成|为|到|回)', '换成', '设(?:成|为|到)',
  '打开', '开启', '关掉', '关闭', '关上', '别再', '不要再',
  '音量', '声音', '大声', '小声', '太吵', '好吵', '安静', '静音', '朗读', '读出来', '念出来', '别读', '不要读', '播报',
  '隐藏', '藏起来', '显示桌宠', '看不见你', '置顶', '最上面', '最前面', '挡住', '遮住', '挡着',
  '鼠标', '视线', '盯着', '呼吸', '喘', '起伏',
  '帧率', '帧数', '卡顿', '好卡', '很卡', '太卡', '有点卡', '流畅', '顺滑', '耗电', '费电', '省电', '发热', '发烫',
  '慢慢(?:跟我)?熟', '熟起来', '升温', '慢热', '别那么客气', '不要那么客气', '客气一点', '一开始就很熟',
  // F6 "更真实的情绪" (realer_emotions): asking for it in chat brings the settings card; turning it on still shows the consent dialog.
  '情绪更真', '更真实', '真实一点', '别那么懂事', '不要那么懂事', '不用那么懂事',
  '\\b(?:settings?|volume|mute|quiet|louder|softer|read(?:ing)? aloud|fps|frame ?rate|breath(?:ing)?|on top|mouse|hide|lag(?:gy)?)\\b',
].join('|'), 'iu');
/** I-098 D: the settings this turn's context brings along: on words that look like a settings ask; while she hears by herself (I-316), only with a format. */
export function settingsCatalogFor(text: unknown, turn?: { instruction: unknown; hears?: true; named?: boolean }): { settingsCatalog?: string } {
  return (turn?.hears ? turn.instruction : turn?.named ?? mentionsSettings(text)) ? { settingsCatalog: chatSettingsSystemText() } : {};
}
const turnPatterns = new WeakMap<AgentSettingSpec, RegExp | null>();
export function turnPattern(spec: AgentSettingSpec): RegExp | null {
  if (!turnPatterns.has(spec)) turnPatterns.set(spec, spec.chatWords?.length ? new RegExp(spec.chatWords.join('|'), 'iu') : null);
  return turnPatterns.get(spec) ?? null;
}
/**
 * I-025: the per-turn settings (`chat: 'turn'`) this message is about, by each setting's own words in the catalog (语音输入、麦克风、
 * 鼠标穿透、语速…). Only these come into this turn's context, so her context grows only with what the user is talking about.
 */
export function turnSettingsMentioned(text: unknown, specs: readonly AgentSettingSpec[] = AGENT_SETTINGS): AgentSettingSpec[] {
  if (typeof text !== 'string') return [];
  const sample = text.slice(0, 4000);
  return specs.filter(spec => spec.chat === 'turn' && exposed(spec) && !!turnPattern(spec)?.test(sample));
}
export function mentionsSettings(text: unknown, specs: readonly AgentSettingSpec[] = AGENT_SETTINGS): boolean {
  return typeof text === 'string' && (SETTING_WORDS.test(text.slice(0, 4000)) || turnSettingsMentioned(text, specs).length > 0);
}

/**
 * This turn's current values, compact and self-contained (also works without the system text). The settings of her fixed prompt
 * read `id=value(range)` exactly as before; the per-turn-only ones (I-025) carry their name and choices, since the fixed prompt
 * does not explain them.
 */
export function currentSettingsText(settings: AppSettings, specs: readonly AgentSettingSpec[] = AGENT_SETTINGS, cards?: SettingCards, extras?: SettingExtras,
  include: (spec: AgentSettingSpec) => boolean = () => true): string {
  const views = settingViews(settings, cards, extras);
  return specs.filter(spec => exposed(spec) && include(spec)).map(spec => {
    const value = views.find(view => view.id === spec.id)?.value ?? null;
    const now = value === null ? '未知' : JSON.stringify(value);
    if (spec.chat === 'turn') return `${spec.id}=${now}（${spec.label}，可选 ${allowedText(spec)}）`;
    const range = spec.kind === 'number' ? `（${spec.min}–${spec.max}）` : spec.kind === 'enum' ? `（${spec.choices.map(c => c.value).join('/')}）` : '';
    return `${spec.id}=${now}${range}`;
  }).join('；');
}

/** The per-turn protocol text; `start`/`end` carry this turn's nonce. */
export function settingProposalInstruction(current: string, start: string, end: string, senseNote = ''): string {
  return `【设置提议】用户这句话可能和桌宠设置有关。可调的设置和当前值：${current}。`
    + `用户明确想改其中一项时：正文用一两句自然地回应，不要说已经改好；然后紧接在状态尾注之后附加且仅附加一次：`
    + `${start}{"id":"readout_volume","value":60,"choices":[40,60],"reason":"不超过20字的原因"}${end}。`
    + 'id 只能是这里列出的设置之一，value 和 choices 只能用它允许的值；choices 可省略，最多 4 个同一项的候选值。应用会把它变成选项卡片，用户点了才会改。'
    + '不清楚想改哪一项或改成多少时：不要附加，直接用一句话问用户，可以说出两三个选项。和设置无关、或想改的不在列表里时：不要附加。' + senseNote;
}

export interface ChatSettingProposal {
  spec: AgentSettingSpec;
  value: AgentSettingValue;
  /** Distinct valid values, the proposal first; at most four. */
  options: AgentSettingValue[];
  reason: string;
}

// Control, zero-width and bidi characters never reach the card.
const hidden = (code: number) => code <= 0x1f || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f)
  || (code >= 0x2028 && code <= 0x202e) || (code >= 0x2060 && code <= 0x206f) || code === 0xfeff;
export function cleanReason(value: unknown): string {
  if (typeof value !== 'string') return '';
  return [...[...value].map(char => hidden(char.codePointAt(0)!) ? ' ' : char).join('').replace(/\s+/gu, ' ').trim()].slice(0, 60).join('');
}

/**
 * Strict parse of the private block's JSON. Unknown keys, unknown or unexposed
 * settings (`never`/`read`), any out-of-range value, more than four distinct options,
 * or a proposal that changes nothing → null.
 */
export function parseChatSettingProposal(raw: unknown, current: (id: AgentSettingId) => AgentSettingValue | null,
  specs: readonly AgentSettingSpec[] = AGENT_SETTINGS): ChatSettingProposal | null {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 800) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.getPrototypeOf(data) !== Object.prototype) return null;
  const record = data as Record<string, unknown>;
  if (Object.keys(record).some(key => !['id', 'value', 'choices', 'reason'].includes(key))) return null;
  const spec = typeof record.id === 'string' ? specs.find(item => item.id === record.id) : undefined;
  if (!spec || !exposed(spec)) return null;
  const valid = (value: unknown): AgentSettingValue | null => { try { return validateAgentSettingValue(spec, value); } catch { return null; } };
  const value = valid(record.value);
  if (value === null) return null;
  if (record.choices !== undefined && (!Array.isArray(record.choices) || record.choices.length < 1 || record.choices.length > 4)) return null;
  const options: AgentSettingValue[] = [value];
  for (const item of (record.choices as unknown[] | undefined) ?? []) {
    const choice = valid(item);
    if (choice === null) return null;
    if (!options.includes(choice)) options.push(choice);
  }
  if (options.length > 4) return null;
  if (record.reason !== undefined && typeof record.reason !== 'string') return null;
  const now = current(spec.id);
  if (options.every(option => option === now)) return null;
  return { spec, value, options, reason: cleanReason(record.reason) };
}

/** What the private block names: a sense (`sense_…`, I-137) or a setting. */
export function idIn(raw: string): string | null {
  try { const id = JSON.parse(raw)?.id; return typeof id === 'string' ? id : null; } catch { return null; }
}
