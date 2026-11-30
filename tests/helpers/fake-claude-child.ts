// I-246 step 2: scripts/lib/fake-claude.mjs (the smoke's stand-in for Claude Code's stream-json chat) as a child process object the
// app's Claude Code code can drive through its spawn seam (ClaudeProcessOptions.spawn, or the launch hook), without a real process.
// Its waits of a second or more (a held turn, the slow scene) run on a clock the test releases; shorter ones (the reply's gap) are real.
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createFakeClaude, FAKE_CLAUDE_HOLD, FAKE_CLAUDE_SCENE } from '../../scripts/lib/fake-claude.mjs';
import type { ClaudeChild } from '../../electron/brain/claude-launch';

export interface FakeClaudeChildren {
  spawn: (file: string, args: readonly string[]) => ClaudeChild;
  /** The program each start asked for, in order. */
  files: string[];
  /** Runs the long waits (held turns expire, the slow scene answers). */
  release(): void;
}

/** The current-user text of a turn that makes the fake act out `scene` ('reply': its usual two-piece answer; 'silent': a held turn). */
export function fakeClaudeText(scene: string): string {
  const user = scene === 'reply' ? '你好' : scene === 'silent' ? FAKE_CLAUDE_HOLD : FAKE_CLAUDE_SCENE + scene;
  return `本轮私有上下文\n<conversation-data>\n${JSON.stringify({ currentUser: user, history: [] })}\n</conversation-data>`;
}

export function fakeClaudeChildren(): FakeClaudeChildren {
  const long = new Set<{ callback: () => void }>();
  const timers = {
    set: (callback: () => void, ms: number): unknown => {
      if (ms < 1000) return setTimeout(callback, ms);
      const timer = { callback }; long.add(timer); return timer;
    },
    clear: (handle: unknown) => { if (handle && long.has(handle as { callback: () => void })) long.delete(handle as { callback: () => void }); else clearTimeout(handle as ReturnType<typeof setTimeout>); },
  };
  const files: string[] = [];
  const spawn = (file: string, args: readonly string[]): ClaudeChild => {
    files.push(file);
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill(): boolean };
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    let closed = false, buffer = '';
    const fake = createFakeClaude({ args: [...args], output: (event: unknown) => { if (!closed) child.stdout.write(JSON.stringify(event) + '\n'); }, log: () => {}, timers, gapMs: 5 });
    child.stdin.setEncoding('utf8');
    child.stdin.on('data', (chunk: string) => {
      buffer += chunk;
      let at: number;
      while ((at = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); fake.line(line); }
    });
    // Like a real process: 'close' comes after everything it printed was read.
    const exit = (code: number | null) => {
      if (closed) return;
      closed = true;
      fake.close();
      child.stdout.once('end', () => setImmediate(() => child.emit('close', code)));
      child.stdout.end(); child.stderr.end();
      child.stdout.resume();
    };
    // stdin ended (a one-shot call): it finishes the reply it is giving, then exits.
    child.stdin.on('end', () => {
      if (buffer.trim()) fake.line(buffer);
      buffer = '';
      fake.close();
      const done = () => { if (fake.busy) setTimeout(done, 2); else exit(0); };
      done();
    });
    child.kill = () => { const was = !closed; exit(null); return was; };
    return child as unknown as ClaudeChild;
  };
  return { spawn, files, release: () => { for (const timer of [...long]) { long.delete(timer); timer.callback(); } } };
}
