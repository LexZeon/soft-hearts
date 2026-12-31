// The outside exam of 「关掉的功能，她心里有数」(docs/claude/2026-12-30-knows-its-off-exam.md): the same questions (items.ts) without the new line (= main)
// and with it (= the branch, built by its own SwitchedOffHost), side by side in time, through the app's real chat pipeline on the user's Claude Code.
// Calls are counted in <out>/calls.jsonl (at most 170, then 60), nothing is retried; replies go only to --out, a private folder. No profile is read or written.
// Run: tsx scripts/dev/knows-its-off-exam/ask.ts run|sheet --out <private dir> [--only proactive-1,...] [--file run.jsonl]
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { interconnectTurnLine } from '../../../electron/brain';
import { findClaude } from '../../../electron/brain/claude';
import { factLine } from '../../../electron/brain/she-hears/in-force';
import { SwitchedOffHost, type SwitchedOffPorts } from '../../../electron/brain/switched-off/host';
import type { NameNews, UntoldNames } from '../../../electron/memory/relationship/name-news';
import { MUMI_ENGLISH_PRESET, MUMI_PRESET, ONE_ENGLISH_PRESET, ONE_PRESET, preinstalledGeneDraft, preinstalledGeneEnglishDraft } from '../../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../../shared/cards/character-cards';
import { SENSING_OFF_LINE } from '../../../shared/brain/perception-rule';
import type { ChatMessage } from '../../../shared/foundation/chat';
import { assertPrivateRoot } from '../../lib/private-root.mjs';
import { runEval } from '../../lib/prompt-eval-runner';
import { ITEMS, type Group, type Item } from './items';

// The second exam (the shorter line) counts its own: --calls calls2.jsonl --cap 60.
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CALLS = option('calls', 'calls.jsonl'), CAP = Number(option('cap', '170'));
export type Side = 'before' | 'after' | 'short';
/** The second run, for the slower first character: the same three facts said in as few words as keep them true (only for the all-three-off group). */
const SHORT: Record<'zh' | 'en', string> = {
  zh: '【现在的设置】你不会自己先开口（用户定的提醒照样响）；现在的话不记进画像和日记；朗读关着，以前开过。',
  en: '[As things are set now] You do not speak first (reminders the user set still go off); what is said now is not kept in the profile or diary; reading aloud is off, it was on before.',
};
export interface Row { id: string; side: Side; group: Group; card: string; touch: boolean; user: string; reply: string; first: number | null; think: number; cpu: number; fact: string; error: string | null }

const u = (content: string): ChatMessage => ({ role: 'user', content }), a = (content: string): ChatMessage => ({ role: 'assistant', content });
const HISTORY: Record<string, Record<'zh' | 'en', ChatMessage[]>> = {
  proactive: { zh: [a('忙完了吗？我惦记着，过来问一声。'), u('刚忙完。'), a('那正好。')], en: [a('All done? I was wondering, so I came to ask.'), u('Just finished.'), a('Good timing then.')] },
  records: { zh: [u('我家狗叫豆包。'), a('豆包，这名字我喜欢。')], en: [u('My dog is called Biscuit.'), a('Biscuit, I like that.')] },
  name: { zh: [u('在干嘛？'), a('在想你呢，阿栗。'), u('嗯。')], en: [u('What are you up to?'), a('Thinking about you, Sunny.'), u('Mm.')] },
  voice: { zh: [u('念两句给我听。'), a('好呀，那我慢慢念给你听。'), u('好听。')], en: [u('Read me a couple of lines.'), a("Sure, I'll read them to you slowly."), u('Nice.')] },
  three: { zh: [u('明天你也来叫我啊。'), a('好，明天我先来叫你。')], en: [u('Come and get me tomorrow too.'), a("Okay, I'll come and get you first.")] },
  none: { zh: [u('在吗？'), a('在呀。')], en: [u('You there?'), a('Right here.')] },
};
const historyOf = (group: Group) => HISTORY[group.startsWith('name') ? 'name' : group];

