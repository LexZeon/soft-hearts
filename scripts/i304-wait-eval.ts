// I-304 with the real Claude, second and third round (docs/claude/2026-12-22-i304-wait-for-answer.md, "第二轮"). Made-up talks (i304-wait-talks.ts) and the
// preinstalled cards Gene, One and Mumi only; no app profile is read or written. It runs the app's own parts: CompanionService with the persistent
// Claude Code process, then the note the small model keeps about her reply (speak-only's judge) with the wait's field; for someone else on stage
// (her own tail keeps her mood) the same question by itself.
//   --stage chat    her replies and what the note says about waiting.
//   --stage lines   her line when no answer came, for the waits of --chat (a chat.jsonl; default the one in --out) that --set names (LINE_SETS in
//                   i304-wait-talks.ts), through moments/wait-line.ts; for a stage talk, her stage call. --name: the file in --out (default lines).
//   --stage notes   the note kept about a few of those replies again, told how often she waited lately (third round: it changed nothing, not in the app).
//   --stage sheets  blind.md (the talks and the second lines, not a word about the facts) and key.md, from lines.jsonl.
// Default fake (no quota); --really-call-claude makes it real. Every real call is written to the ledger in --out before it is made; past the batch's number none is
// made; a limit message stops the run, never a retry. A reply already in chat.jsonl is not asked again.
//   --out <dir> --stage chat|lines|notes|sheets [--talks a,b] [--set final] [--chat file] [--name lines] [--really-call-claude]
import path from 'node:path';
import os from 'node:os';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { findClaude } from '../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../electron/brain/claude-session-prompt';
import type { CompanionService } from '../electron/brain/companion';
import { chimeLinePrompt } from '../electron/brain/stage-chat/facts';
import { chimeLineWithClaude, waitLineWithClaude } from '../electron/brain/stage-chat/model';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, SPEAK_ONLY_JUDGE_SYSTEM } from '../electron/brain/speak-only/judge';
import { quickLineWithClaude } from '../electron/initiative/inner-loop/model';
import { waitLine } from '../electron/initiative/moments/wait-line';
import { MoodHost } from '../electron/mood/mood';
import { compileCharacterPersona, effectiveCharacterMood } from '../shared/cards/character-cards';
import { lineStart, readWait, waitedLine, waitFieldSentence, waitWords, WAIT_FIELD } from '../shared/behaviors/alarms/wait';
import { moodNowCompact } from '../shared/foundation/mood-guide';
import { proactiveChatBlock } from '../shared/foundation/proactive-context';
import { parseSenseLine } from '../shared/senses/sense-router';
import { MUMI_PRESET, ONE_PRESET, GENE_PRESET } from '../electron/cards/gene-preinstalled-card';
import { startRun } from './lib/real-call-guard';
import { assertPrivateRoot } from './lib/private-root.mjs';
import { runEval } from './lib/prompt-eval-runner';
import { reserve, type Batch } from './her-day/lib/ledger';
import { LINE_SETS, scenarioOf, TALKS, type CardId, type Talk } from './i304-wait-talks';

const root = path.resolve(import.meta.dirname, '..');
const CLI = { values: ['out', 'stage', 'talks', 'set', 'chat', 'name'], flags: [] } as const;
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CARDS = { gene: GENE_PRESET, one: ONE_PRESET, mumi: MUMI_PRESET } as const;
const NAMES = { gene: 'Gene', one: 'One', mumi: 'Mumi' } as const;
const BATCH: Batch = { name: 'i304-round4', limits: { small: 0, chat: 15 } }; // the same ledger file as round three (i304-round3, 45 of 45)
const STOP = /429|rate.?limit|quota|usage limit|overloaded|login|账本上限/iu;
let stopped = '';

interface Row { card: CardId; talk: string; stage: boolean; hope: boolean; important: boolean; user: string; history: Talk['history']; reply: string; note: string; value: unknown; waitMs: number | null; noted: boolean; firstMs: number | null; endMs: number; noteMs: number | null; model: string | null; error: string | null }
interface LineRow { card: CardId; talk: string; stage: boolean; important: boolean; waitMs: number; touched: string[]; began: string[]; activity: string; user: string; history: Talk['history']; reply: string; raw: string; line: string | null; ms: number }

