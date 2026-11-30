// soft hearts gem (11-28): her chat is not left in the user's own agy history.
//
// agy saves every session it runs as a conversation of the user's own (`agy conversations list`: the title is the start of the first
// message, so her persona; the body is the whole chat; 0.4 to 0.9 MB each), and it has no switch to not save one (checked 11-28: agy
// 1.5.18 --help, `conversations --help`, the headless, reference and settings pages). Deleting her chat in the app never reached it.
// So the block deletes, with agy's own command, exactly the conversations its own agy processes made, and nothing else:
//   - which ones: the ids agy itself reports to the process that made them: `conversation_id` on its stream-json events (init carries
//     it), and the "Created conversation <id>" lines of the log agy writes for that process (--log-file, a file of ours beside the session
//     folder: it also covers a process ended between making its conversation and printing init). Never a guess from the list: the list
//     has no folder or owner column, so an "(untitled)" there cannot be told apart from one of the user's own.
//   - when: after the process that made it has ended (the resident agy when it is replaced, stopped, idle, or the app quits; every small
//     call at its end). A process still running is never touched.
//   - a note first: each id is written down (a marker file in the workspace base, which only the current user can write) the moment it is
//     known, so a quit or a crash before the deletion leaves the note, and the next start finishes it (sweep: markers of app processes
//     that no longer run). The logs of such processes are read for their ids before they are swept.
//   - a preview first: `agy conversations clean --dry-run <id>` must name that one id and nothing else, then `clean --yes <id>`, one id per
//     command, never a filter (--older-than, --min-size, --keep-recent) and never without an id (that would match every conversation).
//   - what cannot be done is said, not guessed: a preview that names anything else is not deleted ("unsure"); a deletion that keeps
//     failing is given up after MAX_ATTEMPTS tries spread over time ("left"); a process whose log could not be read and that reported no
//     id may have left one ("unsure"). Each tells the user once per run on the chat page (AGY_HISTORY_NOTICE) and writes one closed-word
//     journal row (../../agent-history.ts). Never a title or a word of the chat.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ClaudeChild, ClaudeLaunch } from '../../claude-launch';
import { reportAgentHistory, type AgentHistoryOutcome } from '../../agent-history';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_ANYWHERE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** A marker: `forget-<app pid>-<conversation id>`; its body is the number of failed tries so far. */
const MARKER = /^forget-(\d+)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
/** agy's log for one process: `log-<app pid>-<random>.log`, beside the session folders (workspace.ts sweeps it like them). */
export const AGY_LOG_FILE = /^log-(\d+)-[\w]+\.log$/;
export const MAX_ATTEMPTS = 3;
/** A failed deletion is tried again no sooner than this (so a few seconds of a busy or updating agy do not use up the tries). */
export const RETRY_AFTER_MS = 10 * 60_000;

export const AGY_HISTORY_NOTICE = '你的 agy 会话历史里可能还留着她的聊天（软件没能删掉，或认不准是不是她的）。想清掉的话，可以在终端里用 agy conversations list 看，用 agy conversations clean 加编号删。';

export const isConversationId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** The conversation id one line of agy's stream-json names (top level, or inside its step_update / result), or null. Untrusted data. */
export function conversationIdOf(line: string): string | null {
  if (!line.includes('conversation_id')) return null;
  let event: unknown;
  try { event = JSON.parse(line); } catch { return null; }
  if (!event || typeof event !== 'object') return null;
  const value = event as Record<string, unknown>;
  if (isConversationId(value.conversation_id)) return value.conversation_id;
  const inner = typeof value.event === 'string' ? value[value.event] : undefined;
  const nested = inner && typeof inner === 'object' ? (inner as Record<string, unknown>).conversation_id : undefined;
  return isConversationId(nested) ? nested : null;
}

/** The ids agy's own log says it created ("Created conversation <id>"). */
export function createdIdsIn(log: string): string[] {
  return [...new Set([...String(log ?? '').matchAll(/Created conversation ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/g)].map(match => match[1]))];
}

/** The preview for one id. Throws for anything that is not one id: agy would read "no id" as every conversation. */
export function previewArguments(id: string): string[] {
  if (!isConversationId(id)) throw new Error('one conversation id is required');
  return ['conversations', 'clean', '--dry-run', id];
}

/** The deletion of one id, after its preview. Throws for anything that is not one id. */
export function cleanArguments(id: string): string[] {
  if (!isConversationId(id)) throw new Error('one conversation id is required');
  return ['conversations', 'clean', '--yes', id];
}

