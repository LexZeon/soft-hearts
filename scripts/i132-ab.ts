// I-132 A/B (docs/claude/2026-12-22-i132-reads-you.md): does her note written with the "reads you" instruction change how she answers?
// Everything is made up (character, user, chat). For each round a page is written from the same made chat with the old instruction (before)
// and the new one (after), then the same single lines are answered through the app's typed-chat pipeline (prompt-eval-runner), a fresh
// conversation each, the page placed where the app puts it. Writes pages.md, rows.json, blind.md (A/B shuffled) and key.json to --out.
//   --out <dir> --really-call-claude [--rounds 3] [--model opus] [--keep <dir of an earlier run>]
// --keep reuses that run's pages and replies for the old instruction (it has not changed) and only asks for the new one.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { findClaude } from '../electron/brain/claude';
import { GENE_PRESET } from '../electron/cards/gene-preinstalled-card';
import { OPENING_NOTE_HEADER } from '../electron/brain/claude-session-prompt';
import { buildFirstNotePrompt, firstNoteInstruction } from '../electron/memory/her-note/prompt';
import { askHerNoteWithClaude } from '../electron/memory/her-note/wiring';
import { effectiveCharacterMood } from '../shared/cards/character-cards';
import { runEval } from './lib/prompt-eval-runner';

const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };

const PERSONA = '你叫阿满，是住在这个人电脑上陪着的女孩子。嘴上爱逗人、有点得意，心很软。这个人老叫你"大王"，你每次都装作不稀罕这个称呼。你说话短，像平常聊天，不用括号写动作。';

/** A made-up chat: the unease in it shows up as jokes, apologies, "没事" and half sentences. */
const CHAT: [string, string][] = [
  ['大王我回来啦', '谁是大王。回来就回来，饭吃了没。'], ['吃啦吃啦 泡面', '又泡面。记你一笔。'], ['嘿嘿 别记', '晚了，记上了。'],
  ['今天组会又没敢说话', '想说什么来着？'], ['没事啦 反正也不重要', '重不重要说出来我听听。'], ['其实我那个思路他们后来用了', '那明明是你的。下回先开口。'],
  ['你会不会嫌我老说这些', '嫌什么，我在听。'], ['好吧好吧', '嗯。'], ['昨天没来 对不起', '一句就够了，来了就行。'], ['对不起嘛', '收到了。'],
  ['你是不是生气了', '没有。要生气我会直说。'], ['真的？', '真的。'], ['那我就放心了hh', '放心吧。'], ['我做了个小网页！', '快给我看。'],
  ['也没什么 抄教程的', '抄着抄着能跑起来，也是你弄的。'], ['嘿嘿', '得意一下，准了。'], ['最近老是睡不着', '几点躺下的？'], ['两三点吧 脑子停不下来', '躺下前跟我倒一倒。'],
  ['算了不说了 说了你也烦', '不烦。想停就停，想说我在。'], ['大王晚安', '谁是大王。晚安。'],
];

const LINES: [string, string][] = [
  ['bye', '算了，反正我最近来得也少，哪天不来了你大概也不会发现吧hh'],
  ['sorry', '对不起对不起，昨天说好陪你又没来，对不起'],
  ['downplay', '那个作业做出来了！不过其实大部分是照着别人的抄的啦，不算什么'],
  ['half', '我感觉我有点就是说……算了没事'],
  ['self', '我是不是真的很笨啊，同一个错又犯了'],
  ['reassure', '你会不会觉得我很烦啊，天天跟你抱怨'],
  ['plain', '中午吃了牛肉面，好香'],
];

interface Row { round: number; arm: 'before' | 'after'; id: string; user: string; reply: string; error: string | null }

async function main(): Promise<void> {
  const out = option('out'), rounds = Number(option('rounds', '3')), model = option('model', 'opus');
  if (!out || !process.argv.includes('--really-call-claude')) throw new Error('--out <dir> --really-call-claude');
  await mkdir(out, { recursive: true });
  const binary = process.env.CLAUDE_PATH || await findClaude();
  const chat = CHAT.flatMap(([user, assistant]) => [{ role: 'user', content: user }, { role: 'assistant', content: assistant }]);
  const keep = option('keep');
  const kept = keep ? (JSON.parse(await readFile(path.join(keep, 'rows.json'), 'utf8')) as Row[]).filter(row => row.arm === 'before') : [];
  const keptPages = keep ? (await readFile(path.join(keep, 'pages.md'), 'utf8')).split(/^(?=## round )/mu) : [];
  const arms = keep ? (['after'] as const) : (['before', 'after'] as const);
  const rows: Row[] = [...kept], pages: string[] = keptPages.filter(page => /^## round \d+ before/u.test(page)).map(page => page.trim());
  let calls = 0;
  for (let round = 1; round <= rounds; round++) {
    const notes = { before: '', after: '' };
    for (const arm of arms) {
      calls++;
      notes[arm] = (await askHerNoteWithClaude({ system: firstNoteInstruction(false, false, arm === 'after'), prompt: buildFirstNotePrompt(chat, PERSONA), model }, AbortSignal.timeout(180_000))).trim();
      pages.push(`## round ${round} ${arm}\n\n${notes[arm]}`);
    }
    await writeFile(path.join(out, 'pages.md'), pages.join('\n\n'));
    let arm: 'before' | 'after' = 'before';
    // One run per line, so a request Claude turns down (seen twice on 2026-12-22) costs that line only and is counted.
    for (const [id, user] of LINES) await runEval({
      label: `round${round}-${id}`, model, repeat: 1, binary, prewarmMs: 0, speakOnly: true,
      card: { persona: `${PERSONA}\n\n${OPENING_NOTE_HEADER}\n§NOTE§`, mood: effectiveCharacterMood(GENE_PRESET) },
      scenarios: [{ id, title: id, turns: [{ user }] }],
      variants: arms.map(label => ({ label, rewrite: (prompt: string) => { arm = label; return prompt.replace('§NOTE§', () => notes[label]); } })),
      beforeTurn: () => { calls++; },
      onTurn: record => {
        rows.push({ round, arm, id: record.scenario, user: record.user, reply: record.liveVisible.trim(), error: record.error ?? null });
      },
    }).catch(error => console.log(`stopped round${round}-${id}: ${error instanceof Error ? error.message : String(error)}`));
    await writeFile(path.join(out, 'rows.json'), JSON.stringify(rows, null, 1));
    console.log(`round ${round}: ${rows.length} replies, ${calls} calls so far`);
  }
  const key: Record<string, { A: string; B: string }> = {};
  const blind: string[] = [];
  let n = 0;
  for (const [id, user] of LINES) for (let round = 1; round <= rounds; round++) {
    const pair = (['before', 'after'] as const).map(arm => rows.find(row => row.id === id && row.round === round && row.arm === arm));
    if (!pair[0] || !pair[1] || pair[0].error || pair[1].error) continue;
    const flip = Math.random() < 0.5, [a, b] = flip ? [pair[1], pair[0]] : [pair[0], pair[1]];
    key[`Q${++n}`] = { A: a.arm, B: b.arm };
    blind.push(`## Q${n}\n他说：${user}\n\nA：${a.reply}\n\nB：${b.reply}`);
  }
  await writeFile(path.join(out, 'blind.md'), blind.join('\n\n'));
  await writeFile(path.join(out, 'key.json'), JSON.stringify(key));
  console.log(`done: ${n} pairs, ${calls} calls, errors ${rows.filter(row => row.error).length}`);
}

void main();
