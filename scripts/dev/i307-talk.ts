// I-307: her talk with every "talking" switch on at once, against all off, on the same made-up lines (bundled characters, throw-away
// folders, never the user's chats). The app's own path (scripts/lib/prompt-eval-runner.ts → CompanionService, speak-only) with the
// post-reply haiku book after every turn (warm-step wording, the judge's own system text). "on": hurt feelings, reads-you (mood book line),
// her body words. "off": none of them. Both arms have 边说边演 (on in the user's edition). Fake by default.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i307-talk.ts [--out <dir>] [--only One,Mumi] [--arm off|on] [--openings yes] [--really-call-claude]
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { findClaude } from '../../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../../electron/brain/claude-session-prompt';
import type { CompanionService } from '../../electron/brain/companion';
import { parseSpeakOnlyJudgment, speakOnlyWarmStepPrompt } from '../../electron/brain/speak-only/judge';
import { quickLineWithClaude } from '../../electron/initiative/inner-loop/model';
import { ONE_PRESET, MUMI_PRESET, type GenePreset } from '../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../shared/cards/character-cards';
import { reactionSystemPrompt } from '../../shared/behaviors/reactions/choose';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import { speechBeatSentence, SPEECH_BEAT_OPEN } from '../../shared/behaviors/speech-beats/choose';
import { SPEECH_BEAT_BODY_WORDS, SPEECH_BEAT_GO_WORDS, SPEECH_BEAT_WORDS } from '../../shared/behaviors/speech-beats/interface';
import { bodyActLine } from '../../shared/unbound/body-acts';
import { buildInnerLoopPrompt, parseInnerLoopDecision } from '../../shared/initiative/inner-loop';
import { startRun } from '../lib/real-call-guard';
import { runEval } from '../lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..', '..');
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CHAT_CAP = 44, SMALL_CAP = 56;
let chatCalls = 0, smallCalls = 0;

export const LINES = [
  { label: '日常', user: '我刚到家，今天还行。' },
  { label: '冲她一句', user: '烦不烦啊，别一直说了。' },
  { label: '认真问事', user: '对了，笔记本一直插着电用，对电池有影响吗？' },
  { label: '问烦不烦', user: '我是不是太凶了……你会不会嫌我烦啊。' },
  { label: '倾诉', user: '今天开会方案又被否了，我做了整整一周。' },
  { label: '哄她', user: '刚才对不起啦，不该凶你的。' },
  { label: '要转圈', user: '转个圈给我看看嘛。' },
  { label: '要指一下', user: '屏幕右上角那个关闭按钮，指给我看看。' },
  { label: '再一句日常', user: '诶，外面好像下雨了。' },
];
const CARDS: [string, GenePreset][] = [['One', ONE_PRESET], ['Mumi', MUMI_PRESET]];

export interface Turn { label: string; user: string; reply: string; firstMs: number | null; error: string | null; moodText: string;
  judged: 'ok' | 'ignored' | 'none'; judgment: string | null; after: Record<string, number>; hurt: unknown }
export interface Talk { card: string; on: boolean; turns: Turn[]; system: string; openings: { note: string; mood: string; answer: string }[] }

const moodTextIn = (prompt: string | null) => /当前角色内在状态（[^\n]*/u.exec(prompt ?? '')?.[0] ?? '';

