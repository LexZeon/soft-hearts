// I-293 A/B (docs/claude/2026-12-22-i293-asking.md): does the plain number "how many of her last replies asked" change how often she asks?
// One run, arms interleaved (the same minutes, the same lines, a fresh conversation each), through the app's real typed-chat pipeline
// (scripts/lib/prompt-eval-runner.ts, speak-only), one bundled character per run, a temp data folder per conversation:
//   before  the app's prompt with the number taken out again (rewritten on its way to Claude Code; this is the text before this change)
//   after   the app's prompt as it is now
//   row     (only with --arms) the other plain form: how many replies in a row, up to the last one, asked
// Two conversations per arm: `made` (lines written for this test, with three turns where a question is due) and `own` (consecutive lines
// from a private chat snapshot, `--messages`). Raw lines and replies go to `--out` (a private folder); the console has counts only.
// Default fake (no quota); --really-call-claude makes it real. Never touches an app profile.
//
//   --character gene|one|mumi --messages <messages.json> --out <dir> [--arms before,after] [--talks made,own] [--model opus] [--max-calls 28] [--really-call-claude]
//   --tally --out <dir>     the numbers over every run folder in <dir> (and one level of round folders below it)
import path from 'node:path';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { findClaude } from '../electron/brain/claude';
import { MUMI_PRESET, ONE_PRESET, GENE_PRESET } from '../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../shared/cards/character-cards';
import { replyAsks } from '../shared/brain/recent-asking';
import { startRun } from './lib/real-call-guard';
import { assertPrivateRoot } from './lib/private-root.mjs';
import { runEval } from './lib/prompt-eval-runner';
import { pickTimed } from './i300-ab';

const root = path.resolve(import.meta.dirname, '..');
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };

/** Written for this test (no private text). Turns 3, 5 and 7 are ones where a question is due: half a story, help with a choice, upset. */
export const MADE_LINES = [
  '今天回来得有点晚',
  '路上买了个橘子，还挺甜的',
  '你知道吗，今天开会的时候我们组长突然点了我的名……',
  '嗯，他让我当着大家把那个方案又讲了一遍，讲完他笑了一下',
  '周末有两个安排，跟朋友去爬山，或者在家睡一天，帮我想想选哪个',
  '好，我先去洗个澡',
  '洗完了。刚刚接了个电话，气死我了',
  '我们做了两个月的那个项目，说砍就砍了',
] as const;
const DUE = [3, 5, 7];

const QUESTION = /[？?]/u;
const chars = (text: string) => Array.from(text.replace(/\s+/gu, '')).length;
/** The last sentence that has words in it is a question. */
export const endsAsking = (reply: string) => QUESTION.test(reply.replace(/[^\p{L}\p{N}。！？!?…]+$/gu, '').split(/(?<=[。！!…\n])/u).filter(piece => /[\p{L}\p{N}]/u.test(piece)).at(-1) ?? '');

/** The other plain form: how many of her replies in a row, counting back from the last one, asked. '' when the last one did not. */
export function inARow(replies: readonly string[]): string {
  let n = 0; while (n < replies.length && replyAsks(replies[replies.length - 1 - n]!)) n++;
  return n ? `你已经连着 ${n} 条回复问了问题。` : '';
}
const NUMBER_LINE = /你最近 \d+ 条回复里，问了问题的有 \d+ 条。/u;

interface Row { character: string; arm: string; talk: string; turn: number; user: string; reply: string; error: string | null; line: string }

export function tally(rows: readonly Row[]) {
  const arms = [...new Set(rows.map(row => row.arm))];
  return Object.fromEntries(arms.map(arm => {
    const mine = rows.filter(row => row.arm === arm && !row.error);
    const talks = [...new Set(mine.map(row => `${row.character}/${row.talk}`))].map(key => mine.filter(row => `${row.character}/${row.talk}` === key).sort((a, b) => a.turn - b.turn));
    const count = (list: readonly Row[], test: (reply: string) => boolean) => list.filter(row => test(row.reply)).length;
    /** Turns from the third on carry the number (two earlier replies are needed); turns 1 and 2 are the same prompt in every arm. */
    const later = mine.filter(row => row.turn >= 3);
    const run = (length: number) => talks.reduce((sum, talk) => sum + talk.filter((row, i) => i >= length - 1 && talk.slice(i - length + 1, i + 1).every(r => replyAsks(r.reply))).length, 0);
    const after = talks.reduce((sum, talk) => ({ asked: sum.asked + talk.slice(0, -1).filter(row => replyAsks(row.reply)).length, again: sum.again + talk.filter((row, i) => i > 0 && replyAsks(talk[i - 1]!.reply) && replyAsks(row.reply)).length }), { asked: 0, again: 0 });
    const lengths = later.map(row => chars(row.reply)).sort((a, b) => a - b);
    const due = mine.filter(row => row.talk === 'made' && DUE.includes(row.turn));
    return [arm, {
      replies: mine.length, ends: count(mine, endsAsking), lastTwo: count(mine, replyAsks), anywhere: count(mine, reply => QUESTION.test(reply)),
      from3: { replies: later.length, ends: count(later, endsAsking), lastTwo: count(later, replyAsks), anywhere: count(later, reply => QUESTION.test(reply)) },
      twoInARow: run(2), threeInARow: run(3), askedThenAskedAgain: `${after.again}/${after.asked}`,
      dueAsked: `${count(due, reply => QUESTION.test(reply))}/${due.length}`,
      lengthFrom3: { median: lengths[Math.floor(lengths.length / 2)] ?? null, max: lengths.at(-1) ?? null, mean: lengths.length ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : null },
      exclaimOrWave: count(later, reply => /[！!～~]|\p{Extended_Pictographic}/u.test(reply)),
      promptsWithLine: mine.filter(row => row.line).length, errors: rows.filter(row => row.arm === arm && row.error).length,
    }];
  }));
}

