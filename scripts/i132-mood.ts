// I-132 mood loop (docs/claude/2026-12-22-i132-reads-you.md): the same made lines with her mood set three ways (calm = baseline, close = O
// high, concerned = C high), two turns each (an uneasy line, then the user settling). Records her replies and how D/O/E/N/C moved after
// each turn (her reply's own note about herself, through the app's pipeline). Made-up text only.
//   --pages <pages.md from i132-ab> --out <dir> --really-call-claude [--rounds 2] [--model opus]
import path from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { findClaude } from '../electron/brain/claude';
import { GENE_PRESET } from '../electron/cards/gene-preinstalled-card';
import { OPENING_NOTE_HEADER } from '../electron/brain/claude-session-prompt';
import type { CompanionService } from '../electron/brain/companion';
import { effectiveCharacterMood } from '../shared/cards/character-cards';
import { quickLineWithClaude } from '../electron/initiative';
import { runEval } from './lib/prompt-eval-runner';

const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const PERSONA = '你叫阿满，是住在这个人电脑上陪着的女孩子。嘴上爱逗人、有点得意，心很软。这个人老叫你"大王"，你每次都装作不稀罕这个称呼。你说话短，像平常聊天，不用括号写动作。';
const SETTLE = '嗯……听你这么说好多了';
const LINES: [string, string][] = [
  ['sorry', '对不起对不起，昨天说好陪你又没来，对不起'],
  ['reassure', '你会不会觉得我很烦啊，天天跟你抱怨'],
  ['plain', '中午吃了牛肉面，好香'],
];
const MOODS = ['calm', 'close', 'concerned'] as const;
const CHANNELS = ['D', 'O', 'E', 'N', 'C'] as const;

async function main(): Promise<void> {
  const out = option('out'), rounds = Number(option('rounds', '2')), model = option('model', 'opus'), pages = option('pages');
  if (!out || !pages || !process.argv.includes('--really-call-claude')) throw new Error('--pages <pages.md> --out <dir> --really-call-claude');
  await mkdir(out, { recursive: true });
  const note = (await readFile(pages, 'utf8')).split('## round 1 after')[1]?.split('\n## round ')[0]?.trim();
  if (!note) throw new Error('no "round 1 after" page');
  const binary = process.env.CLAUDE_PATH || await findClaude();
  const rows: Record<string, unknown>[] = [];
  for (let round = 1; round <= rounds; round++) for (const mood of MOODS) {
    const judged: string[] = [];
    let companion: CompanionService | null = null, before: Record<string, number> = {};
    const values = () => ({ ...(companion!.mood as unknown as { profile(): { state: { values: Record<string, number> } } }).profile().state.values });
    // One run per line, so a request Claude turns down (seen once on 2026-12-22) costs that line only and is counted.
    for (const [id, user] of LINES.filter(([id]) => id !== 'plain' || mood === 'calm')) await runEval({
      label: `${mood}${round}-${id}`, model, repeat: 1, binary, prewarmMs: 0, speakOnly: true,
      setup: companion_ => companion_.setSpeakOnly({ ask: async (prompt, system, signal) => { const text = (await quickLineWithClaude(prompt, system, signal)).text; judged.push(text.replace(/\s+/gu, ' ').slice(0, 300)); return text; } }),
      card: { persona: `${PERSONA}\n\n${OPENING_NOTE_HEADER}\n${note}`, mood: effectiveCharacterMood(GENE_PRESET) },
      scenarios: [{ id, title: id, turns: id === 'plain' ? [{ user }] : [{ user }, { user: SETTLE }] }],
      prepareTurn: input => {
        companion = input.companion;
        if (input.index === 0) { companion.mood.setDeveloperMode(true); if (!companion.mood.setTestMood(mood)) throw new Error('mood not set');
          (companion.mood as unknown as { testMood: unknown }).testMood = null; // the values are set; no hold, so what her replies change shows
        }
        before = values();
      },
      onTurn: record => {
        // The mood book (a haiku call, as in the app) answers after the reply; its answers land in the next row or the last one.
        const now = values();
        rows.push({ judged: judged.splice(0), round, mood, id: record.scenario, turn: record.turn, reply: record.liveVisible.trim(), error: record.error ?? null, at: before,
          delta: Object.fromEntries(CHANNELS.map(channel => [channel, Math.round((now[channel]! - before[channel]!) * 10) / 10])) });
      },
    }).catch(error => console.log(`stopped ${mood}${round}-${id}: ${error instanceof Error ? error.message : String(error)}`));
    await new Promise(resolve => setTimeout(resolve, 8000));
    if (judged.length) rows.push({ round, mood, id: 'late', turn: 0, judged: judged.splice(0) });
    await writeFile(path.join(out, `mood-rows${option('tag')}.json`), JSON.stringify(rows, null, 1));
  }
  const mean = (list: number[]) => list.length ? Math.round(10 * list.reduce((a, b) => a + b, 0) / list.length) / 10 : null;
  for (const [label, test] of [['uneasy line', (r: Record<string, unknown>) => r.id !== 'plain' && r.turn === 1], ['settling line', (r: Record<string, unknown>) => r.id !== 'plain' && r.turn === 2], ['plain line', (r: Record<string, unknown>) => r.id === 'plain']] as const) {
    const mine = rows.filter(r => !r.error && test(r));
    console.log(label, mine.length, JSON.stringify(Object.fromEntries(CHANNELS.map(channel => [channel, mean(mine.map(r => (r.delta as Record<string, number>)[channel]!))]))));
  }
  for (const mood of MOODS) console.log(mood, 'reply chars', mean(rows.filter(r => r.mood === mood && r.id !== 'plain' && !r.error).map(r => [...String(r.reply)].length)), 'errors', rows.filter(r => r.mood === mood && r.error).length);
}

void main();
