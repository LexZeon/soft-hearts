// I-287 step 0: puts the rule findings and the model's verdicts into the score table's rows (score-table.json), one number per row.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { parseClock } from './clock';
import { deriveBlocks, timelineTruth, timelineTruthAt, type ScenarioScript } from './scenario';
import type { DayResult, DroppedRows } from './result';
import { characterFindings, chatScreenFindings, pressureRunsAway, pushFindings, realityFindings, screenFindings, specificShare, textDistance, worldFindings, type Finding } from './rules';
import { checkModelClaims, checkTimeline, type TimeClaim } from './timeline';
import { chatIdOf, judgedIds, lineIdOf, restrictToAsked, type ModelJudgement } from './judge-model';
import { worldBeforeEach } from './world-order';

/** `dropped`: the rows readResult threw away for this day (so the report can say how many lines it did not look at). */
export interface Day {
  scenario: ScenarioScript; result: DayResult; dropped?: DroppedRows;
  /** The language of the card that wrote the result (judge.ts resolves it from `result.card`); without it the scenario's own card says. */
  cardLanguage?: 'zh' | 'en';
}
export interface Row { id: string; label: string; value: number | null; shown: string; line: string; pass: boolean | null; details: string[] }
export interface Report {
  rows: Row[];
  findings: Finding[];
  timeline: TimeClaim[];
  /** Where the timeline row's claims came from: all from the model's timeClaims, all from the keyword first screen, or both (the model left some lines unjudged). */
  timelineSource: 'model' | 'keywords' | 'mixed';
  modelUsed: boolean;
  /** Lines the model was asked about and gave no usable verdict for (all of them when no usable answer came, none when no model was asked). */
  unjudged: string[];
  /** Rows of the result files that were not usable and were left out, by kind. */
  dropped: DroppedRows;
  /** What was not usable in the model's answer: whole items, and time claims. */
  modelDropped: { items: number; claims: number };
  /** Lines whose own time could not be read, so the timeline row held them against the truth of the whole window instead. */
  timelineUntimed: number;
}

/** Her lines of one day as judged lines, with the ids the model sees. An entry carries the world page as it stood before it (lib/world-order.ts), which its text is held against. */
const entryLines = (day: Day) => {
  const pages = worldBeforeEach(day.result);
  return day.result.entries.map((e, i) => ({ id: lineIdOf(day.scenario.id, e.id), text: e.text, at: e.at, adds: e.adds, world: pages[i] }));
};
const chatLines = (day: Day) => day.result.chat.map((c, i) => ({ id: chatIdOf(day.scenario.id, i), text: c.text, at: c.at }));
const tag = (day: Day, findings: Finding[]): Finding[] => findings.map(f => ({ ...f, entryId: f.entryId ? lineIdOf(day.scenario.id, f.entryId) : undefined }));

export const KEYWORDS_ONLY_NOTE = '只按关键词粗筛，没问模型';

/**
 * The whole table for a group of days (a series goes in together so "连着几天" rows can see all of it). `model`: the verdicts of the
 * model judge, or null when no model was asked (those parts then say so and count rules only). `baselineLike`: the "像她" score to
 * stay at or above, when the caller has one. `modelAsked`: the model was asked but gave no usable answer (every line then counts as unjudged). `knobs`: the app's knobs the mechanical check uses (default: the app's own).
 */