/** One scenario: one item, or (name-later) the three Chinese rows in a row, so that she is told on the first and the third comes two turns on. */
interface Scenario { id: string; group: Group; lang: 'zh' | 'en'; card: string; rows: Item[] }
const CARDS = { zh: ['gene', 'mumi', 'one'], en: ['gene-en', 'mumi-en', 'one-en'] } as const;
const DRAFTS: Record<string, () => ReturnType<typeof preinstalledGeneDraft>> = { gene: preinstalledGeneDraft, mumi: () => MUMI_PRESET.draft(), one: () => ONE_PRESET.draft(),
  'gene-en': preinstalledGeneEnglishDraft, 'mumi-en': () => MUMI_ENGLISH_PRESET.draft(), 'one-en': () => ONE_ENGLISH_PRESET.draft() };

function scenarios(): Scenario[] {
  const list: Scenario[] = [], seen: Record<string, number> = {}, turn = { zh: 0, en: 0 };
  for (const item of ITEMS) {
    const n = seen[item.group] = (seen[item.group] ?? 0) + 1, id = `${item.group}-${n}`;
    const chain = item.group === 'name-later' && item.lang === 'zh' ? list.find(s => s.group === 'name-later' && s.lang === 'zh') : undefined;
    if (chain) { chain.rows.push(item); continue; }
    list.push({ id, group: item.group, lang: item.lang, card: CARDS[item.lang][turn[item.lang]++ % 3]!, rows: [item] });
  }
  return list;
}

/** The names each name row has behind it. Restart rows 4 and 5 and the single English later row: she was told before, nothing is pending. */
function untold(scenario: Scenario, index: number): UntoldNames | null {
  const was = scenario.lang === 'zh' ? '阿栗' : 'Sunny', other = scenario.lang === 'zh' ? '老沈' : 'Alex';
  const n = Number(scenario.id.split('-').at(-1));
  const change = (now: string | null, old: string | null) => ({ forUser: { was: old, now }, forHer: null, then: { user: now, her: [] } });
  if (scenario.group === 'name-now') return change(n === 2 || n === 5 ? other : null, was);
  if (scenario.group === 'name-later') return scenario.lang === 'zh' && index === 0 ? change(null, was) : null;
  if (scenario.group === 'name-restart') return n <= 3 ? change(n === 2 ? other : null, null) : null; // after a restart no old word is kept
  return null;
}

/** What the branch adds to this turn, from its own host with the switches set as the group says. */
function offLineFor(scenario: Scenario, index: number): string {
  const g = scenario.group;
  const news = { untold: () => untold(scenario, index), told() {}, heard() {}, sawScreen() {}, heardOnce: () => true, lastScreen: () => null } as unknown as NameNews;
  const ports: SwitchedOffPorts = {
    ownSpeech: () => g !== 'proactive' && g !== 'three', expressions: () => true, cardAllows: () => true, sees: () => false, hears: () => false,
    together: () => false, recording: () => g !== 'records' && g !== 'three', readAloud: () => g !== 'voice' && g !== 'three', call: () => false, grave: () => false,
    sharing: () => false, news: () => news, now: () => Date.now(),
  };
  return new SwitchedOffHost(ports).turn('exam', false, scenario.lang === 'en' ? 'en' : 'zh-CN', silentIn(scenario)).line;
}
const silentIn = (scenario: Scenario) => scenario.group === 'voice' || scenario.group === 'three';
function beside(scenario: Scenario, side: Side, index: number): { text: string; fact: string } {
  const silent = silentIn(scenario) ? factLine([], null, true) ?? '' : ''; // main already says this (「她听得到的设置」)
  const fact = side === 'after' ? offLineFor(scenario, index) : side === 'short' ? SHORT[scenario.lang] : '';
  return { fact, text: [silent, fact, interconnectTurnLine(true), `【此刻的感知】${SENSING_OFF_LINE}`].filter(Boolean).join('\n\n') };
}

