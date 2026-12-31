// I-287 steps 1c, 1d: does the inner loop's one call, with her day riding on it, work with the real small model? Each case builds a real her-day host on a temporary
// folder with a fake clock and a hand-written world page (fixtures/), starts the app's own inner loop (lib/loop-call.ts: createInnerLoopHost) and lets its one call go through the
// app's own adapter (decideWithClaude, the small-call socket, an empty temporary working folder). Nothing of an app profile is read or written; only the two preinstalled
// Gene cards (Chinese, English) are used. Every real call is counted first in .local/her-day/ledger.json under the batch named on the command line (lib/batch.ts);
// a 429, a quota or a login failure stops the run and is never retried.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/inner-loop-real.ts --dry                         the prompts, no calls
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/inner-loop-real.ts --batch i287-1c --small-limit 24 --chat-limit 0 [--cases screen-zh,night-en] [--off] [--only-off] [--repeat 5] [--label before]
// Cases: screen-zh screen-en night-zh night-en hidden-zh hidden-en days-zh days-en. `--off` also runs each case with the switch off (the control); `--only-off` runs only those.
// `--repeat N` asks every case N times (a fresh host each time), `--label` is the name of the folder under .local/her-day/<batch>/ that gets the results (default: the batch name).
// Results: .local/her-day/<batch>/<label>/<case>-<on|off>-<n>.json and a table on the screen.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../shared/behaviors/her-day/knobs';
import { readWorldAnswer } from '../../shared/memory/her-day/world';
import { looksLikeNote } from '../../electron/brain';
import { decideWithClaude } from '../../electron/initiative/inner-loop/model';
import { localCalendar } from '../../electron/memory/her-day/calendar';
import { createInnerLoopSource } from '../../electron/memory/her-day/inner-loop-source';
import { createHerDay } from '../../electron/memory/her-day/wiring';
import { parseBatch } from './lib/batch';
import { presetCard } from './lib/cards';
import { isFatalCallError, reserve, type Batch } from './lib/ledger';
import { runInnerLoopCall } from './lib/loop-call';

const args = process.argv.slice(2);
const flagValue = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry');
const withOff = args.includes('--off') || args.includes('--only-off');
const onlyOff = args.includes('--only-off');
const picked = (flagValue('--cases') ?? '').split(',').filter(Boolean);
const repeat = Math.max(1, Math.min(50, Number(flagValue('--repeat') ?? 1) || 1));
const batchArg = dry ? null : parseBatch(args);
if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exit(2); }
const batch: Batch | null = batchArg && 'batch' in batchArg ? batchArg.batch : null;
const label = flagValue('--label') ?? batch?.name ?? 'dry';

const MIN = 60_000, HOUR = 60 * MIN;
const calendar = localCalendar(() => 480);
const stamp = (date: string, hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - 8 * HOUR + h * HOUR + m * MIN; };
const ID = 'real-day-card-0000001';
const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };

interface State { now: number; onScreen: boolean; life: { activity: 'humming'; from: number; to: number }[]; lastStop: { at: number; closedMs: number; exact: true; cause: 'tray'; characterId: string; clockBack: false } | null }
const CASES: Record<string, { language: 'zh' | 'en'; what: string; setup(state: State, tick: (at: number) => void): number }> = {};
for (const language of ['zh', 'en'] as const) {
  CASES[`screen-${language}`] = { language, what: '屏幕上刚结束一段（09:00-09:20 哼歌），09:30 内心循环这次调用', setup: (state, tick) => {
    tick(stamp('2026-12-10', '09:00')); state.life = [{ activity: 'humming', from: stamp('2026-12-10', '09:00'), to: stamp('2026-12-10', '09:20') }]; tick(stamp('2026-12-10', '09:30')); return stamp('2026-12-10', '09:30'); } };
  CASES[`night-${language}`] = { language, what: '软件关了一夜（23:10-08:20），08:30 回来', setup: (state, tick) => {
    state.lastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 10 * MIN, exact: true, cause: 'tray', characterId: ID, clockBack: false }; tick(stamp('2026-12-10', '08:30')); return stamp('2026-12-10', '08:30'); } };
  CASES[`hidden-${language}`] = { language, what: '她被隐藏了两小时（14:00-16:05），16:10 内心循环这次调用', setup: (state, tick) => {
    tick(stamp('2026-12-10', '13:00')); state.onScreen = false; tick(stamp('2026-12-10', '14:00')); state.onScreen = true; tick(stamp('2026-12-10', '16:05')); tick(stamp('2026-12-10', '16:10')); return stamp('2026-12-10', '16:10'); } };
  CASES[`days-${language}`] = { language, what: '软件关了三天（12-07 21:30 到 12-10 08:50），09:00 回来', setup: (state, tick) => {
    state.lastStop = { at: stamp('2026-12-07', '21:30'), closedMs: 59 * HOUR + 20 * MIN, exact: true, cause: 'tray', characterId: ID, clockBack: false }; tick(stamp('2026-12-10', '09:00')); return stamp('2026-12-10', '09:00'); } };
}

