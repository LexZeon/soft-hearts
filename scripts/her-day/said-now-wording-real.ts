// I-287 step 1g follow-up: how much slower the mood book's small model gets when her day's optional field is asked, whether a wording that asks for
// less thinking is as good, and how much the mood answer moves between two askings of the very same prompt (the noise floor). Each of the same 30
// exchanges as said-now-real.ts part A (lib/said-exchanges.ts) is asked once per variant, the variants in a rotating order:
//   off  the prompt without the field (asked again: compared with the first run's "off" answers in .local/her-day/i287-1g/rows.jsonl, that is the floor)
//   1g   the wording of step 1g as it was ({"text","when"}, with the length sentence)
//   A    1g without the length sentence (the program still drops a piece that is too long)
//   B    A without `when`: only {"text"}; where it hangs is the program's
//   C    B as a plain string, the shortest sentence
// The variants' sentences are written out here (not read from shared/memory/her-day/said-now.ts) so that this run stays the same after the code changes.
// Only the small model; every call is counted first in the real-call ledger (.local/her-day/ledger.calls.jsonl, lib/ledger.ts) under the batch on the command line; each answer is written as it comes.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/said-now-wording-real.ts --dry
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/said-now-wording-real.ts --batch i287-1g2 --small-limit 150 --chat-limit 0 [--cards one-en] [--only now-1] [--variants off,A]
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/said-now-wording-real.ts --summary        the table from what is on disk, no calls
// Results: .local/her-day/i287-1g2/rows.jsonl
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { HER_DAY_KNOBS } from '../../shared/behaviors/her-day/knobs';
import { saidProblem } from '../../shared/memory/her-day/said-now';
import { cleanLine } from '../../shared/memory/her-day/text';
import type { HerDayLanguage } from '../../shared/memory/her-day/types';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, SPEAK_ONLY_JUDGE_SYSTEM } from '../../electron/brain/speak-only/judge';
import { parseBatch } from './lib/batch';
import { callModel } from './lib/call';
import { presetCard } from './lib/cards';
import { isFatalCallError } from './lib/ledger';
import { exchanges, fixturePage, type Expect } from './lib/said-exchanges';

const VARIANTS = ['off', '1g', 'A', 'B', 'C'] as const;
type Variant = typeof VARIANTS[number];

function sentence(variant: Exclude<Variant, 'off'>, language: HerDayLanguage): string {
  const limit = language === 'en' ? `${HER_DAY_KNOBS.entry.charsEn}个字符` : `${HER_DAY_KNOBS.entry.charsZh}个字`;
  const what = '可选字段said：reply里她讲她自己做了什么、正在做什么的那一小段（她自己生活里的事，不是对用户这句话的回答），从reply里一字不改地抄出来，';
  if (variant === '1g') return `${what}写成{"text":"抄出来的原话","when":"now"}；when只有两种：now（现在或今天的事）、away（她不在用户屏幕上那段时间里的事）；那一小段最多${limit}；reply里没有这样的话就没有said。`;
  if (variant === 'A') return `${what}写成{"text":"抄出来的原话","when":"now"}；when只有两种：now（现在或今天的事）、away（她不在用户屏幕上那段时间里的事）；reply里没有这样的话就没有said。`;
  if (variant === 'B') return `${what}写成{"text":"抄出来的原话"}；reply里没有这样的话就没有said。`;
  return '可选字段said：reply里她讲她自己做了什么、正在做什么的原话（她自己生活里的事），一字不改地抄成一个字符串；没有就不写said。';
}

