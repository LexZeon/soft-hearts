export declare const PRETRIAL_AGY_MARKER: string;
export declare function agentSystemPrompt(agentFile: string | null | undefined): string;
export interface RelayFakeAgy { line(raw: string): void; fromRunner(message: unknown): void; close(): void; runnerClosed(): void; readonly busy: boolean }
export declare function createRelayFakeAgy(options: { args: readonly string[]; agentFile: string | null; output: (event: any) => void; relay: (message: any) => void;
  log?: (entry: Record<string, unknown>) => void; idle?: () => void; spawn?: number; pid?: number; cwdEmpty?: boolean | null; readSettings?: (file: string) => string }): RelayFakeAgy;
