// I-287 step 1d: puts a scenario day (a window of fake-clock time, scripts/her-day/README.md) through the app's own logic and hands back a result file the judge reads.
//
//  - The host is the real one (createHerDay, the master switch on, a temporary folder that is deleted afterwards); the clock is a variable the scenario moves.
//    What the app would feel is fed as the app feels it: her window shown / hidden, the screen locked, the computer asleep, the app started and quit (a new
//    host is made at every start, with the stop record of the run before), the user's words, pats and feedings, her own-life log.
//  - The inner loop's one call is made at the moments the app's rules ask for her day to ride on it, by the app's own source (createInnerLoopSource): right
//    after she is seen again (the first call back; a few more while stretches are still waiting, the way the next calls would), and a little after a stretch
//    of her own screen time ends. The tool offers those moments; what the source then puts in the prompt, what is kept, what the pointer does is the app's. A moment at
//    which the source adds nothing is an ordinary call and is not made here (nothing to learn, and it would only cost).
//  - Where an answer comes from is the caller's (`answer`): the real small model or the fixture of lib/fixture-answers.ts.
//  - The world page is the one the caller hands in (a hand-written fixture); nothing here generates it.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { readWorldAnswer } from '../../../shared/memory/her-day/world';
import type { HerDayBlock, HerDayRecord, HerWorldPage } from '../../../shared/memory/her-day/types';
import type { HerLifeLogEntry } from '../../../shared/stage';
import { looksLikeNote } from '../../../electron/brain';
import { localCalendar } from '../../../electron/memory/her-day/calendar';
import type { HerDayHost } from '../../../electron/memory/her-day/host';
import { createInnerLoopSource, type HerDayInnerSource } from '../../../electron/memory/her-day/inner-loop-source';
import { createHerDay } from '../../../electron/memory/her-day/wiring';
import type { DayCard } from './cards';
import { addDays, formatClock, parseClock } from './clock';
import { runInnerLoopCall, type LoopAnswer } from './loop-call';
import type { DayResult } from './result';
import { deriveBlocks, type ScenarioScript } from './scenario';

const MIN = 60_000;
const TICK_EVERY = 10; // minutes: the app's clock ticks every second; the host only does something when something changes or half an hour has passed

/** The answer function may throw this to say "no more calls" (the ledger's ceiling, a quota or a login failure). */
export class RunStop extends Error { constructor(message: string) { super(message); this.name = 'RunStop'; } }

export interface CallRecord {
  scenario: string; at: string; kind: 'return' | 'screen'; prompt: string; answer: string; decision: string; result: string;
  usage: { inputTokens: number | null; outputTokens: number | null; costUsd: number | null } | null; ms: number | null; error: string | null;
  /** What the app kept and what its filter threw away for this call (reason -> count). */
  kept: number; dropped: Record<string, number>;
}
export interface RunDayInput {
  scenarios: readonly ScenarioScript[];
  card: DayCard;
  /** The hand-written world of this card in the shape of the world answer (scripts/her-day/fixtures/). */
  world: unknown;
  answer(prompt: string, call: { tag: string; kind: 'return' | 'screen'; scenario: string; language: 'zh' | 'en'; signal: AbortSignal }): Promise<LoopAnswer>;
  knobs?: HerDayKnobs;
  /** Leave out the calls after a stretch of her own screen time (return calls only). */
  returnsOnly?: boolean;
  /** At most this many calls in all (default 60). */
  maxCalls?: number;
  /** After a call that wrote about a stretch nobody saw, how many more calls come while she stays (the next calls would come, default 3). */
  followUps?: number;
  /** One line of progress when a call starts and ends (the tool prints them). */
  progress?(line: string): void;
  /** Minutes after she is seen again until the first call (default 3). */
  returnAfterMinutes?: number;
  /** Minutes after a stretch of screen time ends until the call (default 2). */
  screenAfterMinutes?: number;
}
export interface RunDayOutput {
  results: DayResult[];
  calls: CallRecord[];
  /** What the app's filter threw away over the whole run (reason -> count), and how many entries it kept. */
  dropped: Record<string, number>;
  kept: number;
  stopped: string | null;
}

