// What stands right in front of her first reply (docs/claude/2026-12-24-scrap-at-the-root.md).
//
// Claude Code puts its own lines (working folder, operating system, model name, today's date) BEHIND the first message of a process, as the
// last thing before the reply; every later message has nothing behind it. So on a first turn the model continued Claude Code's lines
// instead of ours: 14 of 64 first replies began with a scrap of a plan, one of them nothing but the scrap; 0 of 20 later ones did (2026-12-23).
// "分 2026-12-23。", a whole reply in an acceptance run, reads as the end of that last line. No switch moves those lines (docs/claude/2026-12-22-envelope-words.md); they go to the first message a process gets.
//
// So the app gives a fresh process a first message of its own, and stops it in the same write: Claude Code hangs its lines on that one and
// asks the model nothing (stopped before the request goes out). One line written as the reply closes it, behind the opening marker like
// every reply of hers. Then the chat: its first message is now built like every other, with our last line right in front of her answer.
// Nothing of it is shown, stored or counted.
//
// It is OFF (CLAUDE_LEAD_ON). Measured on 2026-12-24 with the real Claude, first turns of one hour: with it 14 of 14 replies began with the
// marker (10 with these words, 4 with the character's opening in their place), but the first word came later (mean 7.2 s against 3.8 s
// without it, 4 calls; she thinks longer). Whether that is worth it is the user's to say; until then a scrap is caught where it always was (reply-again.ts).
//
// Claude Code updates by itself. When it no longer answers the lead as expected (no end, an end that is not the stop, a request that went
// out, the process gone), the rest of this run starts processes without it: the first turn is then what it was before.
import { FIXED_OPENING_MARKER } from '../../shared/brain/opening-marker';

/** The one switch. Off: every process is written exactly what it was. */
export const CLAUDE_LEAD_ON = false;

/** Fixed app text, the same for every process and character: facts only, nothing about how she speaks. */
export const CLAUDE_LEAD_MESSAGE = '（程序启动时自动写的一行，不是用户说的话。角色设定和聊天从下一条消息开始。）';
export const CLAUDE_LEAD_ANSWER = `${FIXED_OPENING_MARKER}（聊天从下一条消息开始。）`;
const LEAD_STOP = 'soft-hearts-lead';

/** The message and its stop: one write, so the stop is read before the request goes out. */
export const CLAUDE_LEAD_LINES = JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: CLAUDE_LEAD_MESSAGE }] } }) + '\n'
  + JSON.stringify({ type: 'control_request', request_id: LEAD_STOP, request: { subtype: 'interrupt' } }) + '\n';
export const CLAUDE_LEAD_CLOSE = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: CLAUDE_LEAD_ANSWER }] },
  parent_tool_use_id: null, session_id: '' }) + '\n';

/** How long the lead may take once the process has said its first line. Measured: some 30 ms. */
export const CLAUDE_LEAD_LIMIT_MS = 5_000;

/** Why this run stopped using it. */
export type ClaudeLeadOff = 'no-end' | 'odd-end' | 'asked' | 'gone';
let off: ClaudeLeadOff | null = null;
export const claudeLeadOff = (): ClaudeLeadOff | null => off;
/** Test seam. */
export function resetClaudeLead(): void { off = null; }

function turnOff(why: ClaudeLeadOff): void {
  if (off) return;
  off = why;
  try { console.info('[soft hearts] first-message lead off for this run:', why); } catch { /* Best effort. */ }
}

export interface ClaudeLeadPorts {
  /** Straight to the process; false: it is gone. */
  write(lines: string): boolean;
  /** The process did not answer the lead: it is of no use (a turn waiting on it goes to a fresh one, once). */
  giveUp(): void;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
}

/** One process's lead. While `pending`, its events are the lead's own and whatever the app writes waits, in order. */
export class ClaudeLead {
  private open = true;
  private waiting = '';
  private timer: unknown = null;
  private asked = false;
  private spoke = false;
  private proven = false;
  constructor(private readonly ports: ClaudeLeadPorts) {}

  /** Null when it is not to be used: not asked for, or off for this run. */
  static begin(wanted: boolean | undefined, ports: ClaudeLeadPorts): ClaudeLead | null {
    if (!wanted || off) return null;
    const lead = new ClaudeLead(ports);
    ports.write(CLAUDE_LEAD_LINES); // a process that is gone already reports that itself
    return lead;
  }

  get pending(): boolean { return this.open; }

  /** A line for the process while the lead is open: written right behind it. */
  hold(line: string): void { this.waiting += line; }

  /** One event that came while the lead was open. */
  event(event: Record<string, any>): void {
    if (!this.open) return;
    this.spoke = true;
    if (event.type === 'stream_event') this.asked = true;
    if (event.type !== 'result') {
      this.timer ??= this.ports.timers.set(() => { if (this.open) { turnOff('no-end'); this.end(); this.ports.giveUp(); } }, CLAUDE_LEAD_LIMIT_MS);
      return;
    }
    // The stop came too late (the model was asked), or this end is not a stop: this process is still good, the next ones go without.
    if (this.asked) turnOff('asked');
    else if (event.subtype === 'success' || event.is_error === false) turnOff('odd-end');
    const waiting = this.waiting;
    this.end();
    this.ports.write(CLAUDE_LEAD_CLOSE + waiting);
  }

  /** The model is answering a real message behind the lead: Claude Code took all of it. */
  answered(): void { this.proven = true; }

  /** The process ended (`crashed`: by itself). One that had come up and went before it answered anything may not have borne the lead. */
  closed(crashed: boolean): void {
    if (crashed && this.spoke && !this.proven) turnOff('gone');
    this.end();
  }

  private end(): void {
    this.open = false;
    this.waiting = '';
    if (this.timer !== null) this.ports.timers.clear(this.timer);
    this.timer = null;
  }
}