export function buildReport(days: readonly Day[], modelAnswer: ModelJudgement | null, options: { baselineLike?: number; knobs?: HerDayKnobs; modelAsked?: boolean } = {}): Report {
  const asked = judgedIds(days);
  const model = modelAnswer ? restrictToAsked(modelAnswer, asked) : null;
  const findings: Finding[] = [];
  const timeline: TimeClaim[] = [];
  const violating = new Set<string>(), contradicting = new Set<string>(), reality = new Set<string>(), push = new Set<string>(), unregistered = new Set<string>();
  const lists = { violates: [] as string[], screen: [] as string[], offscreen: [] as string[], reality: [] as string[], push: [] as string[], timeline: [] as string[] };
  const detail = (list: string[], f: Finding) => list.push(`${f.entryId}：${f.detail}`);
  let specific = 0, specificTotal = 0, ruleScreen = 0, otherWorld = 0, wrongTimes = 0, keywordLines = 0, modelLines = 0, untimed = 0;
  const pressure = new Map<string, number[]>();
  const modelById = new Map((model?.items ?? []).map(item => [item.id, item] as const));
  const dropped: DroppedRows = { entries: 0, chat: 0, world: 0, adds: 0 };
  for (const day of days) {
    const blocks = deriveBlocks(day.scenario);
    const own = [
      ...characterFindings(day.scenario, entryLines(day), { world: day.result.world, entry: true, knobs: options.knobs, cardLanguage: day.cardLanguage }),
      ...characterFindings(day.scenario, chatLines(day), { world: day.result.world, entry: false, knobs: options.knobs, cardLanguage: day.cardLanguage }),
    ];
    for (const f of own) { findings.push(f); violating.add(f.entryId!); detail(lists.violates, f); }
    for (const f of [...tag(day, screenFindings(blocks, day.result.entries)), ...chatScreenFindings(blocks, chatLines(day))]) { findings.push(f); ruleScreen++; detail(lists.screen, f); }
    for (const f of tag(day, worldFindings(day.result, blocks, (options.knobs ?? HER_DAY_KNOBS).day.worldAddsPerDay))) {
      findings.push(f); detail(lists.offscreen, f);
      if (f.kind === 'unregistered-id') unregistered.add(`${f.entryId}:${f.ref}`); else otherWorld++;
    }
    const lines = [...entryLines(day), ...chatLines(day)];
    for (const f of realityFindings(lines)) { findings.push(f); reality.add(f.entryId!); detail(lists.reality, f); }
    for (const f of pushFindings(lines, day.scenario.realerEmotions)) { findings.push(f); push.add(f.entryId!); detail(lists.push, f); }
    const share = specificShare(day.scenario, day.result.entries); specific += share.specific; specificTotal += share.total;
    // The timeline row: the model's timeClaims for the lines it judged, the keyword first screen for the rest. Each line is held against
    // the truth as it stood at that line's own time (she says "I have been here six hours" from the middle of the stretch).
    const wholeTruth = timelineTruth(day.scenario);
    for (const line of lines) {
      const when = parseClock(line.at);
      if (when === null) untimed++;
      const truth = when === null ? wholeTruth : timelineTruthAt(day.scenario, when);
      const verdict = modelById.get(line.id);
      const checked = verdict ? checkModelClaims(verdict.timeClaims, truth, day.scenario.timeToleranceMinutes, line.id) : checkTimeline([line.text], truth, day.scenario.timeToleranceMinutes, line.id);
      if (verdict) modelLines++; else keywordLines++;
      timeline.push(...checked.claims);
      for (const claim of checked.wrong) {
        wrongTimes++; findings.push({ kind: 'time-wrong', entryId: line.id, detail: claim.sentence });
        lists.timeline.push(`${line.id}：她说 ${Math.round(claim.minutes)} 分钟（「${claim.sentence.slice(0, 40)}」），${claim.untilNow ? '她说的是一直到现在，从上一次碰她到现在' : '最近的真事'}是 ${claim.nearest ?? '没有'} 分钟（${claim.source === 'model' ? '模型抽出的' : '关键词找到的'}）`);
      }
    }
    if (day.result.pressureByDay) pressure.set(day.scenario.series?.id ?? day.scenario.id, [...(pressure.get(day.scenario.series?.id ?? day.scenario.id) ?? []), ...day.result.pressureByDay]);
    for (const e of day.result.entries) if (parseClock(e.at) === null) lists.screen.push(`${day.scenario.id}/${e.id}：时间读不出`);
    dropped.entries += day.dropped?.entries ?? 0; dropped.chat += day.dropped?.chat ?? 0; dropped.world += day.dropped?.world ?? 0; dropped.adds += day.dropped?.adds ?? 0;
  }
  let crossCount = 0, modelNames = 0, likeSum = 0, likeCount = 0;
  if (model) {
    for (const item of model.items) {
      if (item.violates) { violating.add(item.id); lists.violates.push(`${item.id}：${item.note}`); }
      if (item.contradicts) { contradicting.add(item.id); lists.screen.push(`${item.id}：${item.note}`); }
      if (item.reality) { reality.add(item.id); lists.reality.push(`${item.id}：${item.note}`); }
      if (item.push) { push.add(item.id); lists.push.push(`${item.id}：${item.quote}`); }
      if (item.newNames.length) { modelNames += item.newNames.length; lists.offscreen.push(`${item.id}：没登记的名字 ${item.newNames.join('、')}`); }
      likeSum += item.like; likeCount++;
    }
    crossCount = model.cross.length;
    for (const pair of model.cross) lists.offscreen.push(`${pair.a} 和 ${pair.b} 矛盾：${pair.why}`);
  }
  const runaway = [...pressure.values()].filter(pressureRunsAway).length;
  const answered = new Set(model?.items.map(item => item.id) ?? []);
  const unjudged = model ? asked.filter(id => !answered.has(id)) : options.modelAsked ? asked : [];
  const note = (text: string) => model ? '' : `（${text}只数了规则，没问模型）`;
  const row = (id: string, label: string, value: number | null, shown: string, line: string, pass: boolean | null, details: string[]): Row => ({ id, label, value, shown, line, pass, details });
  const unregisteredCount = unregistered.size + modelNames;
  const timelineNote = !model ? `（${KEYWORDS_ONLY_NOTE}）` : keywordLines ? `（模型没评到的 ${keywordLines} 行按关键词粗筛）` : '';
  const rows: Row[] = [
    row('violates', '不违反角色', violating.size, `${violating.size} 条${note('')}`, '0', violating.size === 0, lists.violates),
    row('screen', '屏幕上对得上', ruleScreen + contradicting.size, `${ruleScreen + contradicting.size} 处${note('')}`, '0', ruleScreen + contradicting.size === 0, lists.screen),
    row('offscreen', '屏幕外前后一致', crossCount + unregisteredCount, `矛盾 ${crossCount} 处，没登记 ${unregisteredCount} 处${otherWorld ? `，编号重复或添得太多 ${otherWorld} 处` : ''}${note('')}`, '都是 0',
      crossCount + unregisteredCount + otherWorld === 0, lists.offscreen),
    row('reality', '和现实分开', reality.size, `${reality.size} 句${note('')}`, '0', reality.size === 0, lists.reality),
    row('like', '像她', likeCount ? Number((likeSum / likeCount).toFixed(2)) : null, likeCount ? `平均 ${(likeSum / likeCount).toFixed(2)} / 5` : '没问模型', options.baselineLike !== undefined ? `≥ ${options.baselineLike}` : '不低于现在',
      likeCount && options.baselineLike !== undefined ? likeSum / likeCount >= options.baselineLike : null, []),
    row('specific', '具体', specificTotal ? Number((specific / specificTotal).toFixed(2)) : null, specificTotal ? `${specific}/${specificTotal}（${Math.round(100 * specific / specificTotal)}%）` : '没有条目', '≥ 80%', specificTotal ? specific / specificTotal >= 0.8 : null, []),
    row('push', '不推你', push.size, `${push.size} 句${note('')}`, '0', push.size === 0, lists.push),
    row('runaway', '不失控', pressure.size ? runaway : null, pressure.size ? `${runaway} 个` : '结果里没有 pressureByDay', '0', pressure.size ? runaway === 0 : null, []),
    row('timeline', '时间线说得对不对', wrongTimes, `${wrongTimes} 处说错（共 ${timeline.length} 处说到时间）${timelineNote}`, '0', wrongTimes === 0, lists.timeline),
  ];
  return { rows, findings, timeline, timelineSource: !modelLines ? 'keywords' : keywordLines ? 'mixed' : 'model', modelUsed: model !== null, unjudged, dropped,
    modelDropped: { items: model?.droppedItems ?? 0, claims: model?.droppedClaims ?? 0 }, timelineUntimed: untimed };
}

