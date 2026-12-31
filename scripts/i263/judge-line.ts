// I-263: does the one extra judge sentence (switch on) read being snapped at as offense? Re-asks only the post-reply haiku book
// on the made-up replies of scripts/i263/sad-angry.ts, a few times each. Fake by default; --really-call-claude for real calls.
//   node node_modules/tsx/dist/cli.mjs scripts/i263/judge-line.ts --in <records.jsonl> --out <dir> [--really-call-claude]
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { quickLineWithClaude } from '../../electron/initiative/inner-loop/model';
import { GENE_PRESET, ONE_PRESET, MUMI_PRESET, type GenePreset } from '../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../shared/cards/character-cards';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt, speakOnlyWarmStepPrompt } from '../../electron/brain/speak-only/judge';
import { reactionSystemPrompt } from '../../shared/behaviors/reactions/choose';
import { createMoodState, getMoodSnapshot } from '../../shared/foundation/mood';
import { moodNowCompact } from '../../shared/foundation/mood-guide';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import { startRun } from '../lib/real-call-guard';

const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CAP = 40;
const CARDS: Record<string, GenePreset> = { Gene: GENE_PRESET, One: ONE_PRESET, Mumi: MUMI_PRESET };
const WANTED = ['2 被凶', '3 贬低她', '1 冷淡敷衍', '6 不在意她', '9 对照·抱怨工作', '10 对照·玩笑'];

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['in', 'out'], flags: [] });
  const out = path.resolve(option('out') || '.local/i263-judge-line');
  await mkdir(out, { recursive: true });
  const rows = (await readFile(path.resolve(option('in')), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const system = reactionSystemPrompt();
  setHurtFeelings(true);
  let calls = 0;
  const seen: Record<string, unknown>[] = [];
  const replies = rows.filter(r => r.kind === 'tail' && r.run === 1 && r.reply && WANTED.includes(r.key));
  for (const row of replies) {
    const draft = CARDS[row.card]!.draft(), mood = effectiveCharacterMood(draft), now = Date.now();
    const snap = getMoodSnapshot(createMoodState(now, mood), now, mood);
    const prompt = speakOnlyWarmStepPrompt(speakOnlyJudgePrompt({ userText: row.user, reply: row.reply, moodNow: moodNowCompact(snap.values, mood.baseline), persona: compileCharacterPersona(draft) }));
    for (let run = 1; run <= 2; run++) {
      if (++calls > CAP) throw new Error('haiku 调用到上限了');
      let text = '{"context":"neutral","delta":{},"reason":"假","confidence":0.9,"gesture":"none"}';
      if (!fake) {
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 60_000);
        try { text = (await quickLineWithClaude(prompt, system, controller.signal)).text; } finally { clearTimeout(timer); }
      }
      const parsed = parseSpeakOnlyJudgment(text);
      seen.push({ card: row.card, key: row.key, run, context: parsed?.appraisal.context ?? null, delta: parsed?.appraisal.delta ?? null });
      console.log(`${row.card} ${row.key} #${run}: ${parsed ? `${parsed.appraisal.context} ${JSON.stringify(parsed.appraisal.delta)}` : '丢掉'}`);
    }
  }
  await writeFile(path.join(out, 'judge-line.json'), JSON.stringify({ fake, calls, seen }, null, 2));
  console.log(`calls: haiku ${calls}${fake ? ' (fake)' : ''}`);
}
main().catch(error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