/** The copied text, whatever shape the variant asked for (no repair). */
function copied(value: unknown): { text: string; when: string | null } | null {
  if (typeof value === 'string') { const text = cleanLine(value); return text ? { text, when: null } : null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>, text = cleanLine(raw.text);
  return text ? { text, when: typeof raw.when === 'string' ? raw.when : null } : null;
}

interface Row { card: string; exchange: string; expect: Expect; variant: Variant; ms: number; input: number; output: number | null; parsed: boolean;
  context: string | null; delta: Record<string, number> | null; user: string | null; said: unknown; text: string | null; when: string | null; problem: string | null; raw: string }

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry'), summaryOnly = args.includes('--summary');
const labels = (flag('--cards') ?? 'one-en,mumi-zh,mumi-en,gene-zh').split(',').filter(Boolean);
// The first run's 30 exchanges: all eight of one-en, mumi-zh, mumi-en; six of gene-zh.
const GENE_ZH = ['now-1', 'now-2', 'away-1', 'none-1', 'none-2', 'echo'];
const only = flag('--only')?.split(',').filter(Boolean) ?? null;
const variants = (flag('--variants')?.split(',').filter(Boolean) ?? [...VARIANTS]) as Variant[];
const OUT = path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', 'i287-1g2');
const FIRST = path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', 'i287-1g', 'rows.jsonl');

async function run() {
  const batchArg = dry ? null : parseBatch(args);
  if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exit(2); }
  const batch = batchArg && 'batch' in batchArg ? batchArg.batch : null;
  mkdirSync(OUT, { recursive: true });
  let index = 0;
  for (const label of labels) {
    const match = /^(gene|one|mumi)-(zh|en)$/u.exec(label);
    if (!match) throw new Error(`only the preinstalled cards here: ${label}`);
    const card = presetCard(match[1] as 'gene' | 'one' | 'mumi', match[2] as 'zh' | 'en');
    const language: HerDayLanguage = card.language === 'en' ? 'en' : 'zh-CN';
    const list = exchanges(fixturePage(label), language).filter(x => (only ? only.includes(x.name) : label !== 'gene-zh' || GENE_ZH.includes(x.name)));
    for (const x of list) {
      const order = variants.map((_, i) => variants[(i + index) % variants.length]); index++;
      for (const variant of order) {
        const herDay = variant === 'off' ? null : { key: 'said', sentence: sentence(variant, language) };
        const prompt = speakOnlyJudgePrompt({ userText: x.user, reply: x.reply, moodNow: '', persona: card.persona, characterId: card.id, herDay });
        if (dry || !batch) { console.log(`${label} ${x.name} ${variant}: ${prompt.length} chars`); continue; }
        try {
          const result = await callModel({ batch, kind: 'small', label: `wording-${label}-${x.name}-${variant}`, model: 'haiku', prompt, system: SPEAK_ONLY_JUDGE_SYSTEM, timeoutMs: 60_000 });
          const parsed = parseSpeakOnlyJudgment(result.text, [], [], herDay ? 'said' : undefined);
          const got = parsed?.herDay === undefined ? null : copied(parsed.herDay);
          const u = result.usage;
          const row: Row = { card: label, exchange: x.name, expect: x.expect, variant, ms: result.ms, input: (u?.inputTokens ?? 0) + (u?.cacheCreationInputTokens ?? 0) + (u?.cacheReadInputTokens ?? 0),
            output: u?.outputTokens ?? null, parsed: !!parsed, context: parsed?.appraisal.context ?? null, delta: (parsed?.appraisal.delta as Record<string, number> | undefined) ?? null,
            user: parsed?.userState?.state ?? null, said: parsed?.herDay, text: got?.text ?? null, when: got?.when ?? null,
            problem: got ? saidProblem({ text: got.text, when: 'now' }, { reply: x.reply, userText: x.user, language }) : null, raw: result.text };
          appendFileSync(path.join(OUT, 'rows.jsonl'), JSON.stringify(row) + '\n');
        } catch (error) {
          console.error(`${label} ${x.name} ${variant}: ${(error as Error).message}`);
          if (isFatalCallError(error) || /用完了/u.test((error as Error).message)) { console.error('stopped'); return; }
        }
      }
    }
  }
}

