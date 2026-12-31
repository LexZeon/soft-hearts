// I-300 A/B (docs/claude/2026-12-15-i300-reply-length.md): how long does she speak with the old prompt text and with the new one?
// The same script runs in two checkouts (the base commit exported next to this one, and this branch); `--label` names the arm.
// The user's own lines come from a private chat snapshot's messages.json (`--messages`), picked into short windows of consecutive lines
// (the same lines for every arm: a seed, never a draw per run), and each window is a new conversation through the app's real chat
// pipeline (scripts/lib/prompt-eval-runner.ts, real Claude, the card from `--card-file`, a temp data folder per window):
//   --mode text   the I-098 speak-only path, as typed chat runs
//   --mode call   the same, with the call's spoken-style lines after the persona (shared/voice/voice-call.ts VOICE_CALL_SPOKEN_STYLE),
//                 and speak-only off, as the call's own prompt builder (electron/voice/voice-companion.ts) has it: her pace sentence is
//                 conversationReplyInstruction. Not the audio path: no recognizer, no voice.
// Console output carries counts and timings only. Raw lines and replies go to `--out` (a private folder), `summary.json` there is numbers only.
// Default fake (no quota); --really-call-claude makes it real. Never touches an app profile.
//
//   --label old|new --mode text|call --messages <messages.json> --card-file <card> --out <dir> [--windows 4] [--per-window 6] [--seed 300] [--pick sitting|long|ask]
//       [--model opus] [--max-calls 30] [--really-call-claude]
//   --compare --out <dir> --labels old,new     numbers of the two arms side by side (from each arm's summary.json)
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { findClaude } from '../electron/brain/claude';
import { startRun } from './lib/real-call-guard';
import { assertPrivateRoot } from './lib/private-root.mjs';
import { loadCardFile, parseCardFileSpec } from './lib/fidelity-card-files';
import { runEval } from './lib/prompt-eval-runner';
import type { EvalScenario } from './lib/prompt-eval-scenarios';
import { VOICE_CALL_SPOKEN_STYLE } from '../shared/voice/voice-call';

const root = path.resolve(import.meta.dirname, '..');
const CLI = {
  values: ['pick', 'label', 'mode', 'messages', 'card-file', 'out', 'windows', 'per-window', 'seed', 'model', 'max-calls', 'labels'],
  flags: ['compare'],
} as const;
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const flag = (name: string) => process.argv.includes(`--${name}`);

interface Message { role: 'user' | 'assistant'; at: number; content: string }
const SITTING_GAP_MS = 30 * 60 * 1000, MAX_LINE_CHARS = 300;
const chars = (text: string) => Array.from(text.replace(/\s+/gu, '')).length;
const sentences = (text: string) => chars(text) ? Math.max(1, text.split(/[。！？!?…\n]+/u).filter(piece => chars(piece) > 0).length) : 0;
const quantile = (sorted: readonly number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1) + 0.5))]! : null;
const dist = (values: readonly number[]) => { const sorted = [...values].sort((a, b) => a - b); return { n: sorted.length, min: sorted[0] ?? null, median: quantile(sorted, 0.5), p90: quantile(sorted, 0.9), max: sorted.at(-1) ?? null }; };

/** A small seeded generator, so every arm reads the same lines. */
function seeded(seed: number) { let state = seed >>> 0 || 1; return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32; }

/** Windows of consecutive user lines inside one sitting; deterministic for a seed. */
export function pickWindows(messages: readonly Message[], windows: number, perWindow: number, seed: number, pick: 'sitting' | 'long' | 'ask' = 'sitting'): string[][] {
  return pickTimed(messages, windows, perWindow, seed, pick).map(window => window.map(line => line.text));
}

/** A picked user line with the time it was sent (the replay keeps the real gaps between lines). */
export interface TimedLine { text: string; at: number }
export function pickTimed(messages: readonly Message[], windows: number, perWindow: number, seed: number, pick: 'sitting' | 'long' | 'ask' = 'sitting'): TimedLine[][] {
  if (pick === 'ask') return pickAsks(messages, windows, perWindow, seed);
  if (pick === 'long') return pickLongest(messages, windows, perWindow);
  const sittings: TimedLine[][] = []; let last = 0;
  for (const message of messages) {
    if (message.role !== 'user') continue;
    const text = message.content.trim();
    if (!text || text.length > MAX_LINE_CHARS) continue;
    if (!sittings.length || message.at - last > SITTING_GAP_MS) sittings.push([]);
    sittings.at(-1)!.push({ text, at: message.at }); last = message.at;
  }
  const usable = sittings.filter(lines => lines.length >= perWindow), random = seeded(seed);
  const order = usable.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  return order.slice(0, windows).sort((a, b) => a - b).map(index => usable[index]!.slice(0, perWindow));
}

/** Requests for something long, written for this test (no private text): each ends a window of earlier real lines. */
export const LONG_ASKS = ['给我讲个小故事吧', '你详细说说你今天都做了什么', '讲讲你最喜欢的一件事，多说一点'] as const;
const REAL_ASK = /给我讲|讲个故事|讲讲/u;

