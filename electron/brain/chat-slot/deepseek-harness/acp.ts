// deep edition: the Agent Client Protocol as this block speaks it to `dsh --profile acp` (JSON-RPC 2.0, one JSON object per line on the
// child's stdin and stdout). Plain and testable: it takes two streams, it never starts a process (resident.ts does).
//
// What the app offers the other side is nothing: initialize says no file system and no terminal, and every request the agent sends
// back (a permission request, a file read, a terminal) is refused at once. A permission request is answered "cancelled" (the ACP way of
// saying no), anything else with "method not found"; both are reported to the owner as a wish to use a tool (onRefused), so the board
// stops the turn and the conversation (board.ts rule 3). The plugin's stderr lines are read by resident.ts, not here.

/** One `session/update` notification's `update` object, as the agent sent it (not trusted: every field is checked where it is used). */
export type AcpUpdate = Record<string, unknown>;

export interface AcpClientEvents {
  /** A `session/update` notification. */
  update(sessionId: string, update: AcpUpdate): void;
  /** The agent asked the app for something it never offers (a permission, a file, a terminal): refused already. */
  refused(sessionId: string | null, method: string, what: string): void;
}

/** An error the agent answered a request with. */
export class AcpRequestError extends Error {
  constructor(readonly method: string, readonly code: number | null, message: string, readonly data: unknown = null) {
    super(message);
    this.name = 'AcpRequestError';
  }
}

/** The connection was closed (the process ended, or close() was called) before the answer came. */
export class AcpClosedError extends Error {
  constructor(message = 'DeepSeek Harness 的连接已经断开。') { super(message); this.name = 'AcpClosedError'; }
}

const MAX_LINE = 4_000_000;
const MAX_DETAIL = 400;

const objectAt = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const short = (value: unknown): string => String(value ?? '').replaceAll(/\s+/gu, ' ').slice(0, MAX_DETAIL);

/** What a refused request asked for, in a few words (the tool's own name when it says one). */
export function refusedWhat(method: string, params: unknown): string {
  const value = objectAt(params);
  const call = objectAt(value?.toolCall);
  const title = call?.title ?? call?.kind ?? call?.toolCallId;
  return short(typeof title === 'string' && title.trim() ? title : method) || 'tool';
}

/** The two ends of a started process this client uses (the off-main launcher's child has exactly these). */
export interface AcpInput { write(text: string): boolean }
export interface AcpOutput { setEncoding?(encoding: 'utf8'): unknown; on(event: 'data', listener: (chunk: string) => void): unknown }

export class AcpClient {
  private nextId = 0;
  private readonly pending = new Map<number, { method: string; resolve(value: unknown): void; reject(error: Error): void }>();
  private buffer = '';
  private open = true;

  /** The owner closes it when the process ends (resident.ts): the off-main child has no 'end' event on its output. */
  constructor(private readonly input: AcpInput, output: AcpOutput, private readonly events: AcpClientEvents) {
    output.setEncoding?.('utf8');
    output.on('data', chunk => this.read(String(chunk)));
  }

  get alive(): boolean { return this.open; }

  /** One request; resolves with its result, rejects with AcpRequestError or AcpClosedError. */
  request<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
    if (!this.open) return Promise.reject(new AcpClosedError());
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { method, resolve: value => resolve(value as T), reject });
      if (!this.write({ jsonrpc: '2.0', id, method, params })) { this.pending.delete(id); reject(new AcpClosedError()); }
    });
  }

  /** One notification (no answer): `session/cancel`. */
  notify(method: string, params: Record<string, unknown>): boolean {
    return this.open && this.write({ jsonrpc: '2.0', method, params });
  }

  /** Ends the connection: every request still waiting rejects. Idempotent. */
  close(error: Error = new AcpClosedError()): void {
    if (!this.open) return;
    this.open = false;
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
  }

  private write(message: Record<string, unknown>): boolean {
    try { if (this.input.write(JSON.stringify(message) + '\n') === false) { this.close(); return false; } return true; } catch { this.close(); return false; }
  }

  private read(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > MAX_LINE && this.buffer.indexOf('\n') < 0) { this.buffer = ''; return; } // a runaway line is dropped, never parsed
    let at: number;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      if (line) this.handle(line);
    }
  }

  private handle(line: string): void {
    let message: Record<string, unknown> | null;
    try { message = objectAt(JSON.parse(line)); } catch { return; } // not JSON-RPC (a stray log line): ignored
    if (!message) return;
    const id = message.id;
    const method = typeof message.method === 'string' ? message.method : null;
    // An answer to one of ours.
    if (method === null && typeof id === 'number' && this.pending.has(id)) {
      const entry = this.pending.get(id)!;
      this.pending.delete(id);
      const error = objectAt(message.error);
      if (error) entry.reject(new AcpRequestError(entry.method, typeof error.code === 'number' ? error.code : null, short(error.message) || 'error', error.data ?? null));
      else entry.resolve(message.result);
      return;
    }
    if (method === null) return;
    const params = objectAt(message.params);
    const sessionId = typeof params?.sessionId === 'string' ? params.sessionId : null;
    // A request from the agent: nothing is ever offered. A permission is "cancelled", anything else "not found"; both are reported.
    if (id !== undefined && id !== null) {
      if (method === 'session/request_permission') this.write({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'cancelled' } } });
      else this.write({ jsonrpc: '2.0', id, error: { code: -32601, message: 'not offered' } });
      try { this.events.refused(sessionId, method, refusedWhat(method, params)); } catch { /* The owner's own business. */ }
      return;
    }
    if (method === 'session/update' && sessionId) {
      const update = objectAt(params?.update);
      if (update) { try { this.events.update(sessionId, update); } catch { /* Same. */ } }
    }
  }
}