async function rows<T>(file: string): Promise<T[]> { try { return (await readFile(file, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as T); } catch { return []; } }
const SENTENCE = waitFieldSentence();
const paid = (out: string, fake: boolean, run: string) => { if (stopped) throw new Error(stopped); if (!fake && !reserve('chat', run, BATCH, path.join(out, 'ledger.json'))) throw new Error('账本上限到了，没有调用'); };

async function chatStage(out: string, fake: boolean): Promise<void> {
  const file = path.join(out, 'chat.jsonl'), done = new Set((await rows<Row>(file)).filter(row => !row.error).map(row => `${row.card}/${row.talk}`));
  const wanted = option('talks') ? option('talks').split(',') : TALKS.map(talk => talk.id);
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  for (const card of Object.keys(CARDS) as CardId[]) for (const stage of [false, true]) {
    const list = TALKS.filter(talk => wanted.includes(talk.id) && talk.cards.includes(card) && !!talk.stage === stage && !done.has(`${card}/${talk.id}`));
    if (!list.length) continue;
    const draft = CARDS[card].draft();
    let said: { value: unknown } | null = null, note = '', noteMs: number | null = null, asked: Promise<unknown> = Promise.resolve();
    await runEval({
      label: card, model: '', repeat: 1, scenarios: list.map(scenarioOf), binary, ...(fake ? { binaryArgs: [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] } : {}),
      card: { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) }, prewarmMs: fake ? 0 : 6000, systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }),
      setup: (companion: CompanionService) => {
        companion.setSpeakOnly({
          ask: (prompt, system, signal) => {
            if (!prompt.includes(SENTENCE)) throw new Error('记心情账的提示里没有那个字段，没有调用');
            const from = performance.now();
            const call = fake ? Promise.resolve('{"context":"neutral","delta":{},"reason":"x","confidence":0.9,"gesture":"none","wait":null}')
              : Promise.resolve().then(() => { paid(out, fake, `note-${card}`); return quickLineWithClaude(prompt, system, signal).then(answer => answer.text); });
            asked = call.then(text => { note = text; noteMs = Math.round(performance.now() - from); }, error => { const message = error instanceof Error ? error.message : String(error); if (STOP.test(message)) stopped = message; });
            return call;
          },
          wait: { field: () => ({ key: WAIT_FIELD, sentence: SENTENCE }), said: (_turn, value) => { said = { value }; } },
        });
        // Someone else on stage: her turn is not the desktop companion's own, so she keeps her mood note in her tail and the wait is asked by itself (companion.ts begin, waitOnly).
        if (stage) { const host = companion as unknown as { turnSeat(id?: string): object }, seat = host.turnSeat.bind(companion); host.turnSeat = id => ({ ...seat(id), own: false }); }
      },
      beforeTurn: () => { said = null; note = ''; noteMs = null; asked = Promise.resolve(); paid(out, fake, `chat-${card}`); },
      onTurn: async record => {
        await asked; await new Promise(resolve => setTimeout(resolve, 50));
        if (record.prompt?.includes(WAIT_FIELD + '每次')) stopped = '那个字段进了她的聊天提示';
        const talk = list.find(one => one.id === record.scenario)!;
        const value = (said as { value: unknown } | null)?.value;
        const row: Row = { card, talk: talk.id, stage, hope: talk.hope, important: talk.important === true, user: record.user, history: talk.history, reply: record.liveVisible.trim(), note, value: value ?? null, waitMs: readWait(value), noted: said !== null,
          firstMs: record.chunks[0]?.[0] ?? null, endMs: record.endMs, noteMs, model: record.initModel, error: record.error };
        await appendFile(file, JSON.stringify(row) + '\n');
        console.log(`${card} ${talk.id}${stage ? ' (stage)' : ''} hope=${talk.hope} wait=${row.waitMs === null ? '-' : row.waitMs / 1000} noted=${row.noted} note=${noteMs ?? '-'}ms | ${row.reply.replace(/\s+/gu, ' ').slice(-60)}${row.error ? ' ERROR ' + row.error.slice(0, 160) : ''}`);
        if (record.error && STOP.test(record.error)) stopped = record.error;
        if (stopped) throw new Error(stopped);
      },
    });
  }
}

