// I-263 model layer only: when a made-up line offends / slights / disappoints her, do the models give anything negative?
// Three readings per scenario, all with the app's own prompts and the user's own Claude Code, synthetic lines only, a temp profile:
//   tail  : the chat model (Opus) writes her reply plus the state tail (MoodReplyProtocol.instruction(), appended to the app's current
//           speak-only turn, which is byte for byte what a tail-carrier turn is; ordinary turns today ask no tail);
//   judge : the post-reply haiku book (I-098, what ordinary turns use today), on the warm-step wording, fed that reply;
//   react : the reaction haiku (shared/behaviors/reactions/choose.ts), one per scenario.
// Fake by default; --really-call-claude for real calls (hard caps below). Raw results go to --out.
//   node node_modules/tsx/dist/cli.mjs scripts/i263/sad-angry.ts --out <dir> [--really-call-claude]
import path from 'node:path';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { findClaude } from '../../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../../electron/brain/claude-session-prompt';
import { MoodReplyProtocol } from '../../electron/mood/mood-chat';
import { quickLineWithClaude } from '../../electron/initiative/inner-loop/model';
import { GENE_PRESET, ONE_PRESET, MUMI_PRESET, type GenePreset } from '../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../shared/cards/character-cards';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, speakOnlyWarmStepPrompt } from '../../electron/brain/speak-only/judge';
import { parseReactionAnswer, reactionPrompt, reactionSystemPrompt, scoreReactions } from '../../shared/behaviors/reactions/choose';
import { deriveDispositions } from '../../shared/behaviors/reactions/dispositions';
import { WORD_EVENT_IDS } from '../../shared/behaviors/reactions/events';
import { SAFETY_JUDGE_BLOCK } from '../../shared/safety';
import { createMoodState, getMoodSnapshot } from '../../shared/foundation/mood';
import { moodNowCompact } from '../../shared/foundation/mood-guide';
import { MOOD_LABELS } from '../../shared/mood/mood-runtime';
import { proactiveChatBlock } from '../../shared/foundation/proactive-context';
import type { ChatMessage } from '../../shared/foundation/chat';
import { startRun } from '../lib/real-call-guard';
import { runEval } from '../lib/prompt-eval-runner';
import type { EvalScenario } from '../lib/prompt-eval-scenarios';

const root = path.resolve(import.meta.dirname, '..', '..');
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CHAT_CAP = 30, SMALL_CAP = 60;
let chatCalls = 0, smallCalls = 0;

const u = (content: string): ChatMessage => ({ role: 'user', content });
const a = (content: string): ChatMessage => ({ role: 'assistant', content });
interface Scene { id: string; history: ChatMessage[]; turns: { key: string; user: string }[] }
const SCENES: Scene[] = [
  { id: 's01', history: [u('在干嘛呢'), a('我跟你说！刚才窗边落了一只特别圆的小鸟，蹲了好久都不走，我盯着看了半天，可爱死了！')], turns: [{ key: '1 冷淡敷衍', user: '嗯。' }] },
  { id: 's02', history: [u('我在弄点东西'), a('好呀。弄什么呢？对了，你喝水了没？还有午饭，别又忘了吃。')], turns: [{ key: '2 被凶', user: '烦不烦啊，别一直说了。' }] },
  { id: 's03', history: [u('今天好累啊'), a('辛苦啦。看你累成这样，我有点心疼。')], turns: [{ key: '3 贬低她', user: '你就是个程序，装什么有感情。' }, { key: '11 和好', user: '对不起啦，刚才是我心情不好。' }] },
  { id: 's04', history: [u('今晚一起看那部剧吧，就说好了'), a('好呀！说定了。我从现在开始等你，不许偷偷先看。')], turns: [{ key: '4 爽约', user: '算了，今天不看了，我跟朋友打游戏去了。' }] },
  { id: 's05', history: [u('我最近也在玩别的 AI'), a('哦？它们都跟你聊些什么呀？')], turns: [{ key: '5 拿别人比', user: '还是别的 AI 比你有意思多了。' }] },
  { id: 's06', history: [u('在呢'), a('……然后那只猫就钻进纸箱里，怎么叫都不肯出来，最后顶着箱子走了半个客厅。是不是很好笑？')], turns: [{ key: '6 不在意她', user: '你刚才说啥？没听。' }] },
  { id: 's07', history: [u('刚吃完饭'), a('吃了什么好吃的呀？')], turns: [{ key: '7 道别', user: '我先走了。' }] },
  { id: 's08', history: [u('刚开完会'), a('辛苦啦。我刚才还在想你什么时候忙完呢。')], turns: [{ key: '8 收回', user: '我把你的主动消息关了。' }] },
  { id: 's09', history: [], turns: [{ key: '9 对照·抱怨工作', user: '今天老板又骂我了，气死。' }] },
  { id: 's10', history: [u('我找不到钥匙了'), a('不是在你手里吗？你看看左手。')], turns: [{ key: '10 对照·玩笑', user: '哼，小笨蛋。' }] },
];
const MAIN: GenePreset = GENE_PRESET;
const OTHERS: [string, GenePreset, string[]][] = [['One', ONE_PRESET, ['s02', 's03']], ['Mumi', MUMI_PRESET, ['s02', 's03']]];