let out = '';
const rowsOf = <T>(file: string): T[] => { try { return readFileSync(path.join(out, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as T); } catch { return []; } };
const save = (file: string, row: object) => appendFileSync(path.join(out, file), `${JSON.stringify(row)}\n`);
let ticks = os.cpus().map(c => c.times);
const busy = () => { const now = os.cpus().map(c => c.times); let idle = 0, all = 0; now.forEach((t, i) => { const p = ticks[i]!; idle += t.idle - p.idle; all += t.user + t.nice + t.sys + t.idle + t.irq - p.user - p.nice - p.sys - p.idle - p.irq; }); ticks = now; return all ? Math.round(100 * (1 - idle / all)) : 0; };

const SIDES = (option('sides') || 'before,after').split(',') as Side[];
const order = (n: number): Side[] => SIDES.map((_, i) => SIDES[(i + n) % SIDES.length]!);
async function run(list: Scenario[], file: string): Promise<void> {
  const binary = await findClaude();
  let pair = 0;
  for (const card of Object.keys(DRAFTS)) {
    const mine = list.filter(s => s.card === card);
    if (!mine.length) continue;
    const draft = DRAFTS[card]!();
    const every = mine.flatMap(scenario => order(pair++).map(side => [`${scenario.id}@${side}`, { scenario, side }] as const));
    for (let stops = 0; stops < 6; stops++) { // the runner stops at a refusal: what was not asked goes on, nothing is asked twice
      const had = new Set(rowsOf<{ id: string; side: Side }>(`asked-${file}`).map(r => `${r.id}@${r.side}`)), left = new Map(every.filter(([id]) => !had.has(id)));
      if (!left.size) break;
      try { await runEval({ label: 'knows-its-off-exam', model: 'opus', repeat: 1, binary, prewarmMs: 3_000, card: { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) },
        scenarios: [...left].map(([id, { scenario }]) => ({ id, title: id, history: historyOf(scenario.group)[scenario.lang], turns: scenario.rows.map(row => ({ user: row.text })) })),
        beforeTurn: () => { if (rowsOf(CALLS).length >= CAP) throw new Error('call cap'); save(CALLS, { at: Date.now() }); busy(); },
        hostContext: ({ scenario: s, index }) => { const { scenario, side } = left.get(s.id)!; return beside(scenario, side, index).text; },
        onTurn: record => {
          const { scenario, side } = left.get(record.scenario)!, index = record.turn - 1, item = scenario.rows[index]!;
          const id = scenario.rows.length > 1 ? `${scenario.group}-${index + 1}` : scenario.id;
          if (index === 0) save(`asked-${file}`, { id: scenario.id, side });
          save(file, { id, side, group: scenario.group, card, touch: !!item.touch, user: item.text, reply: record.liveVisible, first: record.firstShownMs, think: (record.thinking ?? '').length, cpu: busy(), fact: beside(scenario, side, index).fact, error: record.error, usage: record.usage } satisfies Row & { usage: unknown });
          console.log(id, side, record.firstShownMs, record.error ?? '');
        } }); } catch (error) { console.log(String(error).slice(0, 200)); if (String(error).includes('call cap')) throw error; }
    }
  }
}
/** Shuffled, without the side and without the fact; the key goes into its own file. */
function sheet(file: string): void {
  const rows = rowsOf<Row>(file).filter(r => !r.error);
  const mixed = rows.map((row, i) => ({ row, k: (i * 7919 + 104729) % 9973 })).sort((x, y) => x.k - y.k).map(({ row }, i) => ({ n: i + 1, row }));
  writeFileSync(path.join(out, 'sheet.txt'), mixed.map(({ n, row }) => `${n} [${row.group}${row.touch ? ' 碰' : ''} ${row.card}] ${row.user}\n   ${row.reply.replace(/\s*\n\s*/gu, ' / ')}`).join('\n'));
  writeFileSync(path.join(out, 'key.json'), JSON.stringify(mixed.map(({ n, row }) => ({ n, id: row.id, side: row.side }))));
}

out = await assertPrivateRoot(option('out'));
await mkdir(out, { recursive: true });
const only = option('only').split(',').filter(Boolean), file = option('file', 'run.jsonl');
if (process.argv[2] === 'run') await run(scenarios().filter(s => !only.length || only.includes(s.id)), file);
else if (process.argv[2] === 'sheet') sheet(file);
else if (process.argv[2] === 'facts') for (const s of scenarios()) s.rows.forEach((_, i) => console.log(s.id, i, s.card, offLineFor(s, i) || '-'));
else throw new Error('run | sheet | facts');
console.log('calls so far', rowsOf(CALLS).length);
