export declare const FAKE_AGY_MARKER: string;
export declare const FAKE_AGY_DENY: readonly string[];
export declare function verifyAgyArguments(args: unknown, readSettings?: (file: string) => string): { ok: true; model: string } | { ok: false; reason: string };
export declare function createFakeAgy(options: { args: string[]; agentFile: string | null; output(event: unknown): void; log(entry: unknown): void; gapMs?: number; readSettings?: (file: string) => string;
  timers?: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void } }): { line(raw: string): void; close(): void };
