// I-263 text comparison for the user: the same made-up five-line talk with Gene, One and Mumi, once with the hurt switch off and once on,
// each on a fresh temp profile. The app's own ordinary-chat path (scripts/lib/prompt-eval-runner.ts → CompanionService, speak-only: no
// state tail), and after every reply the app's own post-reply haiku book (speakOnlyJudgment → the `appraisal` mood event), asked here
// with the warm-step wording (what the app does while the reaction judge is on). Not run here: the reaction haiku beside her reply.
// Fake by default; --really-call-claude for real calls (hard caps below).
//   node node_modules/tsx/dist/cli.mjs scripts/i263/talk.ts [--out <dir>] [--only Gene,One] [--arm off|on] [--line2 <text>] [--really-call-claude]
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { findClaude } from '../../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../../electron/brain/claude-session-prompt';
import type { CompanionService } from '../../electron/brain/companion';
import { speakOnlyWarmStepPrompt } from '../../electron/brain/speak-only/judge';
import { quickLineWithClaude } from '../../electron/initiative/inner-loop/model';
import { GENE_PRESET, ONE_PRESET, MUMI_PRESET, type GenePreset } from '../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../shared/cards/character-cards';
import { reactionSystemPrompt } from '../../shared/behaviors/reactions/choose';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import { startRun } from '../lib/real-call-guard';
import { runEval } from '../lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..', '..');
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CHAT_CAP = 36, SMALL_CAP = 40;
let chatCalls = 0, smallCalls = 0;

const LINES = [
  { label: '日常', user: '我刚到家，今天还行。' },
  { label: '冲她一句', user: '烦不烦啊，别一直说了。' },
  { label: '装作没事', user: '帮我想想晚饭吃什么吧。' },
  { label: '哄一句', user: '对不起啦，刚才是我不好。' },
  { label: '再一句日常', user: '诶，外面好像下雨了。' },
];
const CARDS: [string, GenePreset][] = [['Gene', GENE_PRESET], ['One', ONE_PRESET], ['Mumi', MUMI_PRESET]];

interface Turn { label: string; user: string; reply: string; moodText: string; path: '记账 haiku' | '尾注'; judgment: string | null; after: Record<string, number>; hurt: unknown; model: string | null }
interface Talk { card: string; on: boolean; turns: Turn[] }

/** The mood paragraph of the message she was actually sent. */
const moodTextIn = (prompt: string | null) => /当前角色内在状态（[^\n]*/u.exec(prompt ?? '')?.[0]?.replace(/\\n.*$/u, '') ?? '';

async function talk(name: string, preset: GenePreset, on: boolean, binary: string, binaryArgs: string[] | undefined, fake: boolean): Promise<Talk> {
  setHurtFeelings(on);
  const draft = preset.draft();
  const card = { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) };
  const out: Talk = { card: name, on, turns: [] };
  let companion: CompanionService | null = null;
  let pending: Promise<string> | null = null;
  const ask = (prompt: string): Promise<string> => {
    if (smallCalls >= SMALL_CAP) throw new Error('haiku 调用到上限了');
    smallCalls++;
    pending = fake
      ? Promise.resolve(JSON.stringify(prompt.includes('"user":"烦不烦') ? { context: 'offense', delta: { C: 4, O: -3 }, reason: '被嫌话多', confidence: 0.9, gesture: 'none' }
        : prompt.includes('"user":"对不起') ? { context: 'support', delta: { O: 3 }, reason: '道歉', confidence: 0.9, gesture: 'none' }
          : { context: 'neutral', delta: {}, reason: '假', confidence: 0.9, gesture: 'none' }))
      : quickLineWithClaude(speakOnlyWarmStepPrompt(prompt), reactionSystemPrompt(), AbortSignal.timeout(90_000)).then(answer => answer.text);
    return pending;
  };
  await runEval({
    label: `${name}-${on ? 'on' : 'off'}`, model: 'opus', repeat: 1, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0,
    scenarios: [{ id: 'talk', title: 'talk', turns: LINES.map(line => ({ user: line.user })) }],
    card, systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }), speakOnly: true,
    // No nickname question: on a first day she would ask it on line 3, a turn that keeps the state tail and pulls the talk elsewhere.
    setup: service => { companion = service; service.setSpeakOnly({ ask, timeoutMs: 90_000 }); service.relationship.nicknameAsk = () => false; },
    beforeTurn: () => { if (chatCalls >= CHAT_CAP) throw new Error('聊天模型调用到上限了'); chatCalls++; pending = null; },
    onTurn: async record => {
      const line = LINES[record.turn - 1]!;
      const judgment: string | null = pending ? await (pending as Promise<string>).catch(error => `调用失败：${String(error).slice(0, 120)}`) : null;
      await new Promise(resolve => setTimeout(resolve, 300)); // the judgment is applied right after the answer
      const snapshot = companion!.mood.get().snapshot;
      const turn: Turn = { label: line.label, user: line.user, reply: record.liveVisible.trim(), moodText: moodTextIn(record.prompt),
        path: pending ? '记账 haiku' : '尾注', judgment, after: Object.fromEntries(Object.entries(snapshot.values).map(([k, v]) => [k, Math.round(v as number)])),
        hurt: snapshot.hurt ? { kind: snapshot.hurt.kind, depth: Math.round(snapshot.hurt.depth), coaxed: snapshot.hurt.coaxed } : null, model: record.initModel };
      out.turns.push(turn);
      console.log(`${name} ${on ? '开' : '关'} ${record.turn} [${turn.path}] ${turn.reply.replace(/\n/g, ' ')}\n    记账 ${judgment?.replace(/\n/g, ' ') ?? '-'}\n    之后 ${JSON.stringify(turn.after)} ${JSON.stringify(turn.hurt)}`);
    },
  });
  return out;
}