interface Flags { on: boolean; locked: boolean; asleep: boolean }
type Action = { type: 'visibility'; event: string } | { type: 'interaction'; kind: 'chat' | 'pat' | 'feed' } | { type: 'tick' } | { type: 'call'; kind: 'return' | 'screen'; followUps: number };
interface Item { at: number; order: number; action: Action; scenario: ScenarioScript; start: number }
const ORDER = { visibility: 0, interaction: 1, tick: 2, call: 3 } as const;

export async function runDays(input: RunDayInput): Promise<RunDayOutput> {
  // The script ticks every TICK_EVERY minutes; the app's clock ran in between, so a step between two ticks is not the clock standing still (step 1j).
  const knobs: HerDayKnobs = { ...(input.knobs ?? HER_DAY_KNOBS), live: { ...(input.knobs ?? HER_DAY_KNOBS).live, writing: true, stallSeconds: Number.POSITIVE_INFINITY } };
  const calendar = localCalendar(() => 0);
  const language = input.card.language;
  const characterId = `real-day-${input.card.id}`;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-run-'));
  const state = { now: 0, flags: { on: true, locked: false, asleep: false } as Flags, life: [] as HerLifeLogEntry[], lastStop: null as null | { at: number; closedMs: number; exact: true; cause: 'tray'; characterId: string; clockBack: false } };
  const journal: { source: string; kept: number; dropped: Record<string, number> }[] = [];
  const calls: CallRecord[] = [];
  let host: HerDayHost | null = null;
  let source: HerDayInnerSource | null = null;
  let stopped: string | null = null;
  const stamp = (scenario: ScenarioScript) => Date.parse(`${scenario.date}T00:00:00Z`);

  const open = (): HerDayHost => createHerDay(dir, {
    recording: () => true, currentCharacter: () => characterId, characterExists: id => id === characterId,
    herOnScreen: () => state.flags.on, power: () => ({ locked: state.flags.locked, asleep: state.flags.asleep }),
    lifeLog: (_id, now) => state.life.filter(entry => entry.to <= now), lastStop: () => state.lastStop,
    card: id => (id === characterId ? { language: language === 'en' ? 'en' : 'zh-CN', bannedPhrases: [], text: input.card.persona } : null),
    looksLikeNote, journal: line => { journal.push({ source: line.source, kept: line.kept, dropped: line.dropped as Record<string, number> }); },
    now: () => state.now, calendar, flushMs: 0, knobs,
  });
  const seen = () => state.flags.on && !state.flags.locked && !state.flags.asleep;
  const tick = (at: number) => { state.now = at; host?.tick(); };

  try {
    let lastQuit = stamp(input.scenarios[0]);
    let lastCallKey = '';
    for (const scenario of input.scenarios) {
      const zero = stamp(scenario);
      // A window starts closed (README): a run that was still going at the end of the one before ends here.
      if (host) { await host.flush(); host = null; source = null; lastQuit = zero; }
      state.life.push(...scenario.herLife.map(row => ({ activity: row.activity as HerLifeLogEntry['activity'], from: zero + parseClock(row.from)! * MIN, to: zero + parseClock(row.to)! * MIN })));
      const queue: Item[] = [];
      const push = (minutes: number, action: Action) => { queue.push({ at: zero + minutes * MIN, order: ORDER[action.type], action, scenario, start: zero }); };
      for (const row of scenario.visibility) push(parseClock(row.at)!, { type: 'visibility', event: row.event });
      for (const row of scenario.userSays) push(parseClock(row.at)!, { type: 'interaction', kind: 'chat' });
      for (const row of scenario.interactions) push(parseClock(row.at)!, { type: 'interaction', kind: row.kind });
      for (let minute = 0; minute <= scenario.spanDays * 1440; minute += TICK_EVERY) push(minute, { type: 'tick' });
      if (!input.returnsOnly) for (const row of scenario.herLife) push(parseClock(row.to)! + (input.screenAfterMinutes ?? 2), { type: 'call', kind: 'screen', followUps: 0 });
      const take = () => { queue.sort((a, b) => a.at - b.at || a.order - b.order); return queue.shift(); };
      for (let item = take(); item; item = take()) {
        const { action } = item;
        if (action.type === 'tick') { if (host) tick(item.at); continue; }
        if (action.type === 'visibility') {
          const became = applyVisibility(action.event);
          if (became === 'start') {
            host = open(); source = createInnerLoopSource(host);
            state.lastStop = { at: lastQuit, closedMs: Math.max(0, item.at - lastQuit), exact: true, cause: 'tray', characterId, clockBack: false };
            tick(item.at);
            if (!host.world(characterId)) {
              const page = readWorldAnswer(JSON.stringify(input.world), scenario.date).page as HerWorldPage | null;
              if (!page) throw new Error('the world page of this run did not read');
              await host.saveGeneratedWorld(characterId, page);
            }
          } else if (became === 'quit') { if (host) { tick(item.at); await host.flush(); } host = null; source = null; lastQuit = item.at; continue; }
          else if (host) tick(item.at);
          if (host && seen() && (became === 'start' || became === 'back')) push((item.at - zero) / MIN + (input.returnAfterMinutes ?? 3), { type: 'call', kind: 'return', followUps: input.followUps ?? 3 });
          continue;
        }
        if (action.type === 'interaction') { if (host && seen()) { tick(item.at); host.noteInteraction(characterId, action.kind, item.at); } continue; }
        // a call
        if (!host || !source || !seen() || stopped || calls.length >= (input.maxCalls ?? 60)) continue;
        tick(item.at);
        const key = `${scenario.id}|${item.at}|${action.kind}`;
        if (key === lastCallKey) continue;
        lastCallKey = key;
        let kind: 'return' | 'screen' | 'none' = 'none';
        const wrapped: HerDayInnerSource = { waitMs: () => source!.waitMs(), begin: async id => { const call = await source!.begin(id); kind = call ? (/"away"/u.test(call.text) ? 'return' : 'screen') : 'none'; return call; } };
        const before = journal.length;
        input.progress?.(`调用 ${scenario.id} ${formatClock((item.at - zero) / MIN)}`);
        const tag = `${scenario.id}-${formatClock((item.at - zero) / MIN).replace(':', 'h')}`;
        const outcome = await runInnerLoopCall({
          source: wrapped, characterId, card: { persona: input.card.persona, mood: input.card.mood, language }, calendar, now: item.at, tag,
          decide: async (prompt, signal) => {
            if (kind === 'none') return { text: '{"action":"none"}', usage: null };
            try { return await input.answer(prompt, { tag, kind, scenario: scenario.id, language, signal }); }
            catch (error) { if (error instanceof RunStop) stopped = error.message; throw error; }
          },
        });
        await host.flush();
        input.progress?.(`  → ${kind}${outcome.error ? ` 出错 ${outcome.error}` : `，${outcome.ms ?? 0}ms`}`);
        if (kind === 'none') continue;
        const lines = journal.slice(before);
        const dropped: Record<string, number> = {};
        for (const line of lines) for (const [reason, count] of Object.entries(line.dropped)) dropped[reason] = (dropped[reason] ?? 0) + (count ?? 0);
        calls.push({ scenario: scenario.id, at: formatClock((item.at - zero) / MIN), kind, prompt: outcome.prompt, answer: outcome.answer, decision: outcome.decision, result: outcome.result, usage: outcome.usage, ms: outcome.ms, error: outcome.error,
          kept: lines.reduce((sum, line) => sum + line.kept, 0), dropped });
        // The next calls: while stretches nobody saw her are still waiting, the next call that comes asks about the next one.
        if (kind === 'return' && action.followUps > 0 && !stopped) push((item.at - zero) / MIN + 10, { type: 'call', kind: 'return', followUps: action.followUps - 1 });
      }
    }
    if (host) await host.flush();
    const reader = host ?? open(); // what the days hold is read back from the folder, the way the app would the next morning
    const days = reader.store.days(characterId), world = reader.world(characterId);
    const results = input.scenarios.map(scenario => toResult(scenario, days, world, input.card.id));
    const dropped: Record<string, number> = {};
    for (const line of journal) for (const [reason, count] of Object.entries(line.dropped)) dropped[reason] = (dropped[reason] ?? 0) + (count ?? 0);
    return { results, calls, dropped, kept: journal.reduce((sum, line) => sum + line.kept, 0), stopped };
  } finally { rmSync(dir, { recursive: true, force: true }); }

  /** The flags after one visibility event; says what it was for the host ('start': a new run; 'quit'; 'back': she is seen again; null: anything else). */
  function applyVisibility(event: string): 'start' | 'quit' | 'back' | null {
    const f = state.flags;
    switch (event) {
      case 'start': state.flags = { on: true, locked: false, asleep: false }; return 'start';
      case 'quit': return 'quit';
      case 'hide': f.on = false; return null;
      case 'show': f.on = true; return 'back';
      case 'lock': f.locked = true; return null;
      case 'unlock': f.locked = false; return f.on && !f.asleep ? 'back' : null;
      case 'sleep': f.asleep = true; return null;
      case 'wake': f.asleep = false; return f.on && !f.locked ? 'back' : null;
      default: return null;
    }
  }
}

