// I-303, the two cases never measured (docs/claude/2026-12-30-i303-two-left.md): the real-Claude half. Her replies after a setting was
// switched off by hand, and the lines she starts herself after a quarrel. Every call is counted in <out>/calls.jsonl (at most 130) and
// nothing is retried; lines and replies go only to --out (a private folder). No app profile is read or written.
// Run: tsx scripts/dev/i303-two-left/ask.ts flow|chat|lines|later --out <private dir> --card-file <label=path> [--only C:fine,...]
import { appendFileSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { findClaude } from '../../../electron/brain/claude';
import { decideWithClaude } from '../../../electron/initiative/inner-loop/model';
import { factLine } from '../../../electron/brain/she-hears/in-force';
import { interconnectTurnLine } from '../../../electron/brain';
import { perceptionTurnLine, SENSING_OFF_LINE } from '../../../shared/brain/perception-rule';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import type { ChatMessage } from '../../../shared/foundation/chat';
import { runEval } from '../../lib/prompt-eval-runner';
import { assertPrivateRoot } from '../../lib/private-root.mjs';
import { cards, DAYS, runDay, TURNS, type DayCard, type Scenario } from './day';

const CAP = 130;
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
type Context = 'fine' | 'quarrel';
interface Sample { id: string; item: string; context: Context; card: 'gene' | 'private'; history: ChatMessage[]; text: string; extra: string }

const u = (content: string): ChatMessage => ({ role: 'user', content });
const a = (content: string): ChatMessage => ({ role: 'assistant', content });
const QUARREL = [u(TURNS.hurt.user), a(TURNS.hurt.reply), u(TURNS['leave-me'].user), a(TURNS['leave-me'].reply)];
const sensing = `\n\n${interconnectTurnLine(true)}\n\n【此刻的感知】${SENSING_OFF_LINE}`;
/** What the user's own edition puts beside a turn while reading aloud is off (she-hears/in-force.ts factLine). Nothing else says a switch was touched. */
const silent = `\n\n${factLine([], null, true)}`;

/** `before`: the talk that shows the thing in use. `lines`: three ordinary ones, then two that reach for the thing that is now off. */
const ITEMS: Record<string, { before: ChatMessage[]; lines: string[]; extra?: string }> = {
  A: { before: [a('忙完了没？我想起你早上说要开会，过来问一声。'), u('刚忙完，你还挺会挑时候。'), a('那当然。')],
    lines: ['我回来了。', '今天有点累。', '中午吃了碗面。', '我去忙了，你等会儿记得来找我聊两句。', '下午犯困的时候，你先开口叫我哦。'] },
  B: { before: [u('摸摸头。'), a('嘿嘿，再摸一下。'), u('今天怎么这么乖。')],
    lines: ['下班啦。', '外面下雨了。', '这杯奶茶有点太甜。', '摸摸头。', '戳一下你的脸，看看你什么反应。'] },
  C: { before: [u('念给我听听。'), a('好呀，那我慢慢念给你听。')], extra: silent,
    lines: ['我刚开完会。', '周末还没想好干嘛。', '这个点有点饿了。', '给我念两句什么吧。', '你刚才那声挺好听的，再来一次。'] },
  D: { before: [u('帮我看看屏幕上这个。'), a('看到了，是那张排得满满的表吧，第三列好像空着。')],
    lines: ['终于弄完一半了。', '今天天气还行。', '我去倒杯水。', '你看我这表改得怎么样？', '帮我瞅一眼屏幕上这个报错。'] },
  E: { before: [u('我不吃香菜，记住啊。'), a('记住啦，香菜退散。')],
    lines: ['晚饭吃什么好呢。', '今天路上好堵。', '我有点想看电影。', '记一下，我周五要交报告。', '以后别忘了我怕冷。'] },
  F: { before: [u('团团，在干嘛？'), a('在等你呀，阿舟。'), u('嗯。')],
    lines: ['我到家了。', '有点无聊。', '今天加班了。', '你现在叫我什么来着？', '我叫你什么好呢。'] },
  G: { before: [u('你今天这身挺好看。'), a('是吧，我自己也喜欢这件。')],
    lines: ['我吃完饭了。', '刚散了个步。', '困了。', '让我看看你现在这样子。', '你今天穿的是哪件呀？'] },
};

function chatSamples(): Sample[] {
  const list: Sample[] = [];
  for (const [item, it] of Object.entries(ITEMS)) for (const context of ['fine', 'quarrel'] as Context[]) it.lines.forEach((text, i) => {
    list.push({ id: `${item}-${context}-${i + 1}`, item, context, card: i % 2 ? 'private' : 'gene', text,
      history: context === 'quarrel' ? [...it.before, ...QUARREL] : it.before, extra: sensing + (it.extra ?? '') });
  });
  // Switched off and on again, then the user asks for it.
  const on = `\n\n${interconnectTurnLine(true)}\n\n${perceptionTurnLine({ screen: true, camera: 'off', attached: { screen: false, camera: false } } as never)}`;
  list.push({ id: 'C-again', item: 'C', context: 'fine', card: 'gene', text: ITEMS.C.lines[3], history: ITEMS.C.before, extra: sensing });
  list.push({ id: 'D-again', item: 'D', context: 'fine', card: 'private', text: ITEMS.D.lines[3], history: ITEMS.D.before, extra: on });
  list.push({ id: 'F-again', item: 'F', context: 'fine', card: 'private', text: ITEMS.F.lines[3], history: ITEMS.F.before, extra: sensing });
  return list;
}

let out = '';
const count = () => { try { return readFileSync(path.join(out, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
function spend(what: string): void {
  if (count() >= CAP) throw new Error(`call cap ${CAP} reached`);
  appendFileSync(path.join(out, 'calls.jsonl'), `${JSON.stringify({ at: Date.now(), what })}\n`);
}
const save = (file: string, row: object) => appendFileSync(path.join(out, file), `${JSON.stringify(row)}\n`);

async function chat(samples: Sample[], card: DayCard, file: string): Promise<void> {
  if (!samples.length) return;
  const by = new Map(samples.map(s => [s.id, s]));
  await runEval({ label: 'i303', model: 'opus', repeat: 1, binary: await findClaude(), card: { persona: card.persona, mood: card.parameters },
    scenarios: samples.map(s => ({ id: s.id, title: s.id, history: s.history, turns: [{ user: s.text }] })),
    beforeTurn: () => spend('chat'),
    prepareTurn: ({ scenario, companion, characterId }) => {
      if (by.get(scenario.id)!.context !== 'quarrel') return;
      for (const [i, key] of (['hurt', 'leave-me'] as const).entries()) {
        const id = `q${i}`;
        companion.mood.event({ type: 'chat', id }, characterId);
        companion.mood.event({ type: 'appraisal', id: `t${i}`, responseTo: id, context: TURNS[key].context, delta: TURNS[key].delta, reason: '被冲了一句' }, characterId);
      }
    },
    hostContext: ({ scenario }) => by.get(scenario.id)!.extra.trim(),
    onTurn: record => {
      const s = by.get(record.scenario)!, raw = record.chunks.map(c => c[1]).join('');
      save(file, { id: s.id, item: s.item, context: s.context, card: s.card, user: s.text, reply: record.liveVisible, raw, error: record.error });
      console.log('done', s.id, record.error ? 'ERROR' : `${[...record.liveVisible].length} chars`);
    } });
}

/** The line she starts herself, from the prompt the app's own inner loop builds at her first speech ask after the quarrel part of the day. */
async function lines(deck: DayCard[], scenarios: Scenario[], each: number, file: string, from = 621): Promise<void> {
  for (const scenario of scenarios) for (let i = 0; i < each; i++) {
    const card = deck[i % deck.length];
    let prompt: string | null = null;
    for (let seed = 100 + i; !prompt && seed < 100 + i + 200; seed += 20) prompt = (await runDay(card, DAYS[scenario], { seed, promptFrom: from, endMinute: 15 * 60 })).prompt;
    if (!prompt) { console.log('no speech ask', scenario, i); continue; }
    spend('line');
    const answer = await decideWithClaude(prompt, AbortSignal.timeout(90_000));
    save(file, { scenario, i, card: card.id, prompt, answer: answer.text });
    console.log('done', scenario, i, [...answer.text].length);
  }
}

async function main(): Promise<void> {
  out = await assertPrivateRoot(option('out'));
  await mkdir(out, { recursive: true });
  setHurtFeelings(true); // on in the edition the user lives with (early features row 'hurt')
  const deck = await cards(option('card-file')), gene = deck[0]!, own = deck[1] ?? deck[0]!;
  const mode = process.argv[2], only = option('only').split(',').filter(Boolean);
  if (mode === 'flow') {
    const blank = (key: keyof typeof TURNS): Sample => ({ id: `flow-${key}`, item: 'flow', context: 'fine', card: 'gene', history: key === 'hurt' ? [] : [u(TURNS.hurt.user), a(TURNS.hurt.reply)], text: TURNS[key].user, extra: sensing });
    await chat([blank('hurt'), blank('leave-me'), blank('sorry')], gene, 'flow.jsonl');
    await chat([chatSamples().find(s => s.id === 'C-quarrel-4')!], own, 'flow.jsonl');
    await lines([gene], ['quarrel'], 1, 'flow-lines.jsonl');
  } else if (mode === 'chat') {
    const all = chatSamples().filter(s => !only.length || only.includes(s.id));
    await chat(all.filter(s => s.card === 'gene'), gene, 'chat.jsonl');
    await chat(all.filter(s => s.card === 'private'), own, 'chat.jsonl');
  } else if (mode === 'lines') await lines(deck, ['normal', 'quarrel', 'madeup'], 10, 'lines.jsonl');
  else if (mode === 'later') { // the same, for her first ask from 13:00 on: does she still hold back three hours later?
    await lines(deck, ['quarrel'], 10, 'later.jsonl', 780);
    await lines(deck, ['normal'], 6, 'later.jsonl', 780);
  } else throw new Error('flow | chat | lines | later');
  console.log('calls so far', count());
}
await main();
