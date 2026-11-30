// I-246 step 7 (soft hearts open, 11-28 rework): the JSON-RPC connection to the one `codex app-server` her chat keeps open (stdio, one
// JSON object per line). It sends only the requests thread.ts allows (anything else throws before a byte is written), answers every
// request the server makes with a refusal (thread.ts serverRequestAnswer) and then tells its listeners that the server asked, and hands
// every notification to its listeners. It decides nothing about safety: the turn's reader and the board do.
import type { ClaudeChild } from '../../claude-launch';
import { codexClientMethodAllowed, CODEX_CLIENT_NOTIFICATIONS, serverRequestAnswer } from './thread';

/** One message from the server: a notification, or a request it made (already refused when listeners see it). */
export interface CodexServerMessage { readonly method: string; readonly params: Record<string, unknown>; readonly request: boolean }

export class CodexRpcError extends Error {
  constructor(message: string, readonly code: number | null) { super(message); this.name = 'CodexRpcError'; }
}

const LINE_LIMIT = 8_000_000;
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

export class CodexRpc {
  private next = 0;
  private buffer = '';
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> | null }>();
  private readonly listeners = new Set<(message: CodexServerMessage) => void>();
  private closedWith: Error | null = null;
  private readonly closeWaiters = new Set<(error: Error) => void>();
  /** The methods sent so far, in order (a test reads it). */
  readonly sent: string[] = [];

  constructor(private readonly child: ClaudeChild, private readonly options: { timeoutMs?: number; onClose?: (error: Error) => void } = {}) {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => this.take(chunk));
    child.stdin.on('error', () => {});
    child.once('error', error => this.close(new CodexRpcError(`codex app-server: ${error.message}`, null)));
    child.once('close', code => this.close(new CodexRpcError(`codex app-server ended (exit ${code ?? 'unknown'})`, null)));
  }

  get closed(): boolean { return this.closedWith !== null; }

  /** Runs once when the connection closes (at once when it has); returns the way to stop waiting. */
  whenClosed(listener: (error: Error) => void): () => void {
    if (this.closedWith) { listener(this.closedWith); return () => {}; }
    this.closeWaiters.add(listener);
    return () => { this.closeWaiters.delete(listener); };
  }

  /** Sends one allowed request; resolves with its result, rejects with its error, on a timeout or when the connection closes. */
  request(method: string, params: Record<string, unknown>, timeoutMs = this.options.timeoutMs ?? 30_000): Promise<unknown> {
    if (!codexClientMethodAllowed(method)) return Promise.reject(new CodexRpcError(`soft hearts never sends ${method} to Codex`, null));
    if (this.closedWith) return Promise.reject(this.closedWith);
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs > 0 ? setTimeout(() => { this.pending.delete(id); reject(new CodexRpcError(`codex app-server did not answer ${method} (timed out)`, null)); }, timeoutMs) : null;
      timer?.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      this.sent.push(method);
      this.write({ id, method, params });
    });
  }

  /** The one notification her chat sends. */
  notify(method: (typeof CODEX_CLIENT_NOTIFICATIONS)[number]): void {
    if (!(CODEX_CLIENT_NOTIFICATIONS as readonly string[]).includes(method) || this.closedWith) return;
    this.sent.push(method);
    this.write({ method });
  }

  listen(listener: (message: CodexServerMessage) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private write(message: Record<string, unknown>): void {
    try { this.child.stdin.write(`${JSON.stringify(message)}\n`); } catch { /* it closed: the close event says the rest */ }
  }

  private take(chunk: string): void {
    this.buffer += chunk;
    let at: number;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at + 1);
      this.handle(line);
    }
    if (this.buffer.length > LINE_LIMIT) { this.buffer = ''; this.close(new CodexRpcError('codex app-server sent a line too long to read', null)); }
  }

  private handle(line: string): void {
    if (!line.trim()) return;
    let message: Record<string, unknown>;
    try { message = record(JSON.parse(line)); } catch { return; } // a line that is not JSON (a warning) says nothing
    const id = message.id;
    if (typeof message.method === 'string') {
      const request = id !== undefined && id !== null;
      if (request) {
        // Refused before anyone looks at it: approve nothing, answer nothing, run nothing.
        this.write({ id, ...serverRequestAnswer(message.method) });
      }
      this.dispatch({ method: message.method, params: record(message.params), request });
      return;
    }
    if (typeof id !== 'number') return;
    const waiting = this.pending.get(id);
    if (!waiting) return;
    this.pending.delete(id);
    if (waiting.timer) clearTimeout(waiting.timer);
    if (message.error !== undefined) {
      const error = record(message.error);
      waiting.reject(new CodexRpcError(typeof error.message === 'string' ? error.message : 'codex app-server refused the request', typeof error.code === 'number' ? error.code : null));
    } else waiting.resolve(message.result);
  }

  private dispatch(message: CodexServerMessage): void {
    for (const listener of [...this.listeners]) { try { listener(message); } catch { /* one listener never stops another */ } }
  }

  /** Every waiting request fails; listeners hear nothing more. */
  close(error: Error = new CodexRpcError('closed', null)): void {
    if (this.closedWith) return;
    this.closedWith = error;
    for (const [id, waiting] of this.pending) { this.pending.delete(id); if (waiting.timer) clearTimeout(waiting.timer); waiting.reject(error); }
    try { this.options.onClose?.(error); } catch { /* reporting never throws */ }
    this.listeners.clear();
    for (const waiter of [...this.closeWaiters]) { try { waiter(error); } catch { /* same */ } }
    this.closeWaiters.clear();
  }
}
