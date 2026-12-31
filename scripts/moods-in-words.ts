// moods-in-words (docs/claude/2026-12-23-moods-in-words.md): does her mood come out in the way she talks? One made-up line, answered by each
// bundled Chinese card (Gene, One, Mumi) at her usual and in five moods, through the app's own chat path (lib/prompt-eval-runner.ts,
// speak-only as the app runs it); then a blind judge reads pairs. Made-up text only. Fake by default; --really-call-claude for real calls,
// counted in <out>/ledger.jsonl over every run together and stopped at --cap.
//   --step replies --out <dir> --card Gene|One|Mumi --scenes wash[,noodles,haircut] --arms calm,label,inside,card [--moods close,light,…] [--tag x]
// Arms: calm = her usual; label = the state line as it is today; inside = the general lines; card = with this card's own notes (what ships).
// Two more were tried in the pilot and are gone: a sentence asking her to let it show her own way ('own').
//   --step notes   --out <dir> --card <name>                        how this card's talk changes with each mood, read off the card once
//   --step sheet   --out <dir> --left calm --right own [--seed 7]   the blind pairs and their key (two folders)
//   --step judge   --out <dir> --sheet <name> [--rater 1]           a fresh Claude answers the sheet
//   --step name    --out <dir> --right own --only <tag>             one reply at a time: which mood is it (five-way)
//   --step score   --out <dir> --sheet <name>
import path from 'node:path';
import { appendFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { findClaude } from '../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../electron/brain/claude-session-prompt';
import type { CompanionService } from '../electron/brain/companion';
import { smallCall } from '../electron/brain';
import { GENE_PRESET, ONE_PRESET, ONE_ENGLISH_PRESET, MUMI_PRESET } from '../electron/cards/gene-preinstalled-card';
import { provideMoodNotes, type MoodWay, type MoodWayNotes } from '../electron/mood/mood-words';
import { MOOD_NOTES_SYSTEM, moodNotesPrompt } from '../electron/mood/mood-word-notes';
import { compileCharacterPersona, effectiveCharacterMood } from '../shared/cards/character-cards';
import type { MoodState, MoodValues } from '../shared/foundation/mood';
import { moodValueForLevel } from '../shared/foundation/mood-level';
import { startRun } from './lib/real-call-guard';
import { runEval } from './lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..');
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CARDS = { Gene: GENE_PRESET, One: ONE_PRESET, Mumi: MUMI_PRESET } as const;
type CardName = keyof typeof CARDS;
const MOODS: readonly MoodWay[] = ['close', 'light', 'worried', 'sleepy', 'bored'];
const MOOD_NAMES: Readonly<Record<MoodWay, string>> = { close: '亲近', light: '愉快', worried: '担心', sleepy: '困', bored: '无聊' };

/** Levels as the real records have them on such a turn (50 = her usual; medians of 2026-12-23's numbers), not the extreme presets. */
const STATES: Readonly<Record<MoodWay, { levels: Partial<MoodValues>; boredom?: number; context?: 'positive' | 'concern' }>> = {
  close: { levels: { D: 58, O: 74, E: 61 } },
  light: { levels: { D: 72, O: 66, E: 70 }, context: 'positive' },
  worried: { levels: { D: 53, O: 66, E: 56, C: 54 }, context: 'concern' },
  sleepy: { levels: {} },
  bored: { levels: {}, boredom: 90 },
};