interface Outcome {
  case: string; run: number; switch: 'on' | 'off'; what: string; promptChars: number; promptText: string; extraAsked: string; answer: string; decision: string; result: string;
  usage: { inputTokens: number | null; outputTokens: number | null; costUsd: number | null } | null; ms: number | null; kept: { date: string; id: string; source: string; text: string; tell: string; keep: boolean; uses: string[]; adds?: unknown }[];
  /** What the app's filter threw away from her entries (reason -> count), over the whole case. */
  dropped: Record<string, number>; world: number; writtenUntil: number | null; writtenUntilText: string; error: string | null;
}

async function runCase(name: string, on: boolean, run: number): Promise<Outcome> {
  const spec = CASES[name];
  const card = presetCard('gene', spec.language);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-real-'));
  const state: State = { now: 0, onScreen: true, life: [], lastStop: null };
  const dropped: Record<string, number> = {};
  try {
    const host = createHerDay(dir, {
      recording: () => true, currentCharacter: () => ID, characterExists: id => id === ID, herOnScreen: () => state.onScreen, power: () => null,
      lifeLog: () => state.life, lastStop: () => state.lastStop,
      card: id => (id === ID ? { language: spec.language === 'en' ? 'en' : 'zh-CN', bannedPhrases: [], text: card.persona } : null),
      looksLikeNote, journal: line => { for (const [reason, count] of Object.entries(line.dropped)) dropped[reason] = (dropped[reason] ?? 0) + (count ?? 0); },
      now: () => state.now, calendar, flushMs: 0, knobs: on ? ON : HER_DAY_KNOBS,
    });
    const tick = (at: number) => { state.now = at; host.tick(); };
    const now = spec.setup(state, tick);
    state.now = now;
    const fixture = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', `world-gene-${spec.language}.json`), 'utf8'));
    const page = readWorldAnswer(JSON.stringify(fixture), '2026-12-01').page;
    if (!page) throw new Error('the fixture world page did not read');
    await host.saveGeneratedWorld(ID, page);

    let fatal = false;
    const call = await runInnerLoopCall({
      source: createInnerLoopSource(host), characterId: ID, card: { persona: card.persona, mood: card.mood, language: spec.language }, calendar, now, tag: `${name}-${run}`,
      decide: async (prompt, signal) => {
        if (dry || !batch) return { text: '{"action":"none"}' };
        if (!reserve('small', `${name}-${on ? 'on' : 'off'}-${run}`, batch)) throw new Error('批次用完了，没有调用');
        try { return await decideWithClaude(prompt, signal); } catch (error) { fatal = isFatalCallError(error); throw error; }
      },
    });
    await host.flush();
    if (fatal) { console.error(`致命错误（额度、限流或登录）：${call.error}。停下，不重试。`); process.exitCode = 3; }
    const days = host.core.store.days(ID);
    const until = host.core.ledger(ID).writtenUntil;
    return {
      case: name, run, switch: on ? 'on' : 'off', what: spec.what, promptChars: call.prompt.length, promptText: call.prompt, extraAsked: '', answer: call.answer, decision: call.decision, result: call.result, usage: call.usage, ms: call.ms,
      kept: days.flatMap(d => d.entries.map(e => ({ date: d.date, id: e.id, source: e.source, text: e.text, tell: e.tell, keep: e.keep, uses: e.uses, ...(e.adds ? { adds: e.adds } : {}) }))),
      dropped, world: host.world(ID)?.items.length ?? 0,
      writtenUntil: until, writtenUntilText: until ? new Date(until + 8 * HOUR).toISOString().replace('T', ' ').slice(0, 16) : '', error: call.error,
    };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const out = path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', dry ? 'dry' : (batch?.name ?? 'dry'), label);
mkdirSync(out, { recursive: true });
const names = (picked.length ? picked : Object.keys(CASES)).filter(n => CASES[n]);
for (const name of names) {
  for (let run = 1; run <= repeat; run++) {
    for (const on of onlyOff ? [false] : withOff ? [true, false] : [true]) {
      if (process.exitCode === 3) break;
      const outcome = await runCase(name, on, run);
      writeFileSync(path.join(out, `${name}-${outcome.switch}-${run}${dry ? '-dry' : ''}.json`), JSON.stringify(outcome, null, 1));
      const u = outcome.usage;
      console.log(`${name.padEnd(10)} #${run} ${outcome.switch.padEnd(3)} prompt ${String(outcome.promptChars).padStart(5)} 字 in ${u?.inputTokens ?? '-'} out ${u?.outputTokens ?? '-'} ${outcome.ms ?? '-'}ms 决定 ${outcome.decision || '-'}/${outcome.result || '-'} 存下 ${outcome.kept.length} 筛掉 ${JSON.stringify(outcome.dropped)} 指针 ${outcome.writtenUntilText || '-'} ${outcome.error ?? ''}`);
      for (const e of outcome.kept) console.log(`    ${e.date} ${e.id} [${e.source}] ${e.text}${e.adds ? ` (新增 ${JSON.stringify(e.adds)})` : ''}`);
      if (outcome.switch === 'on' && !dry) console.log(`    答：${outcome.answer.replace(/\s+/g, ' ')}`);
    }
  }
}