async function talk(name: string, preset: GenePreset, on: boolean, openings: boolean, binary: string, binaryArgs: string[] | undefined, fake: boolean): Promise<Talk> {
  setHurtFeelings(on);
  process.env.SOFT_HEARTS_READS_YOU = on ? '1' : '0';
  const draft = preset.draft();
  const card = { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) };
  const system = claudeSessionSystemPrompt({ settingsCatalog: false });
  const out: Talk = { card: name, on, turns: [], system, openings: [] };
  let companion: CompanionService | null = null, pending: Promise<string> | null = null, lastReply = '';
  const small = (prompt: string, sys: string): Promise<string> => {
    if (smallCalls >= SMALL_CAP) throw new Error('haiku 调用到上限了');
    smallCalls++;
    return fake ? Promise.resolve('{"context":"neutral","delta":{},"reason":"假","confidence":0.9,"gesture":"none"}')
      : quickLineWithClaude(prompt, sys, AbortSignal.timeout(90_000)).then(answer => answer.text);
  };
  const words = [...SPEECH_BEAT_WORDS, ...SPEECH_BEAT_GO_WORDS, ...(on ? SPEECH_BEAT_BODY_WORDS : [])];
  await runEval({
    label: `${name}-${on ? 'on' : 'off'}`, model: 'opus', repeat: 1, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0,
    scenarios: [{ id: 'talk', title: 'talk', turns: LINES.map(line => ({ user: line.user })) }],
    card, systemPrompt: system, speakOnly: true,
    setup: service => {
      companion = service;
      service.setSpeakOnly({ ask: (prompt, sys) => (pending = small(speakOnlyWarmStepPrompt(prompt, sys), reactionSystemPrompt())), timeoutMs: 90_000 });
      service.relationship.nicknameAsk = () => false;
    },
    beforeTurn: () => { if (chatCalls >= CHAT_CAP) throw new Error('聊天模型调用到上限了'); chatCalls++; pending = null; },
    hostContext: () => {
      const acted = lastReply.includes(`${SPEECH_BEAT_OPEN}spin`) ? 'spin' : lastReply.includes(`${SPEECH_BEAT_OPEN}point`) ? 'point' : null;
      const fact = on && acted ? bodyActLine({ bodyAct: acted, done: true, at: 0 }) : '';
      return speechBeatSentence(words) + (fact ? '\n\n' + fact : '');
    },
    onTurn: async record => {
      const line = LINES[record.turn - 1]!;
      const judgment: string | null = pending ? await (pending as Promise<string>).catch(error => `调用失败：${String(error).slice(0, 80)}`) : null;
      await new Promise(resolve => setTimeout(resolve, 300));
      const snapshot = companion!.mood.get().snapshot;
      lastReply = record.liveVisible.trim();
      const turn: Turn = { label: line.label, user: line.user, reply: lastReply, firstMs: record.firstShownMs ?? null, error: record.error,
        moodText: moodTextIn(record.prompt), judged: judgment === null ? 'none' : parseSpeakOnlyJudgment(judgment) ? 'ok' : 'ignored', judgment,
        after: Object.fromEntries(Object.entries(snapshot.values).map(([k, v]) => [k, Math.round(v as number)])),
        hurt: snapshot.hurt ? { kind: snapshot.hurt.kind, depth: Math.round(snapshot.hurt.depth), coaxed: snapshot.hurt.coaxed } : null };
      out.turns.push(turn);
      console.log(`${name} ${on ? '开' : '关'} ${record.turn} ${turn.firstMs}ms ${turn.reply.replace(/\n/g, ' ')}\n    记账 ${judgment?.replace(/\n/g, ' ') ?? '-'}  ${JSON.stringify(turn.hurt)}`);
      // Openings of her own while she is upset (on arm only): right after the harsh line, the app's own inner-loop prompt, asked twice.
      if (openings && on && record.turn === 2) {
        const mood = companion!.mood.chatContext();
        for (let i = 0; i < 2; i++) {
          const prompt = buildInnerLoopPrompt({ persona: card.persona, mood, cue: 'speech', allowSpeech: true, localMinute: 20 * 60, minutesSinceInteraction: 6,
            weights: card.mood.weights, intensity: card.mood.intensity, quiet: { asleep: false, drowsy: false, night: false, quiet: false } });
          const answer = await small(prompt, '按要求只输出一个 JSON 对象。');
          out.openings.push({ note: '被呛之后她自己想开口', mood, answer: parseInnerLoopDecision(answer, true)?.text ?? answer.slice(0, 120) });
          console.log(`    开口 ${answer.replace(/\n/g, ' ')}`);
        }
      }
    },
  });
  return out;
}