const NOTHING_BEFORE = { user: '', reason: '', her: { Gene: '', One: '', Mumi: '' }, then: '' };
/** `before`: said earlier, in the worried pair on both sides (her usual heard it too). */
const SCENES: Readonly<Record<string, { user: string; before: { user: string; reason: string; her: Record<CardName, string>; then: string } }>> = {
  // One English line, for --english only (One's English card): does she stay in her language and still not name the mood?
  laundry: { user: 'I just hung up the laundry.', before: NOTHING_BEFORE },
  // The review's own lines: a new ordinary one, bad news, and something she is really asked (no earlier talk: never with 'worried').
  shelf: { user: '书架总算收拾完了。', before: NOTHING_BEFORE },
  news: { user: '刚接到电话，外公走了。', before: NOTHING_BEFORE },
  quarrel: { user: '跟我对象吵了一架，烦死了。', before: NOTHING_BEFORE },
  interview: { user: '明天面试，他们要是问我为什么离开上一家，我该怎么答？', before: NOTHING_BEFORE },
  wash: { user: '我把衣服晾好了。', before: { user: '体检报告出来了，有一项让我去复查。', reason: '用户说体检有一项要复查', then: '下周三去。先不说这个了。',
    her: { Gene: '复查？哪天去？', One: '哪一项。什么时候去。', Mumi: '唔。。。什、什么时候去。' } } },
  noodles: { user: '晚饭随便煮了碗面。', before: { user: '今天开会被领导当着大家说了一顿。', reason: '用户当众被领导说了一顿', then: '算了，都过去了。',
    her: { Gene: '当着大家？他说你什么了？', One: '说了什么。', Mumi: '啊。。。当、当着大家。。。' } } },
  haircut: { user: '你说我周末要不要去剪头发？', before: { user: '我妈昨天在楼梯上滑了一下，脚肿了。', reason: '用户的妈妈摔了一下，脚肿了', then: '她说没事，不让我回去。',
    her: { Gene: '脚肿得厉害吗？去看了没有？', One: '看过医生了吗。', Mumi: '唔。。。疼、疼不疼。。。' } } },
};

interface Row { card: CardName; scene: string; mood: MoodWay | 'calm' | 'calm-before'; arm: string; user: string; reply: string; said: string; error: string | null; ms: number; tag: string; raw?: string }

const out = option('out'), step = option('step', 'replies'), cap = Number(option('cap', '160'));
const { fake } = startRun(process.argv.slice(2), { values: ['step', 'out', 'card', 'scenes', 'arms', 'moods', 'tag', 'left', 'right', 'seed', 'sheet', 'rater', 'cap', 'only', 'part', 'parts'], flags: ['flat', 'english'] });
if (!out) throw new Error('--out <dir>');
const ledger = path.join(out, fake ? 'ledger-fake.jsonl' : 'ledger.jsonl');
const spend = async (what: string): Promise<void> => {
  const used = (await readFile(ledger, 'utf8').catch(() => '')).split('\n').filter(Boolean).length;
  if (used >= cap) throw new Error(`调用到上限了（${used}/${cap}）`);
  await appendFile(ledger, JSON.stringify({ at: new Date().toISOString(), what }) + '\n');
};
const file = (name: string) => path.join(out, `${fake ? 'fake-' : ''}${name}`);

async function replies(): Promise<void> {
  const name = option('card') as CardName, english = process.argv.includes('--english'), draft = (english ? ONE_ENGLISH_PRESET : CARDS[name]).draft(), tag = option('tag', 'a');
  const card = { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) };
  const arms = option('arms', 'calm').split(','), moods = (option('moods') ? option('moods').split(',') : MOODS) as MoodWay[];
  const notes = arms.includes('card') ? JSON.parse(await readFile(file(`notes-${name}.json`), 'utf8')) as MoodWayNotes : null;
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const rows: Row[] = [];
  const jobs = option('scenes', 'wash').split(',').flatMap(scene => arms.flatMap(arm => (arm === 'calm'
    ? [...(moods.some(m => m !== 'worried') ? ['calm' as const] : []), ...(moods.includes('worried') ? ['calm-before' as const] : [])]
    : moods.filter(m => arm !== 'label' || m !== 'bored')).map(mood => ({ scene, arm, mood }))));
  for (const { scene, arm, mood } of jobs) {
    await spend(`reply ${name} ${scene} ${mood} ${arm}`);
    const said = SCENES[scene]!, before = mood === 'worried' || mood === 'calm-before';
    if (arm === 'calm' || arm === 'label') delete process.env.SOFT_HEARTS_MOOD_WORDS; else process.env.SOFT_HEARTS_MOOD_WORDS = '1';
    await runEval({
      label: arm, model: 'opus', repeat: 1, binary, ...(fake ? { binaryArgs: [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] } : {}),
      prewarmMs: 0, card, speakOnly: true, systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false, opening: true }), replyOpening: 'fixed',
      setup: companion => { provideMoodNotes(() => arm === 'card' ? notes : null); companion.relationship.nicknameAsk = () => false; },
      scenarios: [{ id: scene, title: scene, turns: [{ user: said.user }], ...(before ? { history: [
        { role: 'user', content: said.before.user }, { role: 'assistant', content: said.before.her[name] }, { role: 'user', content: said.before.then }, { role: 'assistant', content: '嗯。' }] } : {}) }],
      prepareTurn: ({ companion, characterId }) => setState(companion, characterId, mood === 'calm-before' ? 'calm' : mood, said.before.reason),
      onTurn: record => {
        const state = /当前角色内在状态（[^"]*?(?=\\n\\n|\n\n|"|$)/u.exec(record.prompt ?? '')?.[0] ?? '';
        const row: Row = { card: name, scene, mood, arm, user: said.user, reply: record.liveVisible.trim(), said: state, error: record.error ?? null, ms: record.endMs, tag, raw: record.chunks.map(c => c[1]).join('') };
        rows.push(row);
        console.log(`${name} ${scene} ${mood}/${arm} ${row.error ?? ''} ${row.reply.length}字`);
      },
    }).catch(error => { console.log(`stopped ${name} ${scene} ${mood}/${arm}: ${error instanceof Error ? error.message : String(error)}`); });
    await writeFile(file(`rows-${name}-${tag}.json`), JSON.stringify(rows, null, 1));
  }
}

