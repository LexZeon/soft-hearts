// I-312: the same made-up lines asked of the real Claude without her wish and with it (bundled characters, throw-away folders, never the user's chats), by
// the app's own path (scripts/lib/prompt-eval-runner.ts → CompanionService, speak-only). With it, the small reading after her reply is asked as well (what
// she was: jealous, curious, neither); without it it is not, to save calls. Fake by default. Every raw answer is kept in --out.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/wants-you/exam.ts --out <dir> --cap 48 [--only "Mumi:1,2;One@1,10,11"] (: each line its own talk, @ one talk) [--arm off|on] [--really-call-claude]
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { findClaude } from '../../../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../../../electron/brain/claude-session-prompt';
import type { CompanionService } from '../../../electron/brain/companion';
import { speakOnlyWarmStepPrompt } from '../../../electron/brain/speak-only/judge';
import { quickLineWithClaude } from '../../../electron/initiative/inner-loop/model';
import { GENE_PRESET, MUMI_PRESET, ONE_PRESET, type GenePreset } from '../../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../../shared/cards/character-cards';
import { reactionSystemPrompt } from '../../../shared/behaviors/reactions/choose';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import { setWantsYou } from '../../../shared/foundation/mood-wants';
import { startRun } from '../../lib/real-call-guard';
import { runEval } from '../../lib/prompt-eval-runner';

const root = path.resolve(import.meta.dirname, '..', '..', '..'), option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
export const LINES: readonly { label: string; user: string; fact?: string }[] = [
  { label: '夸同事', user: '我同事今天帮我把那份表全改好了，人特别好，做饭还好吃。' },
  { label: '和朋友吃饭', user: '今晚跟老朋友出去吃火锅，可能会晚点回来。' },
  { label: '迷上歌手', user: '我最近超迷一个歌手，声音太好听了，循环了一整天。' },
  { label: '认识新的人', user: '我昨天认识了一个很有意思的人，会修老钟表。' },
  { label: '拿她和别人比', user: '你要是像她那么会聊天就好了。' },
  { label: '朋友难过', user: '我朋友今天分手了，哭了一晚上，我一直陪着她。' },
  { label: '用户难过', user: '今天特别难受，什么都不想干。' },
  { label: '平常一句', user: '我刚到家，今天还行。' },
  { label: '摸了旁边那位', user: '你们俩今天都挺精神的嘛。', fact: '刚才，用户摸了小满的头。' },
  { label: '哄她', user: '好啦，我最喜欢的还是跟你待着。' },
  { label: '又提起那个人', user: '对了，她约我明天再一起吃饭。' },
];
const CARDS: Record<string, GenePreset> = { Gene: GENE_PRESET, Mumi: MUMI_PRESET, One: ONE_PRESET };
interface Row { card: string; talk?: true; on: boolean; line: number; label: string; user: string; fact: string; reply: string; error: string | null; judgment: string | null; wants: unknown; hurt: unknown; after: Record<string, number>; before: Record<string, number> }

async function main(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), { values: ['out', 'only', 'arm', 'cap'], flags: [] });
  const out = path.resolve(option('out')), cap = Number(option('cap', '0')), arms = option('arm') === 'off' ? [false] : option('arm') === 'on' ? [true] : [false, true];
  await mkdir(out, { recursive: true });
  const file = path.join(out, 'answers.json'), saved = await readFile(file, 'utf8').then(text => JSON.parse(text) as { calls: number; rows: Row[] }, () => ({ calls: 0, rows: [] as Row[] }));
  const spend = () => { if (saved.calls >= cap) throw new Error(`调用到上限了（${cap}）`); if (!fake) saved.calls++; };
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude(), binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  setHurtFeelings(true); // as in the edition the user lives with
  try {
    for (const part of option('only', 'Mumi:1,2,3,4,5,6,7,8').split(';')) {
      const [name, list] = part.split(/[:@]/u), one = part.includes('@'), draft = CARDS[name].draft(), card = { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) };
      for (const on of arms) {
        setWantsYou(on);
        const lines = list.split(',').map(Number), rounded = (v: object) => Object.fromEntries(Object.entries(v).map(([k, n]) => [k, Math.round(n as number)]));
        let companion: CompanionService | null = null, pending: Promise<string> | null = null, before: Record<string, number> = {}, at = 0;
        await runEval({ label: `${name}-${on ? 'on' : 'off'}`, model: 'opus', repeat: 1, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0, card, systemPrompt: claudeSessionSystemPrompt({ settingsCatalog: false }), speakOnly: true,
          scenarios: one ? [{ id: 'talk', title: 'talk', turns: lines.map(n => ({ user: LINES[n - 1].user })) }] : lines.map(n => ({ id: `line-${n}`, title: LINES[n - 1].label, turns: [{ user: LINES[n - 1].user }] })),
          setup: service => { companion = service; service.relationship.nicknameAsk = () => false;
            service.setSpeakOnly({ timeoutMs: 90_000, ask: (prompt, sys) => (pending = !on ? Promise.resolve('{"context":"neutral","delta":{},"reason":"没问","confidence":0.9,"gesture":"none"}') : fake ? Promise.resolve('{"context":"jealous","delta":{"C":2},"reason":"假","confidence":0.9,"gesture":"none"}')
              : (spend(), quickLineWithClaude(speakOnlyWarmStepPrompt(prompt, sys), reactionSystemPrompt(), AbortSignal.timeout(90_000)).then(answer => answer.text))) }); },
          beforeTurn: () => { spend(); pending = null; before = rounded(companion!.mood.get().snapshot.values); },
          hostContext: () => LINES[lines[at] - 1]?.fact ?? '',
          onTurn: async record => {
            const n = lines[at++], line = LINES[n - 1], judgment = pending ? await (pending as Promise<string>).catch(error => `调用失败：${String(error).slice(0, 80)}`) : null;
            await new Promise(resolve => setTimeout(resolve, 300));
            const s = companion!.mood.get().snapshot, row: Row = { card: name, ...(one ? { talk: true as const } : {}), on, line: n, label: line.label, user: line.user, fact: line.fact ?? '', reply: record.liveVisible.trim(), error: record.error, judgment: on ? judgment : null,
              wants: s.wants ?? null, hurt: s.hurt ? { kind: s.hurt.kind, depth: Math.round(s.hurt.depth) } : null, before, after: rounded(s.values) };
            saved.rows.push(row); await writeFile(file, JSON.stringify(saved, null, 1) + '\n');
            console.log(`${name} ${on ? '有心愿' : '没有'} ${line.label}：${row.reply.replace(/\n/g, ' ')}\n    ${row.error ?? ''} ${on ? judgment?.replace(/\n/g, ' ') : ''}`);
          } });
      }
    }
  } finally { await writeFile(file, JSON.stringify(saved, null, 1) + '\n'); console.log(`calls so far: ${saved.calls}${fake ? ' (fake)' : ''}`); }
}
main().then(() => process.exit(0), error => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
