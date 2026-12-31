// I-287 step 0: how many tokens the inner loop and the diary use per call TODAY (before any "her day" content is added).
// The prompts are made by the app's own functions (innerLoopPrompt in electron/initiative/inner-loop/context.ts, buildDiaryPrompt in
// electron/memory/diary/diary-prompt.ts, the real MoodHost for the mood text), the calls by the app's own adapters (decideWithClaude,
// generateDiaryWithClaude) through the small-call socket, in an empty temporary working folder and a temporary mood folder. No app
// profile is read or written. Real calls are counted in .local/her-day/ledger.json (under the batch named by --batch, with the ceilings of --small-limit and --chat-limit); a 429, quota or
// login failure stops the run and is never retried.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/measure-baseline.ts --dry              prompts only, no calls
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/measure-baseline.ts                    real calls
//   options: --scenario <id> (repeatable; default four), --inner-per-day 3, --diary-model opus, --only inner|diary, --out <file>
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../../electron/mood/mood';
import { innerLoopPrompt, innerLoopQuietAt } from '../../electron/initiative/inner-loop/context';
import { decideWithClaude, INNER_LOOP_MODEL } from '../../electron/initiative/inner-loop/model';
import { buildDiaryPrompt, diaryMaterial, type DiaryChatLine } from '../../electron/memory/diary/diary-prompt';
import { generateDiaryWithClaude } from '../../electron/memory/diary/diary-writer';
import { herLifeDiaryLine } from '../../shared/stage/her-life';
import { proactiveChatBlock } from '../../shared/foundation/proactive-context';
import { smallCall, type ClaudeUsage } from '../../electron/brain';
import { cardFor, type DayCard } from './lib/cards';
import { parseClock } from './lib/clock';
import { parseBatch } from './lib/batch';
import { isFatalCallError, reserve, type Batch, type CallKind } from './lib/ledger';
import { loadScenarios, scenarioById } from './lib/load';
import { deriveBlocks, herLifeLog, type ScenarioScript } from './lib/scenario';

const args = process.argv.slice(2);
const values = (flag: string) => args.flatMap((arg, i) => arg === flag && args[i + 1] ? [args[i + 1]] : []);
const dry = args.includes('--dry');
/** A real run needs its batch (lib/batch.ts); a dry run calls nothing and needs none. */
const batchArg = dry ? null : parseBatch(args);
const only = values('--only')[0] as 'inner' | 'diary' | undefined;
const innerPerDay = Math.max(1, Math.min(4, Number(values('--inner-per-day')[0] ?? 3)));
const DIARY_MODEL = values('--diary-model')[0] ?? 'opus';
const DEFAULT_SCENARIOS = ['s01-tired-user', 's02-song-shop-game', 's03-praise-her', 's09-english-day'];
const MINUTE = 60_000;

export interface Measure {
  scenario: string; card: string; call: 'inner-loop' | 'diary'; detail: string; model: string; promptChars: number;
  uncachedIn: number | null; cacheRead: number | null; cacheWrite: number | null; out: number | null; costUsd: number | null; ms: number | null; error?: string;
}

/** The raw usage of each call, caught at the small-call socket (the app's own wrappers only keep the sums). */
function counting(kind: CallKind, label: string, sink: { usage: ClaudeUsage | null; ms: number; called: boolean }): typeof smallCall {
  return (async (task, signal, emit, ...rest) => {
    if (!reserve(kind, label, (batchArg as { batch: Batch }).batch)) throw new Error('call budget reached');
    const started = performance.now();
    sink.called = true;
    try { sink.usage = await smallCall(task, signal, emit, ...rest); return sink.usage; } finally { sink.ms = Math.round(performance.now() - started); }
  }) as typeof smallCall;
}

