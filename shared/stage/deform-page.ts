/**
 * The soft layer's settings page, 「软软的」 (I-238 + I-256, 11-30: "变形器也要有设置页面。能调一些设置"; docs/claude/2026-12-01-deform-page.md):
 * what the page is made from, with no document in it so it can be tested alone.
 *  - The rows come from `DEFORM_TOOLS` (shared/stage/deform-tuning.ts): a tool that is made gets a row, one that is not made takes no place.
 *    The words of a row are in one table keyed by the tool's name (`SOFT_TOOL_TEXT`), so a new tool without words fails to compile and fails
 *    tests/deform-page.test.ts.
 *  - What the stage tells the page (`SoftReport`: which tool can be used on this model and why not, what a frame costs now) and what the page
 *    asks the stage (`SoftTry`: 「试一下」, she does it by herself once). Both cross the host as plain checked values; nothing else does.
 *  - The patches the page saves (always a part of `DeformSettings`; the host validates again).
 * The words that a user reads are Chinese here and English in src/settings/soft-layer-page.ts (registerUiMessages).
 */
import { DEFORM_BOUNDS, DEFORM_FEELS, DEFORM_TOOLS, FEELS, type DeformFeel, type DeformToolName } from './deform-tuning';
import { DEFORM_REASONS, type DeformReason, type DeformSettings, type DeformToolStatus } from './deform-settings';

/** What every row shows of a tool's settings (a tool may have more fields; the page shows these). */
export interface SoftToolSettings { enabled: boolean; amount: number; rebound?: number; breath?: number }
/** A part of the settings, as the page saves it (the host checks it again; deform-settings.ts normalizeDeformSettings). */
export interface DeformPatch {
  enabled?: boolean;
  softness?: number;
  tools?: { [K in DeformToolName]?: Partial<SoftToolSettings> & { feel?: DeformFeel } };
}

// ---- the words --------------------------------------------------------------------------------------------------------------------------
export interface SoftToolText {
  readonly title: string;
  readonly hint: string;
  /** The tool springs back by itself and the user may make it quicker or slower. */
  readonly rebound?: { readonly title: string; readonly hint: string };
  /** How much her breath shows (a slider of its own, 0..1). */
  readonly breath?: { readonly title: string; readonly hint: string };
  /** What the amount is, in a word (the slider's name); `share`: it is 0..1 of what the tool may do, not of her head's width. */
  readonly amount: string;
  readonly share?: true;
}
/** One entry per tool (a Record over DEFORM_TOOLS: a tool made without words does not compile). */
export const SOFT_TOOL_TEXT: Readonly<Record<DeformToolName, SoftToolText>> = Object.freeze({
  grab: { title: '捏脸', hint: '你捏住她的脸颊往外拉时，脸颊跟着手走，松手后弹回去；周围的皮肤一圈比一圈少，看不出边。',
    amount: '拉得多远', rebound: { title: '回弹快慢', hint: '松手后弹回去有多快：慢就沉一点、闷一点，快就轻一点、跳一下。' } },
  puff: { title: '鼓脸', hint: '她鼓腮、撅嘴、嚼点心时，脸颊从里往外鼓一点；模型自己有鼓腮的形状就用它自己的，不再叠一层。', amount: '鼓得多大' },
  box: { title: '头和身体的肉感', hint: '转头、点头时，头顶和头发外缘、肩膀晚一点跟上再收回；呼吸时胸口和肩看得见起伏；难过、惊讶、开心、笑、说话、被摸头时有一点点形状。都很小，脸上的五官不变形，髋部以下不动。',
    amount: '多少', share: true, breath: { title: '呼吸看得见多少', hint: '她呼吸时胸口往前、肩往上动多少：0 是看不见，和现在一样。快慢跟着她自己的呼吸，困了、睡着了也是。' } },
  eyes: { title: '眼睛更活', hint: '近看时，眼睛转过去，眼睛里的亮点晚一点跟上、过一点点再回来；她难过时亮点轻轻发颤；惊讶时瞳孔和虹膜收一下再慢慢放开。都很小，只动眼睛这一小块；闭眼、眨眼时不动。', amount: '多少', share: true },
  sway: { title: '头发晃一晃', hint: '没有物理带着的头发：她转头、点头、走动时，发梢慢半拍、轻轻晃回来；发根不动，脸和肩膀上不穿插，髋部以下不动。她自己的物理带着的头发不碰。',
    amount: '多少', share: true, rebound: { title: '晃回来快慢', hint: '发梢晃回来有多快：慢就松一点、飘一点，快就利落一点。' } },
  spot: { title: '拉身体和衣服', hint: '你拉她的袖子、衣服、手时，抓住的那一小块先跟着手走，身体再跟上；松手弹回，轻点会凹一下。头发、裙摆这些会自己飘的地方不动。',
    amount: '跟手多远', rebound: { title: '回弹快慢', hint: '松手后弹回去有多快：慢就沉一点、闷一点，快就轻一点、跳一下。' } },
  press: { title: '贴到屏幕', hint: '全屏里亲亲时，她再靠近一点，鼻尖和嘴碰到屏幕这一面，被轻轻压平一点。眼睛不压扁，头发不动，离镜头的安全距离不变。抱抱时她的脸侧得多，先碰到的是眼角，所以抱抱不压。关掉就停在和现在一样的地方。',
    amount: '再靠近多少' },
});

