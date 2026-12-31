// I-287 step 1g: does the small model that keeps her mood book copy out the piece of her reply where she tells her own day, and does adding that one
// optional field make its mood answer worse? Part A: fixed exchanges (her replies built from each card's world page in scripts/her-day/fixtures), each asked
// twice through the app's own judge prompt (speakOnlyJudgePrompt): without the field and with it. Part B: the chat model answers two questions with her
// day's lines in the turn (the app's own herDayChatLines), and the judge is asked about that reply with the field. Every answer is read by the app's own
// readers (parseSpeakOnlyJudgment, readSaid, saidProblem). Nothing of an app profile is read or written; only the preinstalled cards are used.
// Every real call is counted first in the real-call ledger (.local/her-day/ledger.calls.jsonl, lib/ledger.ts) under the batch named on the command line (lib/batch.ts); a 429, a quota or a login failure stops the run.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/said-now-real.ts --dry                     the prompts' sizes, no calls
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/said-now-real.ts --batch i287-1g --small-limit 120 --chat-limit 16 [--cards gene-zh,one-en] [--part a|b|ab]
//   --only now-1,away-1 asks only those exchanges of part A.
// Results: .local/her-day/i287-1g/rows.jsonl and chats.jsonl (one line per answer, written as it comes) and a summary of all of them on the screen.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { HER_DAY_KNOBS } from '../../shared/behaviors/her-day/knobs';
import { herDayChatLines } from '../../shared/memory/her-day/chat-lines';
import { timelineFacts, timelineFactsText } from '../../shared/memory/her-day/facts';
import { readSaid, saidFieldSentence, saidProblem, SAID_FIELD } from '../../shared/memory/her-day/said-now';
import type { HerDayCalendar, HerDayLanguage, HerDayRecord, HerWorldPage } from '../../shared/memory/her-day/types';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, SPEAK_ONLY_JUDGE_SYSTEM } from '../../electron/brain/speak-only/judge';
import { SPEAK_ONLY_REPLY_INSTRUCTION } from '../../electron/brain/speak-only/rules';
import { parseBatch } from './lib/batch';
import { callModel, type CallResult } from './lib/call';
import { presetCard, type DayCard } from './lib/cards';
import { isFatalCallError } from './lib/ledger';
import { exchanges, fixturePage, type Expect } from './lib/said-exchanges';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry');
const small = flag('--model') ?? 'haiku', chatModel = flag('--chat-model') ?? 'opus', part = flag('--part') ?? 'ab';
const labels = (flag('--cards') ?? 'gene-zh,gene-en,one-zh,one-en,mumi-zh,mumi-en').split(',').filter(Boolean);
const only = flag('--only')?.split(',').filter(Boolean) ?? null; // part A: only these exchanges (now-1, away-1, none-1 ...)
const batchArg = dry ? null : parseBatch(args);
if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exit(2); }
const batch = batchArg && 'batch' in batchArg ? batchArg.batch : null;
const HERE = import.meta.dirname, OUT = path.resolve(HERE, '..', '..', '.local', 'her-day', 'i287-1g');

const MIN = 60_000, HOUR = 60 * MIN, OFFSET = 8 * HOUR, DAY = 24 * HOUR;
const calendar: HerDayCalendar = {
  dateKey: ms => new Date(ms + OFFSET).toISOString().slice(0, 10),
  dayStart: ms => Math.floor((ms + OFFSET) / DAY) * DAY - OFFSET,
  nextDayStart: ms => (Math.floor((ms + OFFSET) / DAY) + 1) * DAY - OFFSET,
  minuteOfDay: ms => Math.floor((((ms + OFFSET) % DAY) + DAY) % DAY / MIN),
};
const at = (date: string, hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - OFFSET + h * HOUR + m * MIN; };
const NOW = at('2026-12-10', '09:00');

interface JudgeRow { card: string; exchange: string; expect: Expect | 'chat'; field: boolean; ms: number; input: number | null; cacheWrite: number | null; cacheRead: number | null; output: number | null;
  parsed: boolean; user: boolean; said: unknown; read: { text: string; when: string } | null; problem: string | null; raw: string }

async function judge(card: DayCard, language: HerDayLanguage, name: string, expect: JudgeRow['expect'], user: string, reply: string, field: boolean): Promise<JudgeRow | null> {
  const herDay = field ? { key: SAID_FIELD, sentence: saidFieldSentence(language) } : null;
  const prompt = speakOnlyJudgePrompt({ userText: user, reply, moodNow: '', persona: card.persona, characterId: card.id, herDay });
  if (dry || !batch) { console.log(`judge ${card.id} ${name} field=${field}: ${prompt.length} chars`); return null; }
  const result: CallResult = await callModel({ batch, kind: 'small', label: `said-${card.id}-${name}-${field ? 'on' : 'off'}`, model: small, prompt, system: SPEAK_ONLY_JUDGE_SYSTEM, timeoutMs: 60_000 });
  const parsed = parseSpeakOnlyJudgment(result.text, [], [], field ? SAID_FIELD : undefined);
  const said = parsed?.herDay;
  const read = said === undefined ? null : readSaid(said);
  return { card: card.id, exchange: name, expect, field, ms: result.ms, input: result.usage?.inputTokens ?? null, cacheWrite: result.usage?.cacheCreationInputTokens ?? null,
    cacheRead: result.usage?.cacheReadInputTokens ?? null, output: result.usage?.outputTokens ?? null, parsed: !!parsed, user: !!parsed?.userState,
    said, read, problem: read ? saidProblem(read, { reply, userText: user, language }) : null, raw: result.text };
}

