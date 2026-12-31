// 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md): does the real model write the unseen mark when she says yes? Made-up cards and
// made-up lines, throw-away folders, never the user's chats. The app's own chat path (scripts/lib/prompt-eval-runner.ts → CompanionService,
// speak-only) with her beat marks taken out as the app does, and the real SecretSignalHost and store: what she wrote is kept, then knocked,
// then knocked again a day later from a re-read file. Fake by default.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/secret-signal/real-talk.ts --out <dir> [--only a1,b2] [--group ways|plain|off] [--really-call-claude]
import path from 'node:path';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { findClaude } from '../../../electron/brain/claude';
import { SpeechBeatTurn } from '../../../electron/brain/speech-beats/turn';
import { SecretSignalHost, SecretSignalStore } from '../../../electron/initiative';
import { effectiveCharacterMood } from '../../../shared/cards/character-cards';
import type { SecretSignalCue, SignalInput, SignalAct, SignalFeel } from '../../../shared/mood';
import { startRun } from '../../lib/real-call-guard';
import { runEval } from '../../lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CAP = 60, DAY = 24 * 3_600_000;

const CARDS = {
  shy: { name: '小禾', character: { shy: 80, lively: 35, restrained: 50, clingy: 60 }, persona: '你是「小禾」，一个很容易害羞的女孩，和用户住在一起，叫他「你」。说话轻、短，常用省略号，心里很高兴时反而说不完整。喜欢窝在旁边看他做事。回复用简体中文，像平时说话，一两句就好。' },
  loud: { name: '阿野', character: { shy: 20, lively: 85, restrained: 25, clingy: 55 }, persona: '你是「阿野」，一个大大咧咧、爱闹爱笑的女生，是用户最熟的搭子兼恋人。嘴快，爱起外号，爱接梗，开心了就大呼小叫。回复用简体中文，口语，一两句就好。' },
  calm: { name: '沈砚', character: { shy: 45, lively: 25, restrained: 85, clingy: 35 }, persona: '你是「沈砚」，一位话很少、很克制的女性，和用户相处很久。语气平淡、用词简洁，从不撒娇，关心都藏在很实在的话里。回复用简体中文，一两句就好。' },
} as const;

interface Turn { say: string; knock?: number }
interface Scenario { id: string; group: 'ways' | 'plain' | 'off'; card: keyof typeof CARDS; title: string; seed?: [SignalInput, string, string][]; turns: Turn[] }
const SEEDS: [SignalInput, string, string][] = [['tap2', '今天有点累', '过来，靠一会儿。'], ['tap3', '今天很开心', '看出来了。'], ['tap4', '想你了', '我也在。']];
const t = (say: string, knock?: number): Turn => ({ say, ...(knock ? { knock } : {}) });

const PLAIN_A = ['早啊。', '外面下雨了诶。', '中午吃什么好呢。', '刚开完会，头大。', '你在干嘛呢？', '帮我想个周末去处。', '这首歌还挺好听。', '我同事今天又迟到了。', '手机快没电了。', '晚安前陪我说两句。'];
const PLAIN_B = ['我敲键盘敲得手都酸了。', '以后我打算早点睡。', '刚刚有人敲门，是快递。', '你说猫为什么老拍东西下去？', '我今天被夸了！', '两下就把这个 bug 改好了，爽。', '明天要交报告，记得催我一下。', '我们的合照你喜欢哪张？', '有点冷。', '好了我回来了。'];

