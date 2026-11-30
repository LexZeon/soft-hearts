// soft hearts gem: what each agy process is told, and how (ported from the gem clone's scripts/gem-relay-agent.mjs, M3).
//
// agy has no system-prompt flag. The app's system prompt becomes a custom agent of agy's (`.agents/agents/<AGENT_NAME>.md`) written
// into the empty folder that agy process works in, and agy runs with `--agent <AGENT_NAME>`. Measured on the owner's machine
// (2026-11-26, second probe): the init event names this agent, the body is used as the system prompt, the per-turn input dropped from
// about 12k tokens to about 3.3k, and asked to read a file she answered in character without one tool step. agy's init still lists its
// ~60 global tool names, so the deny list and the tool cut (tool-rules.ts) stay.
//
// The two sentences below are this block's own (carried over word for word from the clone), not the app's prompts: CHAT_ONLY closes
// every agent file, and the picture note replaces pictures agy cannot take (its stream input is text only), so she says honestly that
// she cannot see them instead of guessing.
import type { ChatTurnInput } from '../contract';

/** The custom agent's name. A process whose init does not name it runs agy's default agent, which has tools and no persona. */
export const AGENT_NAME = 'companion';

/** Where the agent file goes, relative to the folder agy works in. */
export const AGENT_FILE_PARTS: readonly string[] = Object.freeze(['.agents', 'agents', `${AGENT_NAME}.md`]);

/** The frontmatter, exactly as measured: no tools, the main agent, never a subagent, commands off. Nothing from the app goes in here. */
export const AGENT_FRONTMATTER: readonly string[] = Object.freeze([
  `name: ${AGENT_NAME}`,
  'description: A desktop companion character who only talks. Never used for coding tasks.',
  'tools: []',
  'mainAgent: true',
  'subagent: false',
  'commandExecutionPolicy: off',
]);

/** Said after the app's system prompt, in every agent file. */
export const CHAT_ONLY = '你在这里只负责说话：不要使用任何工具，不要读写文件、运行命令、上网、搜索、生成图片或安排任务，这些在这里都被禁止。不要提到 Antigravity、Gemini 命令行、工作文件夹或编程助手。';

const MAX_LINE_CHARS = 2_000;

/** Splits a line longer than `max` at a sentence end or a space near the limit, never inside a surrogate pair. */
export function wrapLine(line: string, max = MAX_LINE_CHARS): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > max) {
    let cut = -1;
    for (let i = max; i > max / 2; i--) if (/[。！？!?；;…\s.]/.test(rest[i - 1])) { cut = i; break; }
    if (cut < 0) cut = max;
    const code = rest.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) cut--;
    out.push(rest.slice(0, cut).replace(/\s+$/, ''));
    rest = rest.slice(cut).replace(/^[ \t]+/, '');
  }
  out.push(rest);
  return out;
}

/**
 * The app's system prompt as the agent file's body: its words as given. Only what could break the file is touched: a byte-order mark
 * and control characters go, line ends become \n, a line that starts with `---` or `...` gets one leading space (no YAML parser can take
 * it for the end of the frontmatter), and very long lines are broken at a sentence end.
 */
export function agentBody(systemPrompt: string): string {
  const text = String(systemPrompt ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029]/g, '');
  return text.split('\n').flatMap(line => wrapLine(line)).map(line => (/^(?:---|\.\.\.)/.test(line) ? ` ${line}` : line)).join('\n')
    .replace(/^\n+/, '').replace(/\s+$/, '');
}

/** The whole agent file (UTF-8, no BOM). */
export function agentDefinition(systemPrompt: string): string {
  const body = agentBody(systemPrompt);
  return ['---', ...AGENT_FRONTMATTER, '---', '# System Prompt', ...(body ? [body, ''] : []), CHAT_ONLY, ''].join('\n');
}

/** The picture note (pictures are counted, never forwarded). */
export function pictureNote(count: number): string {
  return `（这一轮附带了 ${count} 张图片，但这一版的你看不到图片内容。提到它时就如实说你看不到，不要猜图里有什么。This turn came with ${count} image(s) you cannot see in this version; if it matters, say honestly that you cannot see it.）`;
}

/** The text one turn sends: the preface (when there is one), the words, and the picture note instead of any pictures. */
export function turnText(input: ChatTurnInput): string {
  const images = Array.isArray(input.images) ? input.images.length : 0;
  const text = [input.preface ?? '', input.text ?? ''].filter(part => part.length > 0).join('\n\n');
  return images ? `${text}\n\n${pictureNote(images)}` : text;
}