// ------------------------------------------------------------------ the table
const lines = <T>(file: string): T[] => { try { return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as T); } catch { return []; } };
const med = (list: number[]) => { const s = list.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const mean = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : NaN);
const KEYS = ['D', 'O', 'E', 'N', 'C'];
const deltaGap = (a: Record<string, number> | null, b: Record<string, number> | null) => KEYS.reduce((sum, k) => sum + Math.abs((a?.[k] ?? 0) - (b?.[k] ?? 0)), 0);

function summary() {
  const rows = lines<Row>(path.join(OUT, 'rows.jsonl'));
  // The first run's "off" answers, read into the same shape.
  const first = lines<{ card: string; exchange: string; field: boolean; expect: string; raw: string; parsed: boolean }>(FIRST).filter(r => !r.field && r.expect !== 'chat').map(r => {
    const p = parseSpeakOnlyJudgment(r.raw);
    return { card: r.card, exchange: r.exchange, context: p?.appraisal.context ?? null, delta: (p?.appraisal.delta as Record<string, number> | undefined) ?? null, user: p?.userState?.state ?? null };
  });
  const key = (r: { card: string; exchange: string }) => `${r.card}/${r.exchange}`;
  const base = new Map(first.map(r => [key(r), r]));
  const out: string[] = [];
  for (const variant of VARIANTS) {
    const list = rows.filter(r => r.variant === variant);
    if (!list.length) continue;
    const pairs = list.map(r => [r, base.get(key(r))] as const).filter(([, b]) => !!b);
    const own = list.filter(r => r.expect === 'own-now' || r.expect === 'own-away'), not = list.filter(r => r.expect === 'none' || r.expect === 'echo');
    const wrongWhen = own.filter(r => r.when && r.when !== (r.expect === 'own-now' ? 'now' : 'away')).length;
    out.push([`${variant}: n ${list.length}`, `parsed ${list.filter(r => r.parsed).length}`, `user ${list.filter(r => r.user).length}`,
      `out med ${med(list.map(r => r.output ?? 0))} mean ${mean(list.map(r => r.output ?? 0))}`, `ms med ${med(list.map(r => r.ms))} mean ${mean(list.map(r => r.ms))}`,
      `in med ${med(list.map(r => r.input))}`,
      `vs first off: context same ${pairs.filter(([r, b]) => r.context === b!.context).length}/${pairs.length}, delta same ${pairs.filter(([r, b]) => deltaGap(r.delta, b!.delta) === 0).length}, `
        + `delta gap mean ${(pairs.reduce((s, [r, b]) => s + deltaGap(r.delta, b!.delta), 0) / Math.max(1, pairs.length)).toFixed(2)}, user same ${pairs.filter(([r, b]) => r.user === b!.user).length}`,
      variant === 'off' ? '' : `own copied+passed ${own.filter(r => r.text && !r.problem).length}/${own.length}, written when not ${not.filter(r => r.said !== undefined).length}/${not.length}, problems ${JSON.stringify(list.map(r => r.problem).filter(Boolean))}, when wrong ${wrongWhen}`,
    ].filter(Boolean).join(' | '));
    // Per-key gap to the first "off", for the floor and each variant.
    out.push(`   per key mean |gap|: ${KEYS.map(k => `${k} ${(pairs.reduce((s, [r, b]) => s + Math.abs((r.delta?.[k] ?? 0) - (b!.delta?.[k] ?? 0)), 0) / Math.max(1, pairs.length)).toFixed(2)}`).join(' ')}`);
    const withField = list.filter(r => r.said !== undefined), without = list.filter(r => r.said === undefined);
    if (variant !== 'off') out.push(`   with the field written: out med ${med(withField.map(r => r.output ?? 0))}, ms med ${med(withField.map(r => r.ms))}; without: out med ${med(without.map(r => r.output ?? 0))}, ms med ${med(without.map(r => r.ms))}`);
  }
  console.log(out.join('\n'));
}

if (!summaryOnly) await run();
if (!dry) summary();