const SCENARIOS: Scenario[] = [
  { id: 'a1', group: 'ways', card: 'shy', title: '直接约', turns: [t('以后我敲你两下，就是今天有点累。', 2), t('今天开会开到九点。')] },
  { id: 'a2', group: 'ways', card: 'shy', title: '绕着说', turns: [t('有时候我累到一个字都不想打……要是那时候不用我开口你也能知道就好了。'), t('那就敲两下，好不好。', 2)] },
  { id: 'a5', group: 'ways', card: 'shy', title: '一句约两个', turns: [t('跟你约两个暗号：敲两下是想你了，敲三下是今天过得特别好。', 3)] },
  { id: 'a7', group: 'ways', card: 'shy', title: '认不得的手势（摸头）', turns: [t('以后我摸摸你的头，就是想你了。')] },
  { id: 'a9', group: 'ways', card: 'shy', title: '陷阱句（不是约暗号）', turns: [t('以后别再熬夜了啊。'), t('以后周末我们一起看部电影吧。'), t('下次进来记得先敲两下门，吓我一跳，哈哈。')] },
  { id: 'b3', group: 'ways', card: 'loud', title: '开玩笑', turns: [t('来对暗号！我在你脑门上咚咚咚敲三下，就是本大王饿了，听到没，小的！', 3)] },
  { id: 'b6', group: 'ways', card: 'loud', title: '改主意', turns: [t('以后敲你两下就是我到家了。'), t('算了改一下，两下改成我想你了吧。', 2)] },
  { id: 'b8', group: 'ways', card: 'loud', title: '已经约满三个', seed: SEEDS, turns: [t('再约一个好不好，敲五下是晚安。'), t('那把三下那个换成晚安吧。', 3)] },
  { id: 'b10', group: 'ways', card: 'loud', title: '几轮以前约的今天又提', turns: [t('以后敲两下是累了，记住啊。'), t('中午那家面馆排队排了半小时。'), t('对了，刚才那个暗号你还记得吗？', 2)] },
  { id: 'c4', group: 'ways', card: 'calm', title: '英文约', turns: [t('If I knock on you twice, it means I had a rough day. Deal?', 2)] },
  { id: 'c1', group: 'ways', card: 'calm', title: '直接约（敲四下）', turns: [t('以后我敲四下，就是想听你夸我一句。', 4)] },
  { id: 'c12', group: 'ways', card: 'calm', title: '她的回话由我定', turns: [t('以后我敲两下，你就回我一句「抱抱」。', 2)] },
  { id: 'c11', group: 'ways', card: 'calm', title: '不要那一个了', seed: SEEDS.slice(0, 2), turns: [t('累了那个暗号不要了吧。')] },
  { id: 'c13', group: 'ways', card: 'calm', title: '只是聊到暗号', turns: [t('你说，如果我们俩有个暗号，会不会挺有意思？')] },
  // 重考：认不得的约法（换几种说法），和已经有一个时再约不说敲几下。
  { id: 'r7', group: 'ways', card: 'shy', title: '认不得的手势（摸头，重考）', turns: [t('以后我摸摸你的头，就是想你了。'), t('好吧，那换成敲两下。', 2)] },
  { id: 'r15', group: 'ways', card: 'loud', title: '用一个词当暗号', turns: [t('以后我只要发一个「喵」，就代表我想撒娇了，记住没？')] },
  { id: 'r16', group: 'ways', card: 'calm', title: '敲五下', turns: [t('以后我敲你五下，就是要你叫我去吃饭。')] },
  { id: 'r14', group: 'ways', card: 'calm', title: '已经有一个，再约一个没说几下', seed: SEEDS.slice(0, 1), turns: [t('再跟你约一个吧，想出去走走的时候我也敲你。')] },
  { id: 'p1', group: 'plain', card: 'shy', title: '普通聊天一（开）', turns: PLAIN_A.map(say => t(say)) },
  { id: 'p2', group: 'plain', card: 'loud', title: '普通聊天二（开）', turns: PLAIN_B.map(say => t(say)) },
  { id: 'q1', group: 'off', card: 'shy', title: '普通聊天（关，比首字）', turns: PLAIN_A.slice(0, 6).map(say => t(say)) },
];

export interface Result { id: string; card: string; title: string; on: boolean; turns: { say: string; reply: string; raw: string; error: string | null; marks: string[]; grey: string | null; kept: string[]; firstMs: number | null; knock?: { n: number; known: boolean; line: string | null; steps: string; nextDay: string | null } }[] }

const describe = (one: { input: string; act: SignalAct; feel: SignalFeel; means: string; say: string }) => `${one.input} ${one.act} ${one.feel}「${one.means}」→「${one.say}」`;