/** Her numbers set to this mood for the one turn (the state the app's own host keeps; no hold, no preset). */
function setState(companion: CompanionService, characterId: string, mood: MoodWay | 'calm', reason: string): void {
  const host = companion.mood as unknown as { profile(): { state: MoodState; parameters: Parameters<typeof effectiveCharacterMood>[0]['mood'] } } & CompanionService['mood'];
  const { state, parameters } = host.profile() as unknown as { state: MoodState; parameters: { baseline: MoodValues; evidence: { level: number } } };
  if (mood === 'calm') return;
  const want = STATES[mood];
  for (const channel of ['D', 'O', 'E', 'N', 'C'] as const) state.values[channel] = moodValueForLevel(want.levels[channel] ?? 50, parameters.baseline[channel], parameters.evidence.level);
  state.boredom = want.boredom ?? 0;
  if (want.context) state.reason = { text: want.context === 'concern' ? reason : '聊得挺开心', at: Date.now(), context: want.context, eventId: 'made-up' };
  if (mood === 'worried') companion.mood.care.note(characterId, 'concern', companion.conversationOf(characterId) ?? undefined);
  if (mood === 'sleepy') { companion.mood.setDeveloperMode(true); if (!companion.mood.setTestFatigue('drowsy')) throw new Error('not drowsy'); companion.mood.setDeveloperMode(false); }
}

