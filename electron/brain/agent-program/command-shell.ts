// I-246 shared pieces (item 2), moved here for deep: how a Windows script agent (a `.cmd` / `.bat`: how npm installs a command-line
// agent, and how DeepSeek Harness installs `dsh`) is started without a shell of its own: through `cmd.exe /d /s /c` with every argument
// checked against a short list of plain characters first. Anything cmd.exe would read as an operator or a variable (quotes, %, ^, &, |,
// <, >, !, a line break) is refused before anything starts, and the program path may hold none of those either. Used by the channel's
// look (electron/safety/agent-channel/agent-runner.ts) and by a block that keeps its agent running (chat-slot/deepseek-harness/resident.ts).

const PLAIN_ARGUMENT = /^[A-Za-z0-9._:/\\=@+,-]{1,200}$/;
const UNSAFE_IN_PATH = /["%^&|<>!\r\n]/;

/** Whether `program` is a script cmd.exe must start (Windows only). */
export function needsCommandShell(program: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' && /\.(?:cmd|bat)$/i.test(program);
}

/** The one cmd.exe line for a script and its arguments, or null when any of them is not plain enough to hand to cmd.exe. */
export function commandShellLine(program: string, args: readonly string[]): string | null {
  if (!program || UNSAFE_IN_PATH.test(program)) return null;
  if (!args.every(arg => PLAIN_ARGUMENT.test(arg))) return null;
  return `""${program}"${args.map(arg => ` ${arg}`).join('')}"`;
}
