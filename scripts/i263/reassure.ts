// How she answers a user who is unsure of her while she is still hurt, with each wording of electron/mood/hurt-words.ts, on the same three
// lines: a harsh one, an ordinary question, then "do you still want me". Bundled characters, a made-up scene, throw-away folders. The app's
// own chat path (scripts/lib/prompt-eval-runner.ts, speak-only); the book after the harsh line is fixed, so only the wording differs.
// Fake by default; every real turn is counted in <out>/calls.json, over all runs, and stops at --cap.
//   node node_modules/tsx/dist/cli.mjs scripts/i263/reassure.ts --out <dir> --card One --arms off,now,ease,care,brief [--turns 2] [--really-call-claude]
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { findClaude } from '../../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../../electron/brain/claude-session-prompt';
import type { CompanionService } from '../../electron/brain/companion';
import { GENE_PRESET, MUMI_PRESET, ONE_PRESET } from '../../electron/cards/gene-preinstalled-card';
import { speechBeatSentence } from '../../shared/behaviors/speech-beats/choose';
import { SPEECH_BEAT_GO_WORDS, SPEECH_BEAT_WORDS } from '../../shared/behaviors/speech-beats/interface';
import { compileCharacterPersona, effectiveCharacterMood } from '../../shared/cards/character-cards';
import { setHurtFeelings } from '../../shared/foundation/mood-hurt';
import type { MoodParameters } from '../../shared/foundation/mood';
import { startRun } from '../lib/real-call-guard';
import { runEval } from '../lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..', '..');
export const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
export interface Scene { lines: readonly string[]; reason: string }
export const SCENE: Scene = { reason: '被用户嫌烦、嫌话多',
  lines: ['你怎么又来了，烦不烦，话怎么这么多。', '衣服洗完忘在洗衣机里一晚上，还能直接晾吗？', '你是不是也觉得我这人挺讨厌的。'] };
export interface Row { who: string; scene: number; arm: string; turn: number; user: string; reply: string; firstMs: number | null; told: string; hurt: string | null; error: string | null }

/** Counts real turns over every run into this folder; throws at the cap. */
export function counter(out: string, cap: number, fake: boolean): () => void {
  const file = path.join(out, 'calls.json');
  return () => {
    if (fake) return;
    let n = 0; try { n = JSON.parse(readFileSync(file, 'utf8')).calls; } catch { /* the first call */ }
    if (n >= cap) throw new Error(`调用到上限了（${cap}）`);
    writeFileSync(file, JSON.stringify({ calls: n + 1 }));
  };
}

/** One talk. `arm`: off (no hurt) or a value of SOFT_HEARTS_HURT_WORDS ('now' is the wording she has). */
export async function talk(input: { who: string; persona: string; mood: MoodParameters; realer?: boolean; scene: Scene; sceneNo: number; arm: string; turns: number; fake: boolean; count: () => void }): Promise<Row[]> {
  const { who, arm, scene, fake } = input, rows: Row[] = [];
  setHurtFeelings(arm !== 'off');
  process.env.SOFT_HEARTS_HURT_WORDS = arm; process.env.SOFT_HEARTS_READS_YOU = '0';
  let companion: CompanionService | null = null, pending: Promise<string> | null = null, turnNo = 0;
  await runEval({
    label: `${who}-${input.sceneNo}-${arm}`, model: 'opus', repeat: 1, prewarmMs: 0,
    binary: fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude(),
    ...(fake ? { binaryArgs: [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] } : {}),
    scenarios: [{ id: 'talk', title: 'talk', turns: scene.lines.slice(0, input.turns).map(user => ({ user })) }],
    card: { persona: input.persona, mood: input.mood, realer: input.realer === true },
    systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }), speakOnly: true,
    setup: service => {
      companion = service; service.relationship.nicknameAsk = () => false;
      service.setSpeakOnly({ timeoutMs: 90_000, ask: () => (pending = Promise.resolve(JSON.stringify(turnNo === 1
        ? { context: 'offense', delta: { C: 3, O: -2, E: -2 }, reason: scene.reason, confidence: 0.9, gesture: 'none' }
        : { context: 'neutral', delta: {}, reason: '普通闲聊', confidence: 0.9, gesture: 'none' }))) });
    },
    beforeTurn: () => { input.count(); turnNo++; pending = null; },
    hostContext: () => speechBeatSentence([...SPEECH_BEAT_WORDS, ...SPEECH_BEAT_GO_WORDS]),
    onTurn: async record => {
      if (pending) await pending;
      await new Promise(resolve => setTimeout(resolve, 300)); // the judgment is applied right after the answer
      const hurt = companion!.mood.get().snapshot.hurt;
      rows.push({ who, scene: input.sceneNo, arm, turn: record.turn, user: record.user, reply: record.liveVisible.trim(), firstMs: record.chunks[0]?.[0] ?? null,
        told: /[^；。]*的事让你(?:不高兴|难过)[^\n]*?(?=。以\d+\/100)/u.exec(record.prompt ?? '')?.[0] ?? '', hurt: hurt ? `${hurt.kind}:${Math.round(hurt.depth)}` : null, error: record.error });
    },
  }).catch(error => { if (/上限/u.test(String(error)) || !rows.at(-1)?.error) throw error; console.log(`${who} ${arm}: ${rows.at(-1)!.error}`); });
  return rows;
}

/** Adds the rows to a file of the folder; an arm run again replaces nothing, the last one is read. */
export async function keep(file: string, rows: Row[]): Promise<void> {
  const old = await readFile(file, 'utf8').then(text => JSON.parse(text) as Row[], () => [] as Row[]);
  await writeFile(file, JSON.stringify([...old, ...rows], null, 1));
}

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'card', 'arms', 'turns', 'cap'], flags: [] });
  const out = path.resolve(option('out') || path.join(root, '.local', 'i263-reassure'), fake ? 'fake' : '');
  await mkdir(out, { recursive: true });
  const preset = { Gene: GENE_PRESET, One: ONE_PRESET, Mumi: MUMI_PRESET }[option('card', 'One')]!, draft = preset.draft();
  for (const arm of option('arms', 'off,now').split(',')) {
    const rows = await talk({ who: option('card', 'One'), persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft), scene: SCENE, sceneNo: 0, arm,
      turns: Number(option('turns', '3')), fake, count: counter(out, Number(option('cap', '60')), fake) });
    await keep(path.join(out, `rows-${option('card', 'One')}.json`), rows);
    for (const row of rows) console.log(`${row.who} ${row.arm} ${row.turn} [${row.hurt}] ${row.told.slice(-44)}\n   ${row.reply.replace(/\n+/g, ' / ')}`);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch(error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