/** Why a tool cannot be used on this model (closed words, shared/stage/deform-settings.ts DEFORM_REASONS), as a short sentence. */
export const SOFT_REASON_TEXT: Readonly<Record<DeformReason, string>> = Object.freeze({
  'no-head': '没认出她的头',
  'no-cheeks': '没认出她的脸颊',
  'no-place': '这个模型上没有可以动的地方',
  'no-eyes': '没认出她的眼睛（要有左右两个眼骨和眼里的高光）',
  'no-loose-hair': '这个模型的头发都由物理带着（或没认出头发）',
});
export const SOFT_FEEL_TEXT: Readonly<Record<DeformFeel, { readonly title: string; readonly hint: string }>> = Object.freeze({
  real: { title: '写实', hint: '像真的皮肉，幅度小、回弹闷（默认）' },
  soft: { title: '软糯', hint: '软一些，幅度中等，回弹有一点弹' },
  toon: { title: '卡通', hint: '漫画那样夸张，幅度最大' },
});
/** Why 「试一下」 did nothing (the answer of SoftTryResult), as a short sentence. */
export const SOFT_TRY_TEXT: Readonly<Record<SoftTryResult, string>> = Object.freeze({
  shown: '她演了一遍。',
  hidden: '她现在藏着，没人看得见，演不了。先让她出来。',
  cannot: '这个模型上演不了这一样。',
  'not-ready': '她还没准备好（模型在载入，或窗口没有回答），过一会儿再试。',
});

// ---- what crosses the host --------------------------------------------------------------------------------------------------------------
/** The tool the page asks for; 'any': whichever she can (the page's top 「试一下」). */
export type SoftTryTool = DeformToolName | 'any';
export interface SoftTry { readonly id: string; readonly tool: SoftTryTool; readonly side: 1 | -1 }
export type SoftTryResult = 'shown' | 'hidden' | 'cannot' | 'not-ready';
export const SOFT_TRY_RESULTS: readonly SoftTryResult[] = Object.freeze(['shown', 'hidden', 'cannot', 'not-ready']);

/** What the stage that shows her tells the page (the host forwards it unchanged after checking it). */
export interface SoftReport {
  /** A model is drawn (false: the page says "load a model"). */
  readonly model: boolean;
  /** The stage has looked at it for the soft layer (it does only while a page asks, so a model nobody asks about costs nothing). */
  readonly looked: boolean;
  /** She has somewhere a tool can work, at all. */
  readonly supported: boolean;
  readonly status: readonly DeformToolStatus[];
  readonly where: 'window' | 'unbound';
  /**
   * Which scene this is: a counter of this stage that goes up every time what it shows changes (another model loaded, another character, the model
   * gone). It names nobody and nothing (no path, no name). An answer and a page's 「试一下」 belong to the scene they were made in; a report of
   * another scene ends them (src/settings/soft-layer-page.ts, electron/stage/soft-link.ts).
   */
  readonly scene: number;
  /** When this report answers a SoftTry. */
  readonly answer?: { readonly id: string; readonly ok: boolean };
}
export const NO_SOFT_REPORT: SoftReport = Object.freeze({ model: false, looked: false, supported: false, status: Object.freeze([]), where: 'window' as const, scene: 0 });

