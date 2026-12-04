export const FAKE_DSH_REPLY: readonly string[];
export interface FakeHarnessStreams {
  stdin: NodeJS.ReadableStream;
  stdout: { write(chunk: string, done?: () => void): unknown };
  stderr: { write(chunk: string): unknown };
  env?: Record<string, string | undefined>;
  argv?: readonly string[];
  cwd?: string;
  exit?: (code: number | null) => void;
  respond?: (turn: any) => Promise<void> | void;
  log?: (entry: Record<string, unknown>) => void;
}
export function startFakeHarness(streams: FakeHarnessStreams): { records: Record<string, unknown>[]; release(): void; sessions: Map<string, unknown> };
export const FAKE_DSH_MARKER: string;
export function readFakeDshLogs(folder: string): { spawns: { index: number; pid: number | null; cwdEmpty: boolean | null; start: { argvOk: boolean; model: string | null; reactionJudge: boolean; helper: boolean } | null; stdinEnded: boolean; unexpected: number }[]; turns: Record<string, any>[] };
export const FAKE_DSH_ARGS: readonly string[];
export const FAKE_DSH_OWN_FILES: readonly string[];
export const FAKE_DSH_HOLD: string;
export const FAKE_DSH_DUMP: string;
export function fakeComposedTree(cwd: string, mcp?: boolean): string;
export function fakeSmokeTurn(turn: any): Promise<void>;
export function runFakeHarnessProgram(options: { marker: string; respond: (logFile: string) => (turn: any) => Promise<void> | void; argv?: readonly string[] }): unknown;
