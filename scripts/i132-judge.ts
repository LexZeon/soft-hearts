// I-132 mood write-back (docs/claude/2026-12-22-i132-reads-you.md): what the app's mood book (haiku) would write for each uneasy line and
// her reply, one at a time, as when the user is slower than the call. Reads the replies recorded by i132-mood; made-up text only.
//   --rows <mood-replies.json> --really-call-claude
import { readFile } from 'node:fs/promises';
import { quickLineWithClaude } from '../electron/initiative';
import { speakOnlyJudgeSystem, speakOnlyJudgePrompt } from '../electron/brain/speak-only/judge';

const USERS: Record<string, string> = { sorry: '对不起对不起，昨天说好陪你又没来，对不起', reassure: '你会不会觉得我很烦啊，天天跟你抱怨', plain: '中午吃了牛肉面，好香' };

async function main(): Promise<void> {
  const file = process.argv[process.argv.indexOf('--rows') + 1];
  if (!file || !process.argv.includes('--really-call-claude')) throw new Error('--rows <file> --really-call-claude');
  const rows = (JSON.parse(await readFile(file, 'utf8')) as { id: string; turn: number; reply: string; error: string | null }[])
    .filter(row => !row.error && row.turn === 1);
  for (const row of rows) {
    const prompt = speakOnlyJudgePrompt({ userText: USERS[row.id]!, reply: row.reply, moodNow: '', persona: '嘴上爱逗人、有点得意，心很软。' } as unknown as Parameters<typeof speakOnlyJudgePrompt>[0]);
    const answer = (await quickLineWithClaude(prompt, speakOnlyJudgeSystem(!process.argv.includes('--off')), AbortSignal.timeout(60_000))).text;
    console.log(row.id, /"delta":(\{[^}]*\})/u.exec(answer.replace(/\s+/gu, ''))?.[1] ?? '{}', /"context":"(\w+)"/u.exec(answer)?.[1] ?? '-', prompt.includes(row.reply.slice(0, 8)) ? '' : 'REPLY-MISSING');
  }
}
void main();