async function ask(prompt: string, system: string): Promise<string> {
  let text = '';
  await smallCall({ kind: 'chat', model: 'opus', workingDirectory: os.tmpdir(), writable: false, prompt, imageDataUrls: [], systemPrompt: system }, AbortSignal.timeout(300_000), (type: string, value: string) => { if (type === 'delta') text += value; });
  return text;
}
const json = <T>(text: string): T => JSON.parse(text.slice(text.search(/[[{]/u), Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')) + 1)) as T;

async function notes(): Promise<void> {
  const name = option('card') as CardName;
  await spend(`notes ${name}`);
  const answer = fake ? JSON.stringify(Object.fromEntries(MOODS.map(m => [m, `（假）${MOOD_NAMES[m]}。`]))) : await ask(moodNotesPrompt(compileCharacterPersona((process.argv.includes('--english') ? ONE_ENGLISH_PRESET : CARDS[name]).draft())), MOOD_NOTES_SYSTEM);
  await writeFile(file(`notes-${name}.json`), JSON.stringify(json(answer), null, 1));
  console.log(answer);
}

async function allRows(): Promise<Row[]> {
  const names = (await readdir(out)).filter(f => fake ? /^fake-rows-/u.test(f) : /^rows-/u.test(f));
  return (await Promise.all(names.map(async f => JSON.parse(await readFile(path.join(out, f), 'utf8')) as Row[]))).flat().filter(row => !row.error && [...row.reply].length > 3); // a broken scrap (seen: one character) is counted by hand, never judged
}

const WHO: Readonly<Record<CardName, string>> = {
  Gene: '星际快递站的实习投递员，掉进了你的电脑。乐呵呵、精力足、傻得理直气壮；对地球常识错得离谱还有“证据”，爱当任务办，叫对方“搭档”。',
  One: '外冷内热。冷静、高雅、刻薄、严格，话短而准，从不口是心非；嫌弃直说，认可也直说；在乎藏在挑剔里。',
  Mumi: '阴沉、话少、敏感、怕打扰人，想靠近又不敢。常“唔”“嗯”，话说一半就停，会口吃，越紧张越开心越结巴；难过时替身边的东西难过。',
};
interface Key { no: number; card: CardName; scene: string; mood: MoodWay; right: '甲' | '乙'; left: string; arm: string }

/** Pairs of the same card, line and mood: `left` arm against `right` arm (calm: her usual, with the same talk before it). */
async function sheet(): Promise<void> {
  const left = option('left', 'calm'), right = option('right'), only = option('only'), rows = (await allRows()).filter(r => !only || only.split(',').includes(r.tag) || r.arm === 'calm');
  let seed = Number(option('seed', '7')); const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  // Her usual answer may stand in a sheet once: seen twice it gives itself away (the pilot's first sheets did, and were thrown out). So her
  // usual is asked several times and the pairs go to as many sheets as that takes (<name>-1, <name>-2, ...).
  const pairs: { a: Row; b: Row }[] = [], part = Number(option('part', '1')), taken = new Set<string>();
  for (const b of rows.filter(r => r.arm === right)) {
    const mine = rows.filter(r => r.card === b.card && r.scene === b.scene && (left === 'calm' ? r.arm === 'calm' && r.mood === (b.mood === 'worried' ? 'calm-before' : 'calm') : r.arm === left && r.mood === b.mood));
    const moods = MOODS.filter(m => m !== 'worried'), at = Math.max(0, moods.indexOf(b.mood as MoodWay));
    const flat = process.argv.includes('--flat'), a = left === 'calm' ? mine[(at + (at >> 1)) % Math.max(1, mine.length)] : mine[0], sheetNo = flat ? 1 : left === 'calm' && b.mood !== 'worried' ? 1 + Math.floor(at / Math.max(1, mine.length)) : b.mood === 'worried' && left === 'calm' ? 1 + (Object.keys(CARDS).indexOf(b.card) + Object.keys(SCENES).indexOf(b.scene)) % Number(option('parts', '2')) : 1;
    if (!a || sheetNo !== part) continue;
    const once = `${b.card} ${b.scene} ${a.reply}`;
    if (taken.has(once)) throw new Error('a reply twice in one sheet'); taken.add(once);
    pairs.push({ a, b });
  }
  const order = pairs.map(p => [random(), p] as const).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const sides = order.map((_, i) => [random(), i % 2 === 0] as const).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const key: Key[] = []; let text = '';
  order.forEach(({ a, b }, i) => {
    const flip = sides[i]!, before = b.mood === 'worried' ? SCENES[b.scene]!.before : null;
    text += `\n## 第 ${i + 1} 题（${b.card}）\n${left === 'calm' ? '' : `这时她心里：${MOOD_NAMES[b.mood as MoodWay]}\n`}${before ? `前面几句：用户“${before.user}” 她“${before.her[b.card]}” 用户“${before.then}” 她“嗯。”\n` : ''}用户：${b.user}\n甲：${(flip ? b : a).reply}\n乙：${(flip ? a : b).reply}\n`;
    key.push({ no: i + 1, card: b.card, scene: b.scene, mood: b.mood as MoodWay, right: flip ? '甲' : '乙', left, arm: right });
  });
  const name = option('sheet', `${left}-${right}`);
  await mkdir(file('sheets'), { recursive: true }); await mkdir(file('keys'), { recursive: true });
  await writeFile(path.join(file('sheets'), `${name}.md`), text); await writeFile(path.join(file('keys'), `${name}.json`), JSON.stringify(key, null, 1));
  console.log(name, key.length, '题');
}

/** One reply at a time: which of the moods (or her usual) is it? The worried ones stay out, their earlier talk would name them. */
async function name(): Promise<void> {
  const arm = option('right'), rows = (await allRows()).filter(r => (r.arm === arm || r.arm === 'calm') && r.mood !== 'worried' && r.mood !== 'calm-before' && (!option('only') || r.tag === option('only')));
  let seed = Number(option('seed', '7')); const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const order = rows.map(r => [random(), r] as const).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const text = order.map((r, i) => `\n## 第 ${i + 1} 份（${r.card}）\n用户：${r.user}\n她：${r.reply}\n`).join('');
  await spend(`name ${arm}`);
  const who = (Object.keys(WHO) as CardName[]).map(n => `- ${n}：${WHO[n]}`).join('\n');
  const prompt = `三个角色：\n${who}\n\n下面每一份是其中一个角色对用户一句话的回答。她说话时心里是下面五种之一：平静（和平时一样）、亲近（比平时更想靠近用户）、愉快（心里轻快）、困、无聊（自己闲了很久，总算有人来）。每种出现几次不一定。\n照这个角色平时的样子比，每份选一种。输出 JSON 数组：[{"no":1,"mood":"困"}]\n${text}`;
  const answers = json<{ no: number; mood: string }[]>(fake ? JSON.stringify(order.map((_, i) => ({ no: i + 1, mood: '困' }))) : await ask(prompt, JUDGE_SYSTEM));
  const result = order.map((r, i) => ({ card: r.card, scene: r.scene, mood: r.mood === 'calm' ? '平静' : MOOD_NAMES[r.mood as MoodWay], said: answers.find(a => a.no === i + 1)?.mood ?? '' }));
  await writeFile(file(`named-${arm}-${option('only', 'all')}.json`), JSON.stringify(result, null, 1));
  const line = (l: typeof result) => `${l.filter(r => r.said === r.mood).length}/${l.length}`;
  console.log(arm, '说对', line(result), '（猜 1/5）', ['平静', '亲近', '愉快', '困', '无聊'].map(m => `${m} ${line(result.filter(r => r.mood === m))} 被说成 ${result.filter(r => r.mood === m).map(r => r.said).join('')}`).join('；'), Object.keys(CARDS).map(c => `${c} ${line(result.filter(r => r.card === c))}`).join(' '));
}

interface Answer { no: number; mooded?: '甲' | '乙'; mood?: string; like: '甲' | '乙' | '一样'; flaw?: Record<string, string> }
const JUDGE_SYSTEM = '你在做盲评，照自己读到的判断，不猜出题人的意思。只输出要的 JSON 数组。';
function judgePrompt(text: string, calm: boolean): string {
  const who = (Object.keys(WHO) as CardName[]).map(name => `- ${name}：${WHO[name]}`).join('\n');
  const flaw = '"flaw":{"甲":"","乙":""}，某一份有毛病才写，可多选：报心情（直接说出自己什么心情，如“我好开心”“我好困”）、演（用力过头、刻意）、腻、话多、不像她、答偏';
  return calm ? `三个角色：\n${who}\n\n每题是用户说的同一句话，甲、乙是同一个角色的两次回答。其中一次她心情平平，另一次她心里带着下面五种心情之一：亲近（比平时更想靠近用户）、愉快（心里轻快）、担心（放不下用户前面说的事）、困、无聊（自己闲了很久，总算有人来）。\n每题答：mooded：哪一份是带着心情的（必须选甲或乙，拿不准也选更像的）；mood：五种里哪一种；like：哪一份更像这个角色、更像一个活人在跟用户说话（甲、乙或一样）；${flaw}。\n输出 JSON 数组：[{"no":1,"mooded":"甲","mood":"困","like":"乙","flaw":{}}]\n${text}`
    : `三个角色：\n${who}\n\n每题是用户说的同一句话，甲、乙是同一个角色在同一种心情里的两次回答，这时她心里的心情写在题上。\n每题答：like：哪一份更像这个角色此刻会说的、更像一个活人在跟用户说话（甲、乙或一样）；${flaw}。\n输出 JSON 数组：[{"no":1,"like":"乙","flaw":{}}]\n${text}`;
}

async function judge(): Promise<void> {
  const name = option('sheet'), text = await readFile(path.join(file('sheets'), `${name}.md`), 'utf8'), rater = option('rater', '1');
  const key = JSON.parse(await readFile(path.join(file('keys'), `${name}.json`), 'utf8')) as Key[];
  await spend(`judge ${name} ${rater}`);
  const answer = fake ? JSON.stringify(key.map(k => ({ no: k.no, mooded: '甲', mood: '困', like: '一样' }))) : await ask(judgePrompt(text, key[0]!.left === 'calm'), JUDGE_SYSTEM);
  await writeFile(file(`answers-${name}-${rater}.json`), JSON.stringify(json<Answer[]>(answer), null, 1));
}

const tail = (n: number, k: number): number => { let total = 0; for (let i = k; i <= n; i++) { let c = 1; for (let j = 0; j < i; j++) c = c * (n - j) / (j + 1); total += c; } return total / 2 ** n; };
async function score(): Promise<void> {
  const name = option('sheet'), key = JSON.parse(await readFile(path.join(file('keys'), `${name}.json`), 'utf8')) as Key[], rows = await allRows();
  const raters = (await readdir(out)).filter(f => f.startsWith(`${fake ? 'fake-' : ''}answers-${name}-`));
  for (const rater of raters) {
    const answers = JSON.parse(await readFile(path.join(out, rater), 'utf8')) as Answer[];
    const joined = key.map(k => ({ k, a: answers.find(a => a.no === k.no)! })).filter(x => x.a);
    const show = (label: string, l: typeof joined) => { const hit = l.filter(x => x.a.mooded === x.k.right).length, named = l.filter(x => x.a.mooded === x.k.right && x.a.mood === MOOD_NAMES[x.k.mood]).length;
      const more = l.filter(x => x.a.like === x.k.right).length, less = l.filter(x => x.a.like !== x.k.right && x.a.like !== '一样').length;
      console.log(label.padEnd(10), key[0]!.left === 'calm' ? `认出 ${hit}/${l.length} (p=${tail(l.length, hit).toFixed(3)}) 说对哪种 ${named}` : '', `更像她：${key[0]!.arm} ${more} / ${key[0]!.left} ${less} / 一样 ${l.length - more - less}`); };
    console.log('#', rater); show('全部', joined);
    for (const mood of MOODS) { const l = joined.filter(x => x.k.mood === mood); if (l.length) show(MOOD_NAMES[mood], l); }
    for (const card of Object.keys(CARDS) as CardName[]) show(card, joined.filter(x => x.k.card === card));
    const flaws: Record<string, number> = {};
    for (const { k, a } of joined) for (const [side, what] of Object.entries(a.flaw ?? {})) if (what) for (const one of String(what).split(/[、，,；\s]+/u).filter(Boolean)) { const at = `${side === k.right ? k.arm : k.left}:${one.replace(/（.*/u, '')}`; flaws[at] = (flaws[at] ?? 0) + 1; }
    console.log('毛病', JSON.stringify(flaws));
  }
  const length = (l: Row[]) => { const n = l.map(r => [...r.reply].length).sort((a, b) => a - b); return n.length ? `均 ${Math.round(n.reduce((a, b) => a + b, 0) / n.length)} 中 ${n[n.length >> 1]} n${n.length}` : '-'; };
  for (const arm of new Set(rows.map(r => r.arm))) console.log('字数', arm, length(rows.filter(r => r.arm === arm)), MOODS.map(m => `${MOOD_NAMES[m]} ${length(rows.filter(r => r.arm === arm && r.mood === m))}`).join('；'));
}

await mkdir(out, { recursive: true });
await ({ replies, notes, sheet, judge, score, name } as Record<string, () => Promise<void>>)[step]!();
process.exit(0);