const MAX_ID = 80;
const isToolName = (value: unknown): value is DeformToolName => typeof value === 'string' && (DEFORM_TOOLS as readonly string[]).includes(value);
const own = (value: unknown, key: string): unknown => value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;

/** Anything from a window, down to a report or null (a wrong shape is dropped whole; the numbers are bounded). */
export function parseSoftReport(value: unknown): SoftReport | null {
  const where = own(value, 'where'), status = own(value, 'status');
  if ((where !== 'window' && where !== 'unbound') || own(value, 'model') !== true && own(value, 'model') !== false || !Array.isArray(status) || status.length > DEFORM_TOOLS.length) return null;
  const seen = new Set<string>(), rows: DeformToolStatus[] = [];
  for (const item of status) {
    const tool = own(item, 'tool'), usable = own(item, 'usable'), reason = own(item, 'reason'), ms = own(item, 'ms');
    if (!isToolName(tool) || seen.has(tool) || typeof usable !== 'boolean' || typeof ms !== 'number' || !Number.isFinite(ms)) return null;
    if (reason !== null && !(DEFORM_REASONS as readonly unknown[]).includes(reason)) return null;
    if (usable !== (reason === null)) return null;
    seen.add(tool);
    rows.push({ tool, usable, reason: reason as DeformReason | null, ms: Math.round(Math.min(1000, Math.max(0, ms)) * 1000) / 1000 });
  }
  const answer = own(value, 'answer'), id = own(answer, 'id'), ok = own(answer, 'ok');
  const model = own(value, 'model') === true, looked = model && own(value, 'looked') === true;
  const scene = own(value, 'scene');
  return { model, looked, supported: looked && own(value, 'supported') === true, status: looked ? rows : [], where,
    scene: typeof scene === 'number' && Number.isSafeInteger(scene) && scene >= 0 ? scene : 0,
    ...(typeof id === 'string' && id.length > 0 && id.length <= MAX_ID && typeof ok === 'boolean' ? { answer: { id, ok } } : {}) };
}

/** What the page compares to know "the same scene": a new key is another model, another character or another window (the report's scene counter, with the window and whether a model is drawn). */
export const softSceneKey = (report: SoftReport): string => `${report.model}|${report.where}|${report.scene}`;

/** A request from the page: a tool of the list or 'any', one side. */
export function parseSoftTryRequest(tool: unknown, side?: unknown): { tool: SoftTryTool; side: 1 | -1 } | null {
  if (tool !== 'any' && !isToolName(tool)) return null;
  return { tool, side: side === -1 ? -1 : 1 };
}
export function isSoftTryId(value: unknown): value is string { return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID; }

// ---- the page ---------------------------------------------------------------------------------------------------------------------------
export interface SoftRow {
  readonly tool: DeformToolName;
  readonly text: SoftToolText;
  readonly enabled: boolean;
  readonly amount: number;
  /** The slider's span (shares of her head's width) and step. */
  readonly min: number; readonly max: number; readonly step: number;
  /** null: this tool does not spring back by itself. */
  readonly rebound: number | null;
  /** null: this tool has no breath. */
  readonly breath: number | null;
  /** Usable on this model (true while the stage has not said no, or has not said anything). */
  readonly usable: boolean;
  readonly reason: DeformReason | null;
  /** What it costs a frame now (ms), or null before the stage said. */
  readonly ms: number | null;
}

export function toolSettingsOf(settings: DeformSettings, tool: DeformToolName): SoftToolSettings {
  return (settings.tools as unknown as Record<string, SoftToolSettings>)[tool];
}
function amountSpan(tool: DeformToolName): readonly [number, number] {
  const bounds = (DEFORM_BOUNDS as unknown as Record<string, { amount?: readonly [number, number] } | undefined>)[tool]?.amount;
  return bounds ?? [0, 1];
}