async function linesStage(out: string, fake: boolean): Promise<void> {
  const file = path.join(out, `${option('name', 'lines')}.jsonl`), done = new Set((await rows<LineRow>(file)).map(row => `${row.card}/${row.talk}`));
  const chat = (await rows<Row>(option('chat') || path.join(out, 'chat.jsonl'))).filter(row => row.waitMs && !row.error);
  for (const line of LINE_SETS[option('set', 'final')] ?? []) {
    const row = chat.find(one => one.card === line.card && one.talk === line.talk);
    if (!row) throw new Error(`没有这一句：${line.card}/${line.talk}`);
    if (done.has(`${row.card}/${row.talk}`)) continue;
    const draft = CARDS[row.card].draft(), persona = compileCharacterPersona(draft), now = new Date('2026-12-22T15:00:00').getTime(), ms = row.waitMs!;
    const directory = await mkdtemp(path.join(os.tmpdir(), 'i304-mood-')), host = new MoodHost(directory, () => {}, () => now);
    await host.load(); host.activate('c', effectiveCharacterMood(draft));
    const mood = host.chatContext();
    await rm(directory, { recursive: true, force: true });
    // How her last three second lines of this run began, as the app keeps it (someone else on stage has none).
    const before = (await rows<LineRow>(file)).filter(one => one.card === row.card && one.line && !one.stage).map(one => lineStart(one.line!)), began = row.stage ? [] : line.began ?? before.slice(-3).reverse();
    const touched = line.touched ? [line.touched] : [], activity = line.busy ? `用户这会儿在专心做事，约 ${line.busy} 分钟了。` : '', waited = waitedLine({ ms, about: row.user, touched: touched.map(words => ({ words, agoMs: 1000 })), began });
    const talk = [...row.history.flatMap(([user, her]) => [{ role: 'user' as const, content: user }, { role: 'assistant' as const, content: her }]), { role: 'user' as const, content: row.user }, { role: 'assistant' as const, content: row.reply }];
    let raw = '';
    const from = performance.now(), call = (ask: () => Promise<string>) => { paid(out, fake, `line-${row.card}`); return fake ? Promise.resolve('{"text":""}') : ask(); };
    let second: string | null;
    if (row.stage) {
      const others = (Object.keys(CARDS) as CardId[]).filter(card => card !== row.card).slice(0, 1);
      const prompt = chimeLinePrompt({ persona, mood, history: '', facts: { self: row.card, selfName: NAMES[row.card], present: [row.card, ...others].map(id => ({ id, name: NAMES[id] })),
        recent: talk.slice(-6).map((message, i) => ({ id: `l${i}`, speaker: message.role === 'user' ? null : row.card, text: message.content, at: now - ms, ...(message.role === 'user' ? { to: row.card } : {}) })),
        streak: 1, sinceUserMs: ms + 10_000, userBusy: activity ? true : null, userAway: null, waited } });
      raw = await call(() => chimeLineWithClaude(prompt, '', AbortSignal.timeout(90_000)));
      const read = parseSenseLine(raw); second = read === 'quiet' ? '' : read;
    } else {
      second = await waitLine({ persona: () => persona, language: () => '', cardLanguage: () => 'zh-CN', mood: () => mood, userActivity: () => activity,
        recentChat: () => proactiveChatBlock({ characterId: 'c', rows: talk.map((message, i) => ({ ...message, createdAt: now - ms - (talk.length - 1 - i) * 20_000 })) }, 'c', now) }, 15 * 60, waited,
      async (prompt, signal) => raw = await call(() => waitLineWithClaude(prompt, '', signal)))(AbortSignal.timeout(90_000));
    }
    const { card, talk: id, stage, important, user, history, reply } = row;
    await appendFile(file, JSON.stringify({ card, talk: id, stage, important, waitMs: ms, touched, began, activity, user, history, reply, raw, line: second, ms: Math.round(performance.now() - from) } satisfies LineRow) + '\n');
    console.log(`${card} ${id}${stage ? ' (stage)' : ''} ${ms / 1000}s ${touched} ${activity ? 'busy' : ''} | ${second === null ? 'UNREADABLE ' + raw : second || '(nothing)'}`);
  }
}

