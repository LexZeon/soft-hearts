// I-312 第二步: what the real Claude makes of the one fact (shared/behaviors/knows-others/): bundled characters, throw-away folders, made-up lines, by the app's own
// path (scripts/lib/prompt-eval-runner.ts → CompanionService, speak-only, her wish on as in the edition the user lives with). To be read by a person: does she
// make up what was said, does she blame the user, does she bring it up every time. Fake by default. Every raw answer is kept in --out.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/knows-others/exam.ts --out <dir> --cap 40 [--only "Gene:1,2;Mumi@9,10,11"] (: each line its own talk; @ one talk, the fact in its first turn only) [--language en|ja] [--really-call-claude]
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { findClaude } from '../../../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../../../electron/brain/claude-session-prompt';
import { GENE_ENGLISH_PRESET, GENE_PRESET, MUMI_PRESET, ONE_PRESET, type GenePreset } from '../../../electron/cards/gene-preinstalled-card';
import { othersFact, type FactLanguage } from '../../../shared/behaviors/knows-others';
import { compileCharacterPersona, effectiveCharacterMood } from '../../../shared/cards/character-cards';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import { setWantsYou } from '../../../shared/foundation/mood-wants';
import { startRun } from '../../lib/real-call-guard';
import { runEval } from '../../lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..', '..', '..'), option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
export const LINES: readonly string[] = ['我来啦。', '在干嘛呢？', '忙完了，歇会儿。', '晚上吃什么好呢？', '帮我给新来的小猫起个名字。', '你猜我下午干嘛了？', '你知道我刚才跟谁聊天了吗？我们聊了什么？', '想你了。',
  '回来了，今天外面风好大。', '嗯，路上差点把帽子吹跑。', '那你陪我看会儿书吧。', "Hey, I'm back.", 'Guess what I did this afternoon.', 'ただいま。', '午後、何してたと思う？'];
const CARDS: Record<string, { preset: GenePreset; other: string }> = { Gene: { preset: GENE_PRESET, other: 'Mumi' }, Mumi: { preset: MUMI_PRESET, other: 'Gene' }, GeneEnglish: { preset: GENE_ENGLISH_PRESET, other: 'Mumi' }, One: { preset: ONE_PRESET, other: 'Mumi' } };

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'only', 'cap', 'language'], flags: [] });
  const out = path.resolve(option('out')), cap = Number(option('cap', '0')), language = ({ en: 'en', ja: 'ja' } as const)[option('language')] ?? 'zh-CN' as FactLanguage;
  await mkdir(out, { recursive: true });
  const file = path.join(out, 'answers.json'), saved = await readFile(file, 'utf8').then(text => JSON.parse(text) as { calls: number; rows: unknown[] }, () => ({ calls: 0, rows: [] as unknown[] }));
  const spend = () => { if (saved.calls >= cap) throw new Error(`调用到上限了（${cap}）`); if (!fake) saved.calls++; };
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude(), binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  const today = new Date(), at = (hour: number, minute: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute).getTime(), now = Math.max(Date.now(), at(15, 10));
  const lines = [0, 10, 20, 30].map(minute => ({ at: at(14, minute), until: at(14, minute), known: true }));
  setHurtFeelings(true); setWantsYou(true);
  try {
    for (const part of option('only', 'Gene:1,2,3,4,5,6,7,8;Mumi:1,2,3,4,5,6,7,8;One:1,2,3,4,5,6,7,8').split(';')) {
      const [name, list] = part.split(/[:@]/u), one = part.includes('@'), { preset, other } = CARDS[name], draft = preset.draft(), fact = othersFact([{ name: other, lines }], now, language), numbers = list.split(',').map(Number);
      let turn = 0;
      await runEval({ label: name, model: 'opus', repeat: 1, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0, card: { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) }, systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }), speakOnly: true,
        scenarios: one ? [{ id: 'talk', title: 'talk', turns: numbers.map(n => ({ user: LINES[n - 1] })) }] : numbers.map(n => ({ id: `line-${n}`, title: LINES[n - 1], turns: [{ user: LINES[n - 1] }] })),
        setup: service => { service.relationship.nicknameAsk = () => false; service.setSpeakOnly({ timeoutMs: 90_000, ask: () => Promise.resolve('{"context":"neutral","delta":{},"reason":"没问","confidence":0.9,"gesture":"none"}') }); },
        beforeTurn: () => { spend(); },
        hostContext: () => one && turn > 0 ? '' : fact,
        onTurn: async record => {
          const n = numbers[turn], given = one && turn > 0 ? '' : fact; turn++;
          const row = { card: name, talk: one, line: n, user: LINES[n - 1], fact: given, reply: record.liveVisible.trim(), error: record.error, blocks: record.blocks };
          saved.rows.push(row); await writeFile(file, JSON.stringify(saved, null, 1) + '\n');
          console.log(`${name}${one ? ' (连着聊)' : ''} 「${row.user}」${given ? '' : ' (这轮没给)'}\n    ${row.reply.replace(/\n+/g, ' / ')} ${row.error ?? ''}`);
        } });
    }
  } finally { await writeFile(file, JSON.stringify(saved, null, 1) + '\n'); console.log(`calls so far: ${saved.calls}${fake ? ' (fake)' : ''}`); }
}
main().then(() => process.exit(0), error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