/** The rows, from the list of tools and what the stage said (null: nothing yet). */
export function softRows(settings: DeformSettings, report: SoftReport | null): SoftRow[] {
  return DEFORM_TOOLS.map(tool => {
    const text = SOFT_TOOL_TEXT[tool], mine = toolSettingsOf(settings, tool), said = report?.looked ? report.status.find(entry => entry.tool === tool) : undefined;
    const [min, max] = amountSpan(tool);
    return { tool, text, enabled: mine.enabled === true, amount: mine.amount, min, max, step: text.share ? 0.05 : Math.max(0.001, Math.round((max - min) / 54 * 1000) / 1000),
      rebound: text.rebound && typeof mine.rebound === 'number' ? mine.rebound : null, breath: text.breath && typeof mine.breath === 'number' ? mine.breath : null,
      usable: said ? said.usable : true, reason: said?.reason ?? null, ms: said ? said.ms : null };
  });
}

/** The page's own words when it cannot show rows: no model, or the model has nowhere for anything. */
export type SoftPageState = 'no-model' | 'checking' | 'nothing-here' | 'rows';
export function softPageState(report: SoftReport | null): SoftPageState {
  if (!report || !report.model) return 'no-model';
  if (!report.looked) return 'checking';
  return report.supported ? 'rows' : 'nothing-here';
}

/** What a frame costs, all tools together (ms); null before the stage said. */
export function softCostMs(report: SoftReport | null): number | null {
  return report?.looked ? Math.round(report.status.reduce((sum, entry) => sum + entry.ms, 0) * 1000) / 1000 : null;
}

/** The share a slider shows (a part of her head's width) as a percentage. */
export const softPercent = (amount: number): string => `${Math.round(amount * 1000) / 10}%`;

// ---- patches ----------------------------------------------------------------------------------------------------------------------------
export const softMasterPatch = (enabled: boolean): DeformPatch => ({ enabled });
/** The feel of the whole: it is the grab's, and the pulled piece goes by it too (its springs and, with another feel, its amount: deform-settings.ts). */
export const FEEL_TOOL: DeformToolName = 'grab';
export const softFeelPatch = (feel: DeformFeel): DeformPatch => ({ tools: { [FEEL_TOOL]: { feel } } });
export const softToolPatch = (tool: DeformToolName, part: Partial<SoftToolSettings>): DeformPatch => ({ tools: { [tool]: part } });
/** The feel the page shows as chosen (the grab's). */
export const softFeelOf = (settings: DeformSettings): DeformFeel => (settings.tools as unknown as Record<string, { feel?: DeformFeel }>)[FEEL_TOOL]?.feel ?? 'real';
// ---- the internal channel (set_setting / list_settings; three-way: the page, her chat and the user's own Claude) ---------------------------
/**
 * The switches the channel can change: the master switch, the overall feel, and for every tool in DEFORM_TOOLS its switch and its amount
 * (a whole number of per cent of her head's width). tests/deform-page.test.ts fails when a tool has no setting in the catalog
 * (shared/safety/agent-channel-catalog.json), so a tool made later gets its words there too.
 */
export type SoftSettingId = 'soft_layer' | 'soft_feel' | `soft_${DeformToolName}` | `soft_${DeformToolName}_amount` | `soft_${DeformToolName}_rebound` | `soft_${DeformToolName}_breath`;
/** A tool that springs back by itself (its words have a `rebound`) has a third: how quick, 0 slow to 100 quick; one her breath shows in (a `breath`): how much, 0 to 100. */
export const SOFT_SETTING_IDS: readonly SoftSettingId[] = Object.freeze(['soft_layer', 'soft_feel', ...DEFORM_TOOLS.flatMap(tool =>
  [`soft_${tool}` as const, `soft_${tool}_amount` as const, ...(SOFT_TOOL_TEXT[tool].rebound ? [`soft_${tool}_rebound` as const] : []), ...(SOFT_TOOL_TEXT[tool].breath ? [`soft_${tool}_breath` as const] : [])])]);