/** `ask`: windows of `perWindow - 1` real lines and then a request for something long: the user's own (when the chat has one) and the written ones. */
function pickAsks(messages: readonly Message[], windows: number, perWindow: number, seed: number): TimedLine[][] {
  const users = messages.filter(message => message.role === 'user' && message.content.trim() && message.content.trim().length <= MAX_LINE_CHARS).map(message => ({ text: message.content.trim(), at: message.at }));
  const out: TimedLine[][] = [];
  const real = users.findIndex((line, index) => index >= perWindow - 1 && REAL_ASK.test(line.text));
  if (real >= 0) out.push(users.slice(real - (perWindow - 1), real + 1));
  const contexts = pickTimed(messages, windows, perWindow - 1, seed, 'sitting');
  for (const [index, ask] of LONG_ASKS.entries()) {
    const context = contexts[index % contexts.length]; if (!context) break;
    out.push([...context, { text: ask, at: context.at(-1)!.at + 60_000 }]);
  }
  return out.slice(0, windows);
}

/** The windows whose consecutive user lines are the longest on average (the lines that invite a long answer), not overlapping, in chat order. */
function pickLongest(messages: readonly Message[], windows: number, perWindow: number): TimedLine[][] {
  const lines: TimedLine[] = messages.filter(message => message.role === 'user' && message.content.trim() && message.content.trim().length <= MAX_LINE_CHARS).map(message => ({ text: message.content.trim(), at: message.at }));
  const scored = Array.from({ length: Math.max(0, lines.length - perWindow + 1) }, (_, start) => ({ start, score: lines.slice(start, start + perWindow).reduce((n, line) => n + chars(line.text), 0) })).sort((a, b) => b.score - a.score || a.start - b.start);
  const taken: number[] = [];
  for (const candidate of scored) { if (taken.length >= windows) break; if (taken.every(start => Math.abs(start - candidate.start) >= perWindow)) taken.push(candidate.start); }
  return taken.sort((a, b) => a - b).map(start => lines.slice(start, start + perWindow));
}

interface ReplyRow { window: number; turn: number; user: string; reply: string; firstCharMs: number | null; endMs: number | null; error: string | null;
  /** The prompt this turn went out with: its size and which lines it carried (numbers and flags only in the summary). */
  promptChars: number | null; recentLine: boolean; oldRule: boolean }

function summarize(rows: readonly ReplyRow[], mode: string) {
  const ok = rows.filter(row => !row.error);
  const replyChars = ok.map(row => chars(row.reply)), replySentences = ok.map(row => sentences(row.reply));
  const first = ok.map(row => row.firstCharMs).filter((value): value is number => typeof value === 'number');
  return {
    mode, turns: rows.length, answered: ok.length, errors: rows.length - ok.length,
    userChars: dist(rows.map(row => chars(row.user))),
    replyChars: dist(replyChars), replySentences: dist(replySentences),
    /** A reply with nothing to show or say (in text: an expression only; in a call: she was silent). */
    emptyReplies: ok.filter(row => chars(row.reply) === 0).length,
    /** A sound or two (嗯, 哦): the shortest thing a call still has. */
    veryShortReplies: ok.filter(row => { const n = chars(row.reply); return n > 0 && n <= 2; }).length,
    over100Chars: ok.filter(row => chars(row.reply) > 100).length,
    promptChars: dist(rows.map(row => row.promptChars).filter((value): value is number => typeof value === 'number')),
    /** How many prompts carried the line of recent lengths, and how many still carried a fixed length rule of the old text. */
    promptsWithRecentLine: rows.filter(row => row.recentLine).length, promptsWithOldRule: rows.filter(row => row.oldRule).length,
    firstCharMs: { n: first.length, ...(() => { const d = dist(first); return { min: d.min, median: d.median, p90: d.p90, max: d.max }; })() },
  };
}