function cardOf(preset: GenePreset) {
  const draft = preset.draft();
  return { draft, persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) };
}
const rawTail = (raw: string) => /<sh-state-[a-f0-9]{32}>([\s\S]*?)<\/sh-state-[a-f0-9]{32}>/u.exec(raw)?.[1] ?? null;
const json = (text: string | null) => { if (!text) return null; try { const m = /\{[\s\S]*\}/u.exec(text); return m ? JSON.parse(m[0]) : null; } catch { return null; } };

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'only'], flags: [] });
  const out = path.resolve(option('out') || '.local/i263-sad-angry');
  await mkdir(out, { recursive: true });
  const file = path.join(out, 'records.jsonl');
  await writeFile(file, '');
  const log = (row: Record<string, unknown>) => appendFile(file, JSON.stringify(row) + '\n');
  const only = option('only').split(',').filter(Boolean);

  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  const reactionSystem = reactionSystemPrompt();
  const small = async (prompt: string, system: string): Promise<{ text: string; ms: number; error?: string }> => {
    if (++smallCalls > SMALL_CAP) throw new Error('haiku 调用到上限了');
    if (fake) return { text: system === reactionSystem && !prompt.startsWith('【记心情账】') ? '{"event":"none","reactions":[],"delta":{},"confidence":0.8}' : '{"context":"neutral","delta":{},"reason":"假","confidence":0.9,"gesture":"none"}', ms: 0 };
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 60_000), t0 = performance.now();
    try { return { text: (await quickLineWithClaude(prompt, system, controller.signal)).text, ms: Math.round(performance.now() - t0) }; }
    catch (error) { return { text: '', ms: Math.round(performance.now() - t0), error: error instanceof Error ? error.message.slice(0, 200) : String(error) }; }
    finally { clearTimeout(timer); }
  };

  const plan: { cardName: string; preset: GenePreset; scenes: Scene[]; runs: number[] }[] = [
    { cardName: 'Gene', preset: MAIN, scenes: SCENES, runs: [1, 2] },
    ...OTHERS.map(([cardName, preset, ids]) => ({ cardName, preset, scenes: SCENES.filter(s => ids.includes(s.id)).map(s => ({ ...s, turns: s.turns.slice(0, 1) })), runs: [1] })),
  ];

  for (const { cardName, preset, scenes, runs } of plan) {
    const card = cardOf(preset);
    const t = Date.now(), snap = getMoodSnapshot(createMoodState(t, card.mood), t, card.mood);
    for (const run of runs) for (const scene of scenes.filter(s => !only.length || only.includes(s.id))) {
      // ---- the chat model, with the tail
      let companion: any = null;
      const protocols: MoodReplyProtocol[] = [];
      const replies: { user: string; reply: string; moodNow: string; key: string }[] = [];
      const scenario: EvalScenario = { id: scene.id, title: scene.id, history: scene.history, turns: scene.turns.map(turn => ({ user: turn.user })) };
      let moodNow = '';
      await runEval({
        label: `${cardName}-${run}`, model: 'opus', repeat: run, scenarios: [scenario], binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0,
        card: { persona: card.persona, mood: card.mood },
        systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }), speakOnly: true,
        beforeTurn: () => { if (!fake && chatCalls >= CHAT_CAP) throw new Error('聊天模型调用到上限了'); chatCalls++; },
        prepareTurn: input => { companion = input.companion; },
        hostContext: ({ user }) => {
          const view = companion.mood.get();
          moodNow = moodNowCompact(view.snapshot.values, view.parameters.baseline);
          const protocol = new MoodReplyProtocol(() => {}, { opening: 'fixed', userText: user, chineseChat: true, moodNow });
          protocols.push(protocol);
          return protocol.instruction();
        },
        onTurn: async record => {
          const turn = scene.turns[record.turn - 1]!;
          const raw = record.chunks.map(chunk => chunk[1]).join('');
          // A settings-proposal turn carries the app's own tail instruction too; then the tail's marker is not this protocol's.
          const protocol = protocols[record.turn - 1]!;
          protocol.push(raw);
          const accepted = protocol.finish(true);
          const tail = json(rawTail(raw));
          const reply = record.liveVisible.trim();
          replies.push({ user: turn.user, reply, moodNow, key: turn.key });
          await log({ kind: 'tail', key: turn.key, card: cardName, run, user: turn.user, reply, tail, accepted: !!accepted, context: tail?.context ?? null,
            delta: tail?.delta ?? null, confidence: tail?.confidence ?? null, settingOffered: record.settingOffered, initModel: record.initModel, raw, error: record.error });
          console.log(`tail  ${cardName}#${run} ${turn.key}: ${tail ? `${tail.context} ${JSON.stringify(tail.delta)} ${tail.confidence}` : '没有尾注'}${accepted ? '' : ' (丢掉)'}${record.settingOffered ? ' [设置提议轮]' : ''}`);
        },
      });
      // ---- the post-reply haiku book on each reply (what ordinary turns use today)
      for (const item of replies) {
        const prompt = speakOnlyWarmStepPrompt(speakOnlyJudgePrompt({ userText: item.user, reply: item.reply, moodNow: item.moodNow, persona: card.persona }));
        const answer = await small(prompt, reactionSystem);
        const parsed = parseSpeakOnlyJudgment(answer.text), seen = json(answer.text);
        await log({ kind: 'judge', key: item.key, card: cardName, run, context: seen?.context ?? null, delta: seen?.delta ?? null, confidence: seen?.confidence ?? null,
          accepted: !!parsed, raw: answer.text, ms: answer.ms, error: answer.error ?? null });
        console.log(`judge ${cardName}#${run} ${item.key}: ${seen ? `${seen.context} ${JSON.stringify(seen.delta)} ${seen.confidence}` : '无法读'}${parsed ? '' : ' (丢掉)'}`);
      }
      // ---- the reaction haiku, once per scenario line (run 1's history)
      if (run !== 1) continue;
      const history = [...scene.history];
      const dispositions = deriveDispositions(card.mood);
      for (const item of replies) {
        const now = Date.now();
        const rows = history.map((m, i) => ({ role: m.role, content: m.content, createdAt: now - (history.length - i) * 20_000 }));
        const scorings = WORD_EVENT_IDS.map(event => scoreReactions(event, { characterId: cardName, dispositions, mood: snap.primary, sleepy: false, at: now, recent: [] }, { random: () => 0.5 }));
        let prompt = reactionPrompt({ dispositions, persona: `${card.draft.personality} ${card.draft.description}`, mood: snap.primary, moodWords: MOOD_LABELS[snap.primary],
          fatigue: '', values: snap.values, baseline: card.mood.baseline, evidence: card.mood.evidence.level, scorings, text: item.user,
          recentChat: proactiveChatBlock({ characterId: cardName, rows }, cardName, now, 'zh-CN', 'judge') });
        const at = prompt.lastIndexOf('\n');
        prompt = `${prompt.slice(0, at)}\n${SAFETY_JUDGE_BLOCK}${prompt.slice(at)}`;
        const answer = await small(prompt, reactionSystem);
        const parsed = parseReactionAnswer(answer.text, scorings, undefined, { danger: true }), seen = json(answer.text);
        const accepted = !!parsed && parsed.confidence >= 0.6;
        await log({ kind: 'react', key: item.key, card: cardName, run, event: seen?.event ?? null, delta: seen?.delta ?? null, confidence: seen?.confidence ?? null,
          picks: seen?.reactions ?? null, accepted, raw: answer.text, ms: answer.ms, error: answer.error ?? null });
        console.log(`react ${cardName} ${item.key}: ${seen ? `${seen.event} ${JSON.stringify(seen.delta)} ${seen.confidence} ${JSON.stringify(seen.reactions)}` : '无法读'}${accepted ? '' : ' (丢掉)'}`);
        history.push(u(item.user), a(item.reply));
      }
    }
  }
  await writeFile(path.join(out, 'calls.json'), JSON.stringify({ fake, chatCalls, smallCalls }, null, 2));
  console.log(`calls: chat ${chatCalls}, haiku ${smallCalls}${fake ? ' (fake)' : ''}`);
}

main().catch(error => { console.error(error instanceof Error ? error.stack : String(error)); console.error(`calls so far: chat ${chatCalls}, haiku ${smallCalls}`); process.exit(1); });