export const isSoftSettingId = (id: unknown): id is SoftSettingId => typeof id === 'string' && (SOFT_SETTING_IDS as readonly string[]).includes(id);
/** The per cent a tool's amount can be given in (the bounds of the slider). */
export function softAmountPercents(tool: DeformToolName): { min: number; max: number } {
  const [min, max] = amountSpan(tool);
  return { min: Math.ceil(min * 100 - 1e-9), max: Math.floor(max * 100 + 1e-9) };
}
type SoftSettingPart = 'enabled' | 'amount' | 'rebound' | 'breath';
const toolOfSetting = (id: SoftSettingId): { tool: DeformToolName; part: SoftSettingPart } | null => {
  for (const tool of DEFORM_TOOLS) {
    if (id === `soft_${tool}`) return { tool, part: 'enabled' };
    if (id === `soft_${tool}_amount`) return { tool, part: 'amount' };
    if (id === `soft_${tool}_rebound` && SOFT_TOOL_TEXT[tool].rebound) return { tool, part: 'rebound' };
    if (id === `soft_${tool}_breath` && SOFT_TOOL_TEXT[tool].breath) return { tool, part: 'breath' };
  }
  return null;
};
/** What a value of a channel setting changes: a part of the settings, or null for a value the setting does not take (the host checks the value first). */
export function softSettingPatch(id: SoftSettingId, value: unknown): DeformPatch | null {
  if (id === 'soft_layer') return typeof value === 'boolean' ? softMasterPatch(value) : null;
  if (id === 'soft_feel') { const feel = SOFT_FEELS.find(item => item === value); return feel ? softFeelPatch(feel) : null; }
  const mine = toolOfSetting(id);
  if (!mine) return null;
  if (mine.part === 'enabled') return typeof value === 'boolean' ? softToolPatch(mine.tool, { enabled: value }) : null;
  if (mine.part === 'rebound') return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? softToolPatch(mine.tool, { rebound: value / 100 }) : null;
  if (mine.part === 'breath') return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? softToolPatch(mine.tool, { breath: value / 100 }) : null;
  const { min, max } = softAmountPercents(mine.tool);
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? softToolPatch(mine.tool, { amount: value / 100 }) : null;
}
/**
 * The way back of one channel setting: the exact value it had (the channel reads whole percents, 4.7 % is kept), and for the feel the two amounts it
 * brought along with it, each only while it still is the one the change left (one the user moved since stays).
 */
export function softSettingBack(id: SoftSettingId, before: DeformSettings, after: DeformSettings, now: DeformSettings): DeformPatch | null {
  if (id === 'soft_feel') {
    const amount = (tool: 'grab' | 'spot') => now.tools[tool].amount === after.tools[tool].amount ? before.tools[tool].amount : now.tools[tool].amount;
    return { tools: { grab: { feel: before.tools.grab.feel, amount: amount('grab') }, spot: { amount: amount('spot') } } };
  }
  const mine = toolOfSetting(id);
  if (!mine) return softSettingPatch(id, softSettingValue(id, before));
  const was = toolSettingsOf(before, mine.tool)[mine.part];
  return was === undefined ? softSettingPatch(id, softSettingValue(id, before)) : softToolPatch(mine.tool, { [mine.part]: was });
}
/** What a channel setting reads now (null: the settings are not known). */
export function softSettingValue(id: SoftSettingId, settings: DeformSettings | null | undefined): boolean | number | string | null {
  if (!settings) return null;
  if (id === 'soft_layer') return settings.enabled === true;
  if (id === 'soft_feel') return softFeelOf(settings);
  const mine = toolOfSetting(id);
  if (!mine) return null;
  const tool = toolSettingsOf(settings, mine.tool);
  return mine.part === 'amount' ? Math.round(tool.amount * 100) : mine.part === 'rebound' ? Math.round((tool.rebound ?? 0.5) * 100) : mine.part === 'breath' ? Math.round((tool.breath ?? 0.5) * 100) : tool.enabled === true;
}

/** A feel's amount for the slider's hint (shares of her head's width). */
export const softFeelAmount = (feel: DeformFeel): number => FEELS[feel].amount;
export const SOFT_FEELS: readonly DeformFeel[] = DEFORM_FEELS;
