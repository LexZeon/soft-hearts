export interface RelayCodexServer { line(raw: string): void; fromRunner(message: unknown): void; close(): void; runnerClosed(): void; readonly state: import('./fake-app-server.mjs').FakeAppServerState }
export declare function createRelayCodexServer(options: { args: readonly string[]; output: (value: any) => void; relay: (message: any) => void; log?: (entry: Record<string, unknown>) => void;
  idle?: () => void; spawn?: number; pid?: number; cwdEmpty?: boolean | null }): RelayCodexServer;