async function run(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), CLI);
  const label = option('label'), mode = option('mode');
  if (!/^[a-z0-9-]{1,16}$/u.test(label) || (mode !== 'text' && mode !== 'call')) throw new Error('--label 和 --mode text|call 都要给。');
  const out = await assertPrivateRoot(option('out') || (() => { throw new Error('--out 要给一个私人文件夹。'); })());
  const messagesFile = option('messages'), cardSpec = option('card-file');
  if (!messagesFile || !cardSpec) throw new Error('--messages 和 --card-file 都要给。');
  const model = option('model', 'opus'), cap = Number(option('max-calls', '30'));
  if (!Number.isInteger(cap) || cap < 1) throw new Error('--max-calls 要是正整数。');
  const messages = JSON.parse(await readFile(path.resolve(messagesFile), 'utf8')) as Message[];
  const timed = pickTimed(messages, Number(option('windows', '4')), Number(option('per-window', '6')), Number(option('seed', '300')), (['long', 'ask'] as const).find(name => name === option('pick')) ?? 'sitting');
  if (!timed.length) throw new Error('没有够长的连续聊天段。');
  const loaded = await loadCardFile(parseCardFileSpec(cardSpec));
  const dir = path.join(out, `${label}-${mode}`); await mkdir(dir, { recursive: true });
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  const scenarios: EvalScenario[] = timed.map((lines, index) => ({ id: `w${index + 1}`, title: `window ${index + 1}`, turns: lines.map(line => ({ user: line.text })) }));
  // Density: the replay runs in seconds, the chat did not. A virtual clock puts each line at its real gap after the one before (the app's own
  // clock reads in the records and in the line about gaps), so the numbers she is told are the ones the user's chat really had.
  const realNow = Date.now.bind(Date); let offset = 0, windowStart = 0;
  Date.now = () => realNow() + offset;
  const userGapsSec = timed.flatMap(lines => lines.slice(1).map((line, index) => Math.round((line.at - lines[index]!.at) / 1000)));
  const rows: ReplyRow[] = []; let used = 0, stopped = '';
  console.log(`i300-ab ${label}/${mode}: ${fake ? 'fake' : 'REAL'}, ${scenarios.length} windows, ${scenarios.reduce((n, s) => n + s.turns.length, 0)} lines, card ${loaded.label}#${loaded.hash}, model ${model}`);
  await runEval({
    label: `${label}-${mode}`, model, repeat: 1, scenarios, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0,
    card: { persona: loaded.card.persona, mood: loaded.card.mood },
    prepareTurn: ({ scenario, index }) => {
      const lines = timed[Number(scenario.id.slice(1)) - 1]!;
      if (index === 0) { offset = 0; windowStart = realNow(); }
      else offset = Math.max(offset, windowStart + (lines[index]!.at - lines[0]!.at) - realNow()); // never backwards
    },
    ...(mode === 'text' ? { speakOnly: true } : { hostContext: () => VOICE_CALL_SPOKEN_STYLE }),
    beforeTurn: () => { if (stopped) throw new Error(`stopped: ${stopped}`); if (++used > cap) throw new Error('--max-calls reached'); },
    onTurn: record => {
      const reply = record.liveVisible.trim(), error = record.error;
      if (error && /429|rate.?limit|quota|usage limit|overloaded/iu.test(error)) stopped = 'quota or rate limit';
      rows.push({ window: Number(record.scenario.slice(1)), turn: record.turn, user: record.user, reply, firstCharMs: record.chunks[0]?.[0] ?? null, endMs: record.endMs, error,
        promptChars: record.prompt ? record.prompt.length : null, recentLine: !!record.prompt?.includes('最近几条的长度'), oldRule: !!record.prompt && /每段一句|用短的口语句子/u.test(record.prompt) });
      console.log(`  ${record.scenario} 第${record.turn}轮 ${chars(reply)} 字 ${sentences(reply)} 句 首字 ${record.chunks[0]?.[0] ?? '-'}ms${error ? ' 出错' : ''}`);
    },
  });
  await writeFile(path.join(dir, 'records.json'), JSON.stringify(rows, null, 2)); // raw lines and replies: private
  const lastTurn = Math.max(...rows.map(row => row.turn));
  const askChars = option('pick') === 'ask' ? rows.filter(row => row.turn === lastTurn).map(row => chars(row.reply)) : undefined; // the replies to the requests for something long
  const summary = { ...summarize(rows, mode), ...(askChars ? { askChars } : {}), userGapsSec: dist(userGapsSec), label, model, real: !fake, card: `${loaded.label}#${loaded.hash}`, stopped: stopped || null };
  await writeFile(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2)); // numbers only
  console.log(JSON.stringify(summary));
}

async function compare(): Promise<void> {
  startRun(process.argv.slice(2), CLI);
  const out = await assertPrivateRoot(option('out')), labels = option('labels', 'old,new').split(',');
  const table: Record<string, unknown> = {};
  for (const mode of ['text', 'call']) for (const label of labels) {
    try { table[`${label}/${mode}`] = JSON.parse(await readFile(path.join(out, `${label}-${mode}`, 'summary.json'), 'utf8')); } catch { /* that arm was not run */ }
  }
  await writeFile(path.join(out, 'compare.json'), JSON.stringify(table, null, 2));
  for (const [arm, value] of Object.entries(table)) {
    const s = value as ReturnType<typeof summarize>;
    console.log(`${arm}: n=${s.answered}/${s.turns} chars min/med/p90/max ${s.replyChars.min}/${s.replyChars.median}/${s.replyChars.p90}/${s.replyChars.max}; sentences ${s.replySentences.min}/${s.replySentences.median}/${s.replySentences.p90}/${s.replySentences.max}; empty ${s.emptyReplies}; <=2 chars ${s.veryShortReplies}; >100 chars ${s.over100Chars}; first char ms med/p90 ${s.firstCharMs.median}/${s.firstCharMs.p90}`);
  }
}

if (import.meta.url === new URL(process.argv[1]!, 'file:///').href || process.argv[1]?.endsWith('i300-ab.ts')) {
  (flag('compare') ? compare() : run()).catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
}