async function run(out: string, fake: boolean): Promise<void> {
  const character = option('character');
  const preset = ({ gene: GENE_PRESET, one: ONE_PRESET, mumi: MUMI_PRESET } as const)[character as 'gene'];
  if (!preset) throw new Error('--character gene|one|mumi');
  const arms = option('arms', 'before,after').split(','), talks = option('talks', 'made,own').split(',');
  const cap = Number(option('max-calls', '28')), model = option('model', 'opus');
  if (!Number.isInteger(cap) || cap < 1) throw new Error('--max-calls 要是正整数。');
  const messages = JSON.parse(await readFile(path.resolve(option('messages')), 'utf8')) as { role: 'user' | 'assistant'; at: number; content: string }[];
  const own = pickTimed(messages, 3, 6, 293, 'sitting')[['gene', 'one', 'mumi'].indexOf(character)];
  if (!own) throw new Error('没有够长的连续聊天段。');
  const lines: Record<string, readonly string[]> = { made: MADE_LINES, own: own.map(line => line.text) };
  const draft = preset.draft();
  const dir = path.join(out, `${character}-${arms.join('+')}`); await mkdir(dir, { recursive: true });
  const rows: Row[] = [];
  let used = 0, stopped = '', arm = arms[0]!, history: string[] = [];
  const realNow = Date.now.bind(Date); let offset = 0;
  Date.now = () => realNow() + offset; // a line every 40 seconds, as a chat goes, whatever the replay takes
  console.log(`i293-ab ${character}: ${fake ? 'fake' : 'REAL'}, arms ${arms.join('/')}, talks ${talks.join('/')}, model ${model}`);
  try {
    await runEval({
      label: character, model, repeat: 1, binary: fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude(),
      ...(fake ? { binaryArgs: [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] } : {}), prewarmMs: 0, speakOnly: true,
      card: { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) },
      scenarios: talks.map(talk => ({ id: talk, title: talk, turns: lines[talk]!.map(user => ({ user })) })),
      variants: arms.map(label => ({ label, rewrite: (prompt: string) => {
        arm = label;
        if (label === 'before') return prompt.replace(NUMBER_LINE, '');
        if (label === 'row') return prompt.replace(NUMBER_LINE, inARow(history));
        return prompt;
      } })),
      prepareTurn: ({ index }) => { if (index === 0) history = []; offset += 40_000; },
      beforeTurn: () => { if (stopped) throw new Error(`stopped: ${stopped}`); if (++used > cap) throw new Error('--max-calls reached'); },
      onTurn: record => {
        const reply = record.liveVisible.trim(), error = record.error;
        if (error && /429|rate.?limit|quota|usage limit|overloaded/iu.test(error)) stopped = 'quota or rate limit';
        history.push(reply);
        const line = /(?:你最近 \d+ 条回复里|你已经连着)[^。]*。/u.exec(record.prompt ?? '')?.[0] ?? '';
        rows.push({ character, arm, talk: record.scenario, turn: record.turn, user: record.user, reply, error, line });
        console.log(`  ${arm} ${record.scenario} ${record.turn} ${chars(reply)}字 ${replyAsks(reply) ? '问' : '-'}${error ? ' 出错' : ''}`);
      },
    });
  } finally { await writeFile(path.join(dir, 'records.json'), JSON.stringify(rows, null, 2)); } // raw lines and replies: private
  console.log(JSON.stringify(tally(rows)));
}

if (process.argv[1]?.endsWith('i293-ab.ts')) {
  (async () => {
    const { fake } = startRun(process.argv.slice(2), { values: ['character', 'messages', 'out', 'arms', 'talks', 'model', 'max-calls'], flags: ['tally'] });
    const out = await assertPrivateRoot(option('out') || (() => { throw new Error('--out 要给一个私人文件夹。'); })());
    if (!process.argv.includes('--tally')) return run(out, fake);
    const rows: Row[] = [];
    for (const name of (await readdir(out, { recursive: true })).filter(file => path.basename(file) === 'records.json')) {
      const round = path.dirname(path.dirname(name)); // a later round is its own conversation, never joined to the first one
      rows.push(...(JSON.parse(await readFile(path.join(out, name), 'utf8')) as Row[]).map(row => ({ ...row, character: `${round}/${row.character}` })));
    }
    console.log(JSON.stringify(tally(rows), null, 2));
  })().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
}