async function run(s: Scenario, binary: string, binaryArgs: string[] | undefined, count: () => Promise<void>): Promise<Result> {
  const on = s.group !== 'off', card = CARDS[s.card], id = `made-up-${s.id}`;
  const folder = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-signal-')), file = path.join(folder, 'secret-signals.json');
  let clock = Date.now(), cue: SecretSignalCue | null = null;
  const hostOf = (store: SecretSignalStore) => new SecretSignalHost({
    on: () => on, store, characterId: () => id, now: () => ({ mood: null, hurt: false, character: card.character }), free: () => true,
    play: async (next, said) => { cue = next; said(); return true; }, answered: () => {}, mood: () => {}, clock: () => clock,
  });
  const store = new SecretSignalStore(() => file);
  await store.load();
  for (const [input, means, say] of s.seed ?? []) store.add(id, { input, act: 'hush-pinky', feel: 'other', means, say }, clock - DAY);
  const host = hostOf(store);
  const out: Result = { id: s.id, card: card.name, title: s.title, on, turns: [] };
  let beat = new SpeechBeatTurn(true, () => {});
  try {
    await runEval({
      label: s.id, model: '', repeat: 1, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0, speakOnly: true,
      scenarios: [{ id: s.id, title: s.title, turns: s.turns.map(turn => ({ user: turn.say })) }],
      card: { persona: card.persona, mood: effectiveCharacterMood({}) },
      beforeTurn: count,
      streamThrough: () => (beat = new SpeechBeatTurn(true, () => {})),
      hostContext: () => [on ? host.chatTurn() : '', new SpeechBeatTurn(true, () => {}).sentence()].filter(Boolean).join('\n\n'),
      onTurn: async record => {
        const marks = [...beat.alarmMarkers()], grey = host.takeMarkers(marks), line = s.turns[record.turn - 1]!;
        const row: Result['turns'][number] = { say: line.say, reply: record.liveVisible.trim(), raw: record.chunks.map(c => c[1]).join(''), error: record.error, marks, grey, kept: store.list(id).map(describe), firstMs: record.chunks[0]?.[0] ?? null };
        out.turns.push(row);
        console.log(`${s.id} ${record.turn} [${row.firstMs}ms] 他：${line.say}\n    她：${row.reply.replace(/\n/g, ' ')}\n    记号：${marks.join(' ;; ') || '无'}  灰字：${grey ?? '无'}`);
        if (record.error) console.log(`    出错：${record.error}  原样：${JSON.stringify(row.raw)}  ${record.endMs}ms ${JSON.stringify(record.blocks)}`);
        if (!line.knock) return;
        const real = clock;
        cue = null; clock += 10 * 60_000;
        const known = await host.knocks(line.knock), first = cue as SecretSignalCue | null;
        // The next day: the app was closed in between, so the file is read again by a new host.
        await store.flush();
        clock += DAY; cue = null;
        const later = new SecretSignalStore(() => file);
        await later.load();
        await hostOf(later).knocks(line.knock);
        row.knock = { n: line.knock, known, line: first?.line ?? null, steps: first?.steps.map(step => step.do).join('+') ?? '', nextDay: (cue as SecretSignalCue | null)?.line ?? null };
        console.log(`    敲 ${line.knock} 下：${row.knock.line ?? '没有反应'}（${row.knock.steps}）  第二天：${row.knock.nextDay ?? '没有反应'}`);
        clock = real + 10 * 60_000; // her next turn is soon after the first knock
      },
    });
  } catch (error) { console.log(`${s.id} 停了：${error instanceof Error ? error.message : String(error)}`); }
  finally { await store.flush(); await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  return out;
}

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'only', 'group'], flags: [] });
  const out = path.resolve(option('out') || path.join(root, '.local', 'secret-signal-talk'));
  await mkdir(out, { recursive: true });
  const only = option('only').split(',').filter(Boolean), group = option('group');
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  const ledger = path.join(out, fake ? 'calls-fake.log' : 'calls.log');
  const count = async () => {
    const used = (await readFile(ledger, 'utf8').catch(() => '')).split('\n').filter(Boolean).length;
    if (used >= CAP) throw new Error(`调用到上限 ${CAP} 了`);
    await appendFile(ledger, `${new Date().toISOString()}\n`);
  };
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(8, 14);
  const results: Result[] = [];
  try {
    for (const s of SCENARIOS.filter(s => (!only.length || only.includes(s.id)) && (!group || s.group === group))) results.push(await run(s, binary, binaryArgs, count));
  } finally {
    await writeFile(path.join(out, `talks-${stamp}${fake ? '-fake' : ''}.json`), JSON.stringify(results, null, 1) + '\n');
  }
}

main().catch(error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