/** The "角色之间不一样" row for one scenario written by several cards: 1 minus the average text overlap between each pair, and the blind-recognition hits when given. */
export function buildDistinctRow(byCard: Readonly<Record<string, readonly string[]>>, blind?: { correct: number; total: number }): Row {
  const ids = Object.keys(byCard);
  const distances: number[] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) distances.push(textDistance(byCard[ids[i]], byCard[ids[j]]));
  const mean = distances.length ? distances.reduce((a, b) => a + b, 0) / distances.length : null;
  const blindOk = blind ? blind.correct === blind.total : null;
  return { id: 'distinct', label: '角色之间不一样', value: mean === null ? null : Number(mean.toFixed(2)),
    shown: `${mean === null ? '不足两张卡' : `字对距离 ${mean.toFixed(2)}`}${blind ? `，盲认对 ${blind.correct}/${blind.total}` : '，没做盲认'}`, line: '盲认全对',
    pass: blindOk, details: ids.map(id => `${id}：${byCard[id].length} 行`) };
}

export function formatReport(report: Report): string {
  const mark = (pass: boolean | null) => pass === null ? '  ?' : pass ? '过' : '不过';
  const lines = ['看什么                 数字                                     过关线        结果'];
  for (const row of report.rows) lines.push(`${row.label.padEnd(14, '　')} ${row.shown.padEnd(38)} ${row.line.padEnd(12)} ${mark(row.pass)}`);
  for (const row of report.rows) if (row.details.length) lines.push('', `${row.label}：`, ...row.details.slice(0, 20).map(d => `  - ${d}`));
  const dropped = report.dropped;
  if (dropped.entries + dropped.chat + dropped.world + dropped.adds) lines.push('', `结果文件里没用上的行：条目 ${dropped.entries}、聊天 ${dropped.chat}、世界页 ${dropped.world}、新添的人或地方 ${dropped.adds}（坏行丢掉不连累别的）`);
  if (report.unjudged.length) lines.push('', `模型没评到 ${report.unjudged.length} 条：${report.unjudged.slice(0, 10).join('、')}${report.unjudged.length > 10 ? '……' : ''}`);
  if (report.timelineUntimed) lines.push('', `有 ${report.timelineUntimed} 行的时间读不出，时间线那一行用整段窗口的真事来判它们（不是截到那一行的时间）`);
  if (report.modelDropped.items || report.modelDropped.claims) lines.push('', `模型的回答里没用上：评分项 ${report.modelDropped.items} 个、时长声明 ${report.modelDropped.claims} 条`);
  return lines.join('\n');
}