export interface AgyCommandResult { readonly code: number; readonly stdout: string; readonly stderr: string }
export type AgyCommand = (args: readonly string[]) => Promise<AgyCommandResult>;

const notFound = (id: string, result: AgyCommandResult) => result.code !== 0 && `${result.stdout}\n${result.stderr}`.includes(`conversation "${id}" not found`);
const namesOnly = (id: string, text: string) => { const ids = new Set(text.match(UUID_ANYWHERE) ?? []); return ids.size === 1 && ids.has(id); };

/**
 * What the preview says: 'one' (it matched exactly this conversation and names no other), 'gone' (agy has no such conversation),
 * 'failed' (the command did not work: tried again later), 'odd' (it worked but says something else: never deleted).
 */
export function readPreview(id: string, result: AgyCommandResult): 'one' | 'gone' | 'failed' | 'odd' {
  if (notFound(id, result)) return 'gone';
  if (result.code !== 0) return 'failed';
  return /Matched 1 conversation\(s\)/.test(result.stdout) && /Dry run only/.test(result.stdout) && namesOnly(id, result.stdout) ? 'one' : 'odd';
}

/** What the deletion says: 'deleted', 'gone', or 'failed'. */
export function readClean(id: string, result: AgyCommandResult): 'deleted' | 'gone' | 'failed' {
  if (notFound(id, result)) return 'gone';
  return result.code === 0 && /Deleted 1 conversation\(s\)/.test(result.stdout) && namesOnly(id, result.stdout) ? 'deleted' : 'failed';
}

/** agy run from the brain's launch worker (never on the main thread), at most `timeoutMs`; stdout and stderr kept (64 KB each). */
export function agyCommand(launch: ClaudeLaunch, command: readonly string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs = 30_000): AgyCommand {
  const [file, ...prefix] = command;
  return args => new Promise(resolve => {
    let stdout = '', stderr = '', done = false;
    const settle = (code: number) => { if (!done) { done = true; clearTimeout(timer); resolve({ code, stdout, stderr }); } };
    let child: ClaudeChild;
    try { child = launch(file, [...prefix, ...args], { cwd, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env }); }
    catch { resolve({ code: 1, stdout: '', stderr: 'could not start' }); return; }
    const timer = setTimeout(() => { try { if (child.terminate) child.terminate(); else child.kill(); } catch { /* gone */ } settle(1); }, timeoutMs);
    timer.unref?.();
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout = (stdout + chunk).slice(-65_536); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-65_536); });
    child.stdin.on('error', () => {});
    try { child.stdin.end(); } catch { /* closed */ }
    child.once('error', () => settle(1));
    child.once('close', code => settle(typeof code === 'number' ? code : 1));
  });
}

// ---------------------------------------------------------------- telling the user (once per run) and the journal

let noticeOwed = false, noticed = false;

/** One conversation was given up ('left') or could not be told apart ('unsure'): the chat page's notice is owed once, one journal row. */
export function reportAgyHistory(outcome: AgentHistoryOutcome): void {
  if (!noticed) { noticed = true; noticeOwed = true; }
  reportAgentHistory({ agent: 'antigravity', outcome });
}

/** The notice is owed (true once per run); her next chat turn that takes it shows it (engine.ts). */
export function takeAgyHistoryNotice(): boolean { const owed = noticeOwed; noticeOwed = false; return owed; }

/** Test seam: a fresh run. */
export function resetAgyHistoryNotice(): void { noticeOwed = false; noticed = false; }

// ---------------------------------------------------------------- the keeper

const processAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as { code?: string })?.code === 'EPERM'; } };

export interface AgyHistoryOptions {
  /** The workspace base (made private to the current user before any agy starts: workspace.ts). */
  readonly base: string;
  readonly run: AgyCommand;
  readonly pid?: number;
  readonly isAlive?: (pid: number) => boolean;
  readonly now?: () => number;
  readonly report?: (outcome: AgentHistoryOutcome) => void;
  readonly log?: (line: string) => void;
}

/** The block's record of the agy conversations it made, and their deletion. One per workspace base. */
export class AgyHistory {
  private readonly live = new Map<string, number>();
  private readonly lastTry = new Map<string, number>();
  private chain: Promise<void> = Promise.resolve();
  private readonly pid: number;