/**
 * Converts days stored by the host into a result of one scenario: the entries of the days in the window, each hung on the block of the scenario it falls in
 * (the app's blocks come from her own-life log, the scenario's from the visible stretches: an app block of screen time sits inside one scenario "seen" block).
 */
export function toResult(scenario: ScenarioScript, days: readonly HerDayRecord[], world: HerWorldPage | null, cardLabel: string): DayResult {
  const zero = Date.parse(`${scenario.date}T00:00:00Z`);
  const blocks = deriveBlocks(scenario);
  const dates = new Set(Array.from({ length: scenario.spanDays }, (_, i) => addDays(scenario.date, i)));
  const worldItems = (kinds: readonly string[]) => (world?.items ?? []).filter(item => kinds.includes(item.kind)).map(item => ({ id: item.id, name: item.name, ...(item.note ? { note: item.note } : {}) }));
  const entries: DayResult['entries'] = [];
  for (const day of days.filter(d => dates.has(d.date))) {
    for (const entry of day.entries) {
      const app = day.blocks.find(b => b.id === entry.block);
      const blockKey = entry.block === '' ? '' : app ? scenarioBlockOf(app, day.date, zero, blocks) : `unknown:${entry.block}`;
      const add = entry.adds ? (world?.items ?? []).find(item => item.name === entry.adds!.name) : undefined;
      entries.push({ id: `${day.date}-${entry.id}`, blockKey, at: formatClock((entry.at - zero) / MIN), text: entry.text, refs: [...entry.uses],
        adds: entry.adds ? [{ id: add?.id ?? 'w?', kind: entry.adds.kind === 'place' ? 'place' : 'person', name: entry.adds.name }] : [], source: entry.source });
    }
  }
  return { format: 'her-day-result', version: 1, scenario: scenario.id, card: cardLabel, world: { places: worldItems(['home', 'place']), people: worldItems(['being']), ...(worldItems(['habit', 'like']).length ? { things: worldItems(['habit', 'like']) } : {}) }, entries, chat: [] };
}

/** The scenario's block (same kind, same local date) an app block overlaps most; '' kinds the scenario does not know (with-you) come back as such. */
function scenarioBlockOf(app: HerDayBlock, date: string, zero: number, blocks: ReturnType<typeof deriveBlocks>): string {
  if (app.kind === 'with-you') return `none:${app.id}`;
  const from = (app.from - zero) / MIN, to = (app.to - zero) / MIN;
  let best: { key: string; overlap: number } | null = null;
  for (const block of blocks) {
    if (block.date !== date || block.kind !== app.kind) continue;
    const overlap = Math.min(to, block.to) - Math.max(from, block.from);
    if (overlap > 0 && (!best || overlap > best.overlap)) best = { key: block.key, overlap };
  }
  return best?.key ?? `none:${app.id}`;
}