/** Where inside the scenario she is on screen and idle: a few real moments (minutes from the scenario's midnight), spread over the day. */
export function momentsFor(scenario: ScenarioScript, count: number): number[] {
  const seen = deriveBlocks(scenario).filter(b => b.kind === 'seen');
  const first = seen[0];
  if (!first) return [];
  const at = [first.from + 60, first.from + 150, (parseClock(scenario.userSays.at(-1)?.at) ?? first.from + 240) + 30, first.from + 330];
  return [...new Set(at.slice(0, count).map(m => seen.find(b => m >= b.from && m < b.to) ? m : first.from + 30))].sort((a, b) => a - b);
}

async function innerLoopMeasures(scenario: ScenarioScript, card: DayCard, directory: string, signal: AbortSignal): Promise<Measure[]> {
  const midnight = (() => { const [y, m, d] = scenario.date.split('-').map(Number); return new Date(y, m - 1, d).getTime(); })();
  const clock = { now: midnight };
  const localMinute = (wall: number) => (wall - midnight) / MINUTE % 1440;
  const host = new MoodHost(directory, () => {}, () => clock.now);
  await host.load();
  host.activate(card.id, card.mood);
  const out: Measure[] = [];
  const chats: { role: 'user'; content: string; createdAt: number }[] = [];
  let sayIndex = 0;
  try {
    for (const [index, moment] of momentsFor(scenario, innerPerDay).entries()) {
      while (sayIndex < scenario.userSays.length && parseClock(scenario.userSays[sayIndex].at)! <= moment) {
        const say = scenario.userSays[sayIndex++];
        clock.now = midnight + parseClock(say.at)! * MINUTE;
        host.event({ type: 'chat', id: `user_${scenario.id}_${sayIndex}` }, card.id);
        chats.push({ role: 'user', content: say.text, createdAt: clock.now });
      }
      clock.now = midnight + moment * MINUTE;
      const kind = index % 2 === 1 ? 'motion' : 'speech';
      const quiet = innerLoopQuietAt(null, localMinute(clock.now));
      const allowSpeech = kind === 'speech' && !quiet.quiet; // at night the app asks without the speech option
      const prompt = innerLoopPrompt({ now: () => clock.now, localMinute, persona: () => card.persona, language: () => '', cardLanguage: () => card.language === 'en' ? 'en' : 'zh-CN',
        mood: () => host.chatContext(), parameters: () => host.get().parameters, lastInteractionAt: () => host.get().snapshot.lastInteractionAt,
        recentChat: () => proactiveChatBlock({ characterId: card.id, rows: chats }, card.id, clock.now, card.language === 'en' ? 'en' : 'zh-CN'),
        profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
      { id: `claim_${index}`, kind, at: clock.now, characterId: card.id }, allowSpeech, quiet);
      const base: Measure = { scenario: scenario.id, card: card.id, call: 'inner-loop', detail: `${kind}${allowSpeech ? '+可说话' : ''} 当天第 ${moment} 分钟`, model: INNER_LOOP_MODEL, promptChars: Array.from(prompt).length,
        uncachedIn: null, cacheRead: null, cacheWrite: null, out: null, costUsd: null, ms: null };
      if (dry) { out.push(base); continue; }
      const sink = { usage: null as ClaudeUsage | null, ms: 0, called: false };
      try {
        await decideWithClaude(prompt, signal, counting('small', `inner ${scenario.id} #${index}`, sink) as never);
        out.push({ ...base, ...fromUsage(sink.usage), ms: sink.ms });
      } catch (error) { out.push({ ...base, ms: sink.ms || null, error: String((error as Error).message).slice(0, 160) }); if (isFatalCallError(error) || /budget/u.test(String((error as Error).message))) throw Object.assign(error as Error, { partial: out }); }
    }
  } finally { await host.flush().catch(() => {}); }
  return out;
}

const fromUsage = (usage: ClaudeUsage | null) => ({ uncachedIn: usage?.inputTokens ?? null, cacheRead: usage?.cacheReadInputTokens ?? null, cacheWrite: usage?.cacheCreationInputTokens ?? null, out: usage?.outputTokens ?? null, costUsd: usage?.costUsd ?? null });

async function diaryMeasure(scenario: ScenarioScript, card: DayCard, signal: AbortSignal): Promise<Measure> {
  const midnight = (() => { const [y, m, d] = scenario.date.split('-').map(Number); return new Date(y, m - 1, d).getTime(); })();
  const lines: DiaryChatLine[] = scenario.userSays.map(s => ({ role: 'user', content: s.text, createdAt: midnight + parseClock(s.at)! * MINUTE }));
  const localMinute = (wall: number) => (wall - midnight) / MINUTE % 1440;
  const prompt = buildDiaryPrompt({ persona: card.persona, language: '', date: scenario.date, relative: '昨天', material: diaryMaterial(lines),
    herLife: herLifeDiaryLine(herLifeLog(scenario).map(e => ({ ...e, from: midnight + e.from, to: midnight + e.to })), midnight, midnight + 1440 * MINUTE, localMinute), english: card.language === 'en' });
  const base: Measure = { scenario: scenario.id, card: card.id, call: 'diary', detail: `${lines.length} 句用户的话，没有她的回复`, model: DIARY_MODEL, promptChars: Array.from(prompt).length,
    uncachedIn: null, cacheRead: null, cacheWrite: null, out: null, costUsd: null, ms: null };
  if (dry) return base;
  const sink = { usage: null as ClaudeUsage | null, ms: 0, called: false };
  try {
    await generateDiaryWithClaude({ prompt, model: DIARY_MODEL }, signal, counting('chat', `diary ${scenario.id}`, sink));
    return { ...base, ...fromUsage(sink.usage), ms: sink.ms };
  } catch (error) { throw Object.assign(error as Error, { partial: [{ ...base, ms: sink.ms || null, error: String((error as Error).message).slice(0, 160) }] }); }
}

export function formatTable(rows: readonly Measure[]): string {
  const n = (v: number | null, digits = 0) => v === null ? '—' : v.toFixed(digits);
  const lines = ['| 剧本日 | 卡 | 调用 | 说明 | 模型 | 提示词字数 | 非缓存输入 | 缓存读 | 缓存写 | 输出 | 花费(美元) | 耗时(秒) |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.scenario} | ${r.card} | ${r.call} | ${r.detail}${r.error ? `（${r.error}）` : ''} | ${r.model} | ${r.promptChars} | ${n(r.uncachedIn)} | ${n(r.cacheRead)} | ${n(r.cacheWrite)} | ${n(r.out)} | ${n(r.costUsd, 4)} | ${r.ms === null ? '—' : (r.ms / 1000).toFixed(1)} |`);
  return lines.join('\n');
}

async function main(): Promise<void> {
  if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exitCode = 2; return; }
  const { scenarios, errors } = loadScenarios();
  if (errors.length) throw new Error(`剧本日有问题：${errors.join('；')}`);
  const ids = values('--scenario').length ? values('--scenario') : DEFAULT_SCENARIOS;
  const rows: Measure[] = [];
  const directory = await mkdtemp(path.join(os.tmpdir(), 'her-day-baseline-'));
  const controller = new AbortController();
  try {
    for (const id of ids) {
      const scenario = scenarioById(scenarios, id);
      if (!scenario) throw new Error(`没有叫 ${id} 的剧本日。`);
      const card = await cardFor(scenario.card);
      if (only !== 'diary') rows.push(...await innerLoopMeasures(scenario, card, await mkdtemp(path.join(directory, 'mood-')), controller.signal));
      if (only !== 'inner') rows.push(await diaryMeasure(scenario, card, controller.signal));
    }
  } catch (error) {
    rows.push(...(((error as { partial?: Measure[] }).partial) ?? []));
    console.error(isFatalCallError(error) ? `额度或登录出了问题，已停止，没有重试：${String((error as Error).message).slice(0, 160)}` : `停止：${String((error as Error).message).slice(0, 200)}`);
    process.exitCode = 1;
  } finally { await rm(directory, { recursive: true, force: true }); }
  const table = formatTable(rows);
  console.log(table);
  const out = values('--out')[0] ?? path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', `baseline-${dry ? 'dry' : 'real'}.json`);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify({ at: new Date().toISOString(), dry, rows }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await main();