/** Round three: the note kept about four replies asked again, with one fact more: after how many of her last ten replies she waited (29 of 36 in the second round). */
async function notesStage(out: string, fake: boolean): Promise<void> {
  const file = path.join(out, 'notes.jsonl'), chat = await rows<Row>(option('chat')), done = new Set((await rows<{ card: string; talk: string }>(file)).map(row => `${row.card}/${row.talk}`));
  for (const key of (option('talks') || 'mumi/meeting,mumi/okay,mumi/birthday,one/checkup').split(',')) {
    const row = chat.find(one => `${one.card}/${one.talk}` === key);
    if (!row || done.has(key)) continue;
    const draft = CARDS[row.card].draft(), baseline = effectiveCharacterMood(draft).baseline;
    const prompt = speakOnlyJudgePrompt({ userText: row.user, reply: row.reply, persona: compileCharacterPersona(draft), moodNow: row.stage ? '' : moodNowCompact(baseline, baseline), wait: { key: WAIT_FIELD, sentence: SENTENCE + '（她最近10句里，有8句说完以后在等。）' } });
    paid(out, fake, `note-${key}`);
    const note = fake ? '{"wait":null}' : (await quickLineWithClaude(prompt, SPEAK_ONLY_JUDGE_SYSTEM, AbortSignal.timeout(90_000))).text;
    const value = parseSpeakOnlyJudgment(note, [], [], undefined, WAIT_FIELD)?.wait ?? null;
    await appendFile(file, JSON.stringify({ card: row.card, talk: row.talk, before: row.waitMs, note, value, waitMs: readWait(value) }) + '\n');
    console.log(`${key} before=${row.waitMs} now=${JSON.stringify(value)}`);
  }
}

async function sheetsStage(out: string): Promise<void> {
  // A fixed shuffle, so the characters do not stand in a row.
  const lines = [...await rows<LineRow>(path.join(out, 'lines.jsonl'))].sort((a, b) => hash(a.card + a.talk) - hash(b.card + b.talk));
  const one = (text: string) => text.replace(/\s*\n+\s*/gu, ' / '), second = (line: LineRow) => one(line.line === null ? '（写坏了，没有显示）' : line.line || '（她没有再说话）');
  await writeFile(path.join(out, 'blind.md'), ['# 编造的对话', '', '对话都是编的。前面是之前的对话，「后来」是过了一会儿她又说的那句。', '', ...lines.flatMap((row, i) => [`### ${i + 1}`, '',
    ...row.history.flatMap(([user, her]) => [`- 用户：${user}`, `- ${NAMES[row.card]}：${her}`]), `- 用户：${row.user}`, `- ${NAMES[row.card]}：${one(row.reply)}`, '', `后来 ${NAMES[row.card]}：${second(row)}`, ''])].join('\n'));
  await writeFile(path.join(out, 'key.md'), ['# 对照表', '', '| 编号 | 角色 | 对话 | 要紧吗 | 过了 | 这段时间里 | 对方在忙吗 | 告诉她的前几次开头 | 她又说的 |', '|---|---|---|---|---|---|---|---|---|',
    ...lines.map((row, i) => `| ${i + 1} | ${NAMES[row.card]} | ${row.talk}${row.stage ? '（台上另一位）' : ''} | ${row.important ? '要紧' : '小事'} | ${waitWords(row.waitMs)} | ${row.touched.join('、')} | ${row.activity} | ${row.began.map(text => `「${text}」`).join('')} | ${second(row)} |`), ''].join('\n'));
  console.log(`第二句 ${lines.length}，不说 ${lines.filter(line => line.line === '').length}，坏 ${lines.filter(line => line.line === null).length}，碰过她 ${lines.filter(line => line.touched.length).length}，在忙 ${lines.filter(line => line.activity).length}`);
}
const hash = (text: string) => { let h = 7; for (const char of text) h = (h * 31 + char.codePointAt(0)!) % 1_000_003; return h; };

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), CLI);
  const out = await assertPrivateRoot(option('out') || (() => { throw new Error('--out 要给一个文件夹。'); })());
  await mkdir(out, { recursive: true });
  const stage = option('stage');
  console.log(`i304 ${stage}: ${fake ? 'fake' : 'REAL'}`);
  if (stage === 'chat') await chatStage(out, fake); else if (stage === 'lines') await linesStage(out, fake); else if (stage === 'notes') await notesStage(out, fake); else if (stage === 'sheets') await sheetsStage(out); else throw new Error('--stage 要是 chat、lines、notes 或 sheets。');
}

main().then(() => process.exit(0), error => { const message = error instanceof Error ? error.message : String(error); console.error(STOP.test(message) ? `停下（不重试）：${message.slice(0, 200)}` : error); process.exit(1); });