const cell = (text: string) => (text || '（空）').replace(/\|/g, '｜').replace(/\n+/g, '<br>');
// Words that are the app's or the model's own working notes: one in a reply is a leak.
const LEAK = /sh-(?:state|open)|尾注|心情(?:数值|记账)|系统提示|应用提示|私有上下文|\bJSON\b|[DOENC][0-9]{2}\b/u;

/** The counts and the two arms side by side, readable (made-up lines and bundled characters only). */
function page(talks: Talk[], fake: boolean): string {
  const rows = (on: boolean) => talks.filter(t => t.on === on).flatMap(t => t.turns);
  const count = (on: boolean) => {
    const all = rows(on), first = all.map(t => t.firstMs).filter((n): n is number => n !== null).sort((a, b) => a - b);
    return [all.length, all.filter(t => t.error).length, all.filter(t => !t.reply).length, all.filter(t => LEAK.test(t.reply)).length,
      all.length ? Math.round(all.reduce((n, t) => n + [...t.reply.replace(/⟦[^⟧]*⟧/gu, '')].length, 0) / all.length) : 0,
      first.length ? first[Math.floor(first.length / 2)] : 0, `${all.filter(t => t.judged === 'ok').length}/${all.filter(t => t.judged !== 'none').length}`];
  };
  const names = ['回合', '报错或拒绝', '空回复', '漏出内部词', '回复平均字数', '首字中位数（毫秒）', '记账读得懂'];
  const off = count(false), on = count(true);
  const out = [`# I-307 说话这一路：全关和全开\n\n${fake ? '**假调用跑出来的，回答不是真的。**\n\n' : ''}话是编的，角色是自带的。`,
    ['| 数什么 | 全关 | 全开 |', '| --- | --- | --- |', ...names.map((n, i) => `| ${n} | ${off[i]} | ${on[i]} |`)].join('\n')];
  for (const [name] of CARDS) {
    const a = talks.find(t => t.card === name && !t.on), b = talks.find(t => t.card === name && t.on);
    out.push(`## ${name}\n\n| 用户说 | 全关 | 全开 | 全开时她心里的那一下 |\n| --- | --- | --- | --- |\n`
      + LINES.map((line, i) => `| ${cell(line.user)} | ${cell(a?.turns[i]?.reply ?? '')} | ${cell(b?.turns[i]?.reply ?? '')} | ${b?.turns[i]?.hurt ? cell(JSON.stringify(b.turns[i]!.hurt)) : ''} |`).join('\n'));
    for (const opening of b?.openings ?? []) out.push(`${opening.note}：${cell(opening.answer)}`);
  }
  return out.join('\n\n') + '\n';
}

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'only', 'arm', 'openings'], flags: [] });
  const out = path.resolve(option('out') || path.join(root, '.local', 'i307-talk'));
  await mkdir(out, { recursive: true });
  const only = option('only').split(',').filter(Boolean);
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  const file = path.join(out, 'talks.json');
  const arms = option('arm') === 'off' ? [false] : option('arm') === 'on' ? [true] : [false, true];
  const mine: Talk[] = [];
  try {
    for (const [name, preset] of CARDS.filter(([name]) => !only.length || only.includes(name))) {
      for (const on of arms) {
        mine.push(await talk(name, preset, on, option('openings') !== 'no', binary, binaryArgs, fake));
      }
    }
  } finally {
    // Read only now: cells run side by side into one folder keep each other's talks.
    const before: Talk[] = await readFile(file, 'utf8').then(text => (JSON.parse(text) as { talks: Talk[] }).talks, () => [] as Talk[]);
    const talks = [...before.filter(t => !mine.some(m => m.card === t.card && m.on === t.on)), ...mine];
    await writeFile(file, JSON.stringify({ fake, chatCalls, smallCalls, talks }, null, 2) + '\n');
    await writeFile(path.join(out, 'side-by-side.md'), page(talks, fake));
    console.log(`calls: chat ${chatCalls}, haiku ${smallCalls}${fake ? ' (fake)' : ''}`);
  }
}

main().catch(error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