/** Part B: the chat model with her day's lines in the turn (closed overnight, her world, one entry this morning). */
function chatPrompt(card: DayCard, language: HerDayLanguage, page: HerWorldPage, user: string): { system: string; prompt: string; plain: string; lines: string } {
  const gap = { from: at('2026-12-09', '23:00'), to: at('2026-12-10', '08:50'), reason: 'closed' as const };
  const facts = timelineFactsText(timelineFacts({ now: NOW, calendar, blocks: [{ kind: 'with-you', id: 'w0850', from: at('2026-12-10', '08:50'), to: NOW, chats: 1, pats: 0, feeds: 0 }], gaps: [gap], open: null }), language, calendar, NOW);
  const today: HerDayRecord = { date: '2026-12-10', blocks: [], next: [], entries: [] };
  const lines = herDayChatLines({ language, calendar, now: NOW, today, yesterday: null, older: [], firstTurnToday: true, userText: user, world: page, factsText: facts, awayNames: true }, HER_DAY_KNOBS);
  const system = `${card.persona}\n\n${SPEAK_ONLY_REPLY_INSTRUCTION}`;
  const tail = language === 'en' ? `\n\nThe user says: ${user}` : `\n\n用户说：${user}`;
  return { system, prompt: `${lines}${tail}`, plain: tail.trimStart(), lines };
}

mkdirSync(OUT, { recursive: true });
const rows: JudgeRow[] = [];
const chats: Array<Record<string, unknown>> = [];
let stopped = false;
/** Each answer is written down the moment it comes back (a crash later in the run never loses the calls already made). */
function keep(name: 'rows' | 'chats', value: object) {
  appendFileSync(path.join(OUT, `${name}.jsonl`), JSON.stringify(value) + '\n');
  if (name === 'rows') rows.push(value as JudgeRow); else chats.push(value as Record<string, unknown>);
}
for (const label of labels) {
  if (stopped) break;
  const match = /^(gene|one|mumi)-(zh|en)$/u.exec(label);
  if (!match) throw new Error(`only the preinstalled cards here: ${label}`);
  const card = presetCard(match[1] as 'gene' | 'one' | 'mumi', match[2] as 'zh' | 'en');
  const language: HerDayLanguage = card.language === 'en' ? 'en' : 'zh-CN';
  const page = fixturePage(label);
  try {
    if (part.includes('a')) for (const x of exchanges(page, language).filter(x => !only || only.includes(x.name))) for (const field of [false, true]) {
      const row = await judge(card, language, x.name, x.expect, x.user, x.reply, field);
      if (row) keep('rows', row);
    }
    if (part.includes('b')) for (const user of language === 'en' ? ['What did you do last night?', 'Morning! How are you?'] : ['你昨晚干嘛了', '早呀，在干嘛呢']) {
      const p = chatPrompt(card, language, page, user);
      if (dry || !batch) { console.log(`chat ${label} "${user}": lines ${Array.from(p.lines).length} chars; prompt ${Array.from(p.prompt).length} vs ${Array.from(p.plain).length} without`); continue; }
      const reply = await callModel({ batch, kind: 'chat', label: `said-chat-${label}`, model: chatModel, prompt: p.prompt, system: p.system });
      const row = await judge(card, language, `chat:${user}`, 'chat', user, reply.text.trim(), true);
      const worldNames = page.items.map(i => i.name).filter(name => reply.text.includes(name));
      keep('chats', { card: label, user, reply: reply.text.trim(), ms: reply.ms, usage: reply.usage, linesChars: Array.from(p.lines).length, worldNames, leaked: /只是资料|only material|时间线|Timeline/u.test(reply.text), judge: row });
      if (row) keep('rows', row);
    }
  } catch (error) {
    console.error(`${label}: ${(error as Error).message}`);
    if (isFatalCallError(error) || /用完了/u.test((error as Error).message)) { console.error('stopped'); stopped = true; }
  }
}
if (!dry && batch) {
  // The summary covers every run of the batch (the .jsonl files), not only this one.
  const all = <T>(name: string): T[] => { try { return readFileSync(path.join(OUT, `${name}.jsonl`), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as T); } catch { return []; } };
  rows.splice(0, rows.length, ...all<JudgeRow>('rows')); chats.splice(0, chats.length, ...all<Record<string, unknown>>('chats'));
  const a = rows.filter(r => r.expect !== 'chat');
  const share = (list: JudgeRow[], test: (r: JudgeRow) => boolean) => `${list.filter(test).length}/${list.length}`;
  const med = (list: number[]) => { const s = list.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  for (const field of [false, true]) {
    const list = a.filter(r => r.field === field);
    console.log(`field ${field ? 'on ' : 'off'}: parsed ${share(list, r => r.parsed)}, user ${share(list, r => r.user)}, ms median ${med(list.map(r => r.ms))}, input median ${med(list.map(r => (r.input ?? 0) + (r.cacheWrite ?? 0) + (r.cacheRead ?? 0)))}, output median ${med(list.map(r => r.output ?? 0))}`);
  }
  const on = a.filter(r => r.field);
  for (const expect of ['own-now', 'own-away', 'none', 'echo'] as const) {
    const list = on.filter(r => r.expect === expect);
    console.log(`${expect}: written ${share(list, r => r.said !== undefined)}, read ${share(list, r => !!r.read)}, passed checks ${share(list, r => !!r.read && !r.problem)}, problems ${JSON.stringify(list.map(r => r.problem).filter(Boolean))}, when ${JSON.stringify(list.map(r => r.read?.when ?? '-'))}`);
  }
  for (const c of chats) console.log(`chat ${c.card} "${c.user}": names ${JSON.stringify(c.worldNames)}, leaked ${c.leaked}, said ${JSON.stringify((c.judge as JudgeRow | null)?.read ?? null)} problem ${(c.judge as JudgeRow | null)?.problem ?? '-'}`);
}