  constructor(private readonly options: AgyHistoryOptions) { this.pid = options.pid ?? process.pid; }

  private marker(id: string, pid = this.pid): string { return path.join(this.options.base, `forget-${pid}-${id}`); }

  /** agy said this id belongs to a process of ours that is still running: noted on disk now, deleted after that process ends. */
  remember(id: string): void {
    if (!isConversationId(id)) return;
    this.live.set(id, (this.live.get(id) ?? 0) + 1);
    this.note(id, this.pid);
  }

  /**
   * A process of ours ended: `ids` are every id it reported or its log named; `unsure` when it may have made one we could not learn (its
   * log could not be read and it reported none). Then the deletion runs (in the background, one at a time).
   */
  ended(ids: readonly string[], unsure: boolean): Promise<void> {
    for (const id of ids) {
      if (!isConversationId(id)) continue;
      this.note(id, this.pid);
      const left = (this.live.get(id) ?? 1) - 1;
      if (left > 0) this.live.set(id, left); else this.live.delete(id);
    }
    if (unsure) this.tell('unsure', 'a process ended without an id and its log could not be read');
    return this.flush();
  }

  /** Before the workspace sweep: the logs of app processes that no longer run, read for the ids they made (noted for deletion). */
  harvest(): number {
    let found = 0;
    for (const name of this.entries()) {
      const match = AGY_LOG_FILE.exec(name);
      if (!match) continue;
      const pid = Number(match[1]);
      if (pid === this.pid || (this.options.isAlive ?? processAlive)(pid)) continue;
      let text = '';
      try { text = readFileSync(path.join(this.options.base, name), 'utf8'); } catch { continue; }
      for (const id of createdIdsIn(text)) { this.note(id, pid); found++; }
    }
    return found;
  }

  /** Deletes every noted conversation whose process has ended (ours, or a former run's). One pass at a time. */
  flush(): Promise<void> {
    const next = this.chain.then(() => this.pass(), () => this.pass());
    this.chain = next.catch(() => {});
    return this.chain;
  }

  private entries(): string[] { try { return readdirSync(this.options.base); } catch { return []; } }

  private note(id: string, pid: number): void {
    const file = this.marker(id, pid);
    try { mkdirSync(this.options.base, { recursive: true }); writeFileSync(file, '0', { flag: 'wx' }); } catch { /* there already, or the folder is gone */ }
  }

  private async pass(): Promise<void> {
    const now = (this.options.now ?? Date.now)();
    for (const name of this.entries()) {
      const match = MARKER.exec(name);
      if (!match) continue;
      const pid = Number(match[1]), id = match[2];
      if (pid === this.pid ? this.live.has(id) : (this.options.isAlive ?? processAlive)(pid)) continue; // still running: never touched
      const last = this.lastTry.get(id);
      if (last !== undefined && now - last < RETRY_AFTER_MS) continue;
      await this.forget(id, path.join(this.options.base, name), now);
    }
  }

  private async forget(id: string, file: string, now: number): Promise<void> {
    const preview = readPreview(id, await this.options.run(previewArguments(id)));
    if (preview === 'gone') { this.drop(file, id); return; }
    if (preview === 'odd') { this.drop(file, id); this.tell('unsure', 'the preview named something else; not deleted'); return; }
    if (preview === 'one') {
      const outcome = readClean(id, await this.options.run(cleanArguments(id)));
      if (outcome !== 'failed') { this.drop(file, id); this.options.log?.(`agy history: ${outcome === 'deleted' ? 'deleted' : 'already gone'}: one conversation of ours`); return; }
    }
    this.lastTry.set(id, now);
    let tries = 0;
    try { tries = Number(readFileSync(file, 'utf8')) || 0; } catch { /* reset */ }
    tries++;
    if (tries >= MAX_ATTEMPTS) { this.drop(file, id); this.tell('left', `deleting one conversation of ours failed ${tries} times; given up`); return; }
    try { writeFileSync(file, String(tries)); } catch { /* the next pass counts from 0 */ }
  }

  private drop(file: string, id: string): void { this.lastTry.delete(id); try { rmSync(file, { force: true }); } catch { /* the next pass sees it again */ } }

  private tell(outcome: AgentHistoryOutcome, why: string): void {
    this.options.log?.(`agy history: ${outcome}: ${why}`);
    try { (this.options.report ?? reportAgyHistory)(outcome); } catch { /* Telling never changes the chat. */ }
  }
}
