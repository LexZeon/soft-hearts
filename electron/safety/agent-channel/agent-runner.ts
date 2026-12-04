// I-246 shared pieces (item 2): the runner the channel's look uses for the channel slot's agent, whichever it is. A program file is run
// directly without a shell, exactly as before (claude-code-link.ts spawnClaudeRunner). A Windows `.cmd` / `.bat` (how npm installs a
// command-line agent) cannot be started without cmd.exe, so it goes through `cmd.exe /d /s /c` with every argument checked against a
// short list of plain characters first: anything cmd.exe would read as an operator or a variable (quotes, %, ^, &, |, <, >, !, a line
// break) is refused before anything starts, and the program path may hold none of those either. Only the look's fixed arguments ever
// reach it (an InstalledClient's listArgs, `--version`); nothing from a conversation does.
import { spawn } from 'node:child_process';
import { spawnClaudeRunner, type ClaudeCodeRunner } from './claude-code-link';
// I-246 deep: the checked line itself lives with the agent programs (a block that keeps its agent program running starts it the same way).
import { commandShellLine, needsCommandShell, withProgramFolders } from '../../brain';

export { commandShellLine, needsCommandShell };

/** A runner for an agent program: direct for a program file, through checked cmd.exe for a script. */
export function agentRunner(program: string, env: NodeJS.ProcessEnv, gate?: () => Promise<{ release(): void }>,
  platform: NodeJS.Platform = process.platform): ClaudeCodeRunner {
  // I-272: on macOS and Linux a Dock or Finder start has a short PATH; the program's own folder and the usual ones are added (Windows: unchanged).
  if (!needsCommandShell(program, platform)) return spawnClaudeRunner(program, withProgramFolders(env, program, { platform }), [], undefined, gate);
  const runOne: ClaudeCodeRunner = (args, timeoutMs) => new Promise(resolve => {
    const line = commandShellLine(program, args);
    if (line === null) { resolve({ code: null, stdout: '', stderr: '', error: '这个程序要经 cmd.exe 启动，参数里有不能交给它的字符，没有启动。' }); return; }
    let stdout = '', stderr = '', done = false;
    const finish = (run: Awaited<ReturnType<ClaudeCodeRunner>>) => { if (done) return; done = true; clearTimeout(timer); resolve(run); };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(env.ComSpec || process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line],
        { env, shell: false, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) { finish({ code: null, stdout: '', stderr: '', error: (error as Error).message }); return; }
    const timer = setTimeout(() => { try { child.kill(); } catch { /* Gone. */ } finish({ code: null, stdout, stderr, error: '没有在时限内结束' }); }, timeoutMs);
    child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => { if (stdout.length < 65_536) stdout += chunk; });
    child.stderr?.on('data', (chunk: string) => { if (stderr.length < 65_536) stderr += chunk; });
    child.on('error', error => finish({ code: null, stdout, stderr, error: error.message }));
    child.on('close', code => finish({ code, stdout, stderr }));
  });
  if (!gate) return runOne;
  return async (args, timeoutMs) => {
    let pass: { release(): void };
    try { pass = await gate(); }
    catch (error) { return { code: null, stdout: '', stderr: '', error: error instanceof Error ? error.message.slice(0, 300) : '没有启动' }; }
    try { return await runOne(args, timeoutMs); } finally { pass.release(); }
  };
}