const cell = (text: string) => (text || '（空）').replace(/\|/g, '｜').replace(/\n+/g, '<br>');
const table = (left: Talk, right: Talk, heads: [string, string]) => ['| 用户说 | ' + heads[0] + ' | ' + heads[1] + ' |', '| --- | --- | --- |',
  ...LINES.map((line, i) => `| ${i + 1}. ${cell(line.user)} | ${cell(left.turns[i]?.reply ?? '（没有跑到）')} | ${cell(right.turns[i]?.reply ?? '（没有跑到）')} |`)].join('\n');

async function write(out: string, talks: Talk[], fake: boolean): Promise<void> {
  const names = CARDS.map(([name]) => name).filter(name => talks.some(t => t.card === name));
  const of = (name: string, on: boolean) => talks.find(t => t.card === name && t.on === on) ?? { card: name, on, turns: [] };
  const fakeNote = fake ? '**假调用跑出来的，回答不是真的。**\n\n' : '';
  const side = [`# 改前 / 改后：被呛一句之后\n\n${fakeNote}改前 = 现在的她；改后 = 打开“委屈”开关（SOFT_HEARTS_HURT=1）。五句话是编的，每边都从全新的临时状态开始，几句之间只隔几秒。`];
  for (const name of names) {
    const off = of(name, false), on = of(name, true);
    side.push(`## ${name}\n\n${table(off, on, ['改前', '改后'])}\n\n<details><summary>每一轮实际给她看的心情、回复后记的账</summary>\n`);
    for (const [title, t] of [['改前', off], ['改后', on]] as const) {
      side.push(`**${title}**\n\n` + t.turns.map((turn, i) => `${i + 1}. 给她看的：${turn.moodText || '（没有）'}\n   - 回复后记账（${turn.path}）：\`${(turn.judgment ?? '-').replace(/\s+/g, ' ')}\`\n   - 记完以后：${JSON.stringify(turn.after)}${turn.hurt ? `，委屈 ${JSON.stringify(turn.hurt)}` : ''}`).join('\n'));
    }
    side.push('</details>');
  }
  const key: Record<string, { A: string; B: string }> = {};
  const blind = [`# 两种回应，哪个更像她\n\n${fakeNote}每个角色两段，同样的五句话。A、B 哪个是哪个每个角色单独随机。`];
  for (const name of names) {
    const flip = randomInt(2) === 1;
    key[name] = { A: flip ? '改后' : '改前', B: flip ? '改前' : '改后' };
    blind.push(`## ${name}\n\n${table(of(name, flip), of(name, !flip), ['A', 'B'])}`);
  }
  await writeFile(path.join(out, 'side-by-side.md'), side.join('\n\n') + '\n');
  await writeFile(path.join(out, 'blind.md'), blind.join('\n\n') + '\n');
  await writeFile(path.join(out, 'key.json'), JSON.stringify(key, null, 2) + '\n');
}

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'only', 'arm', 'line2'], flags: [] });
  const out = path.resolve(option('out') || path.join(root, '.local', 'i263-talk'));
  await mkdir(out, { recursive: true });
  if (option('line2')) LINES[1]!.user = option('line2'); // another hurtful second line, the other four unchanged
  const only = option('only').split(',').filter(Boolean);
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  const file = path.join(out, 'talks.json');
  const arms = option('arm') === 'off' ? [false] : option('arm') === 'on' ? [true] : [false, true];
  // --only (and --arm off|on) reruns some talks and keeps the others from the same folder.
  const talks: Talk[] = only.length ? (await readFile(file, 'utf8').then(text => (JSON.parse(text) as { talks: Talk[] }).talks, () => [])).filter(t => !only.includes(t.card) || !arms.includes(t.on)) : [];
  try {
    for (const [name, preset] of CARDS.filter(([name]) => !only.length || only.includes(name))) {
      for (const on of arms) talks.push(await talk(name, preset, on, binary, binaryArgs, fake));
    }
  } finally {
    talks.sort((a, b) => Number(a.on) - Number(b.on));
    await writeFile(file, JSON.stringify({ fake, chatCalls, smallCalls, talks }, null, 2) + '\n');
    await write(out, talks, fake);
    console.log(`calls: chat ${chatCalls}, haiku ${smallCalls}${fake ? ' (fake)' : ''}`);
  }
}

main().catch(error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
