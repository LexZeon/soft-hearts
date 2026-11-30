// Types for ./fake-app-server.mjs (the codex app-server stand-in).
export const SCENE: string;

export interface FakeAppServerOptions {
  mcp?: string[];
  reply?: string[];
  agentsMd?: boolean;
  codexHome?: string;
  refuse?: Record<string, string>;
  next?: string;
  gate?: () => Promise<void>;
  ignoreInterrupt?: boolean;
  ignoreMcpOff?: boolean;
  timing?: { bootMs?: number; threadMs?: number; connectMs?: number; ttftMs?: number };
  sceneFor?: (text: string) => string | null | undefined;
  observe?: { started?(turn: FakeAppServerTurn): void; replied?(turn: FakeAppServerTurn): void; interrupted?(turn: FakeAppServerTurn): void };
  answer?: (turn: FakeAppServerTurn, io: { delta(text: string): void; done(): void; fail(message: string): void }) => void;
}

export interface FakeAppServerTurn { readonly id: string; readonly seq: number; readonly threadId: string; readonly model: string; readonly text: string; readonly input: unknown; readonly done: boolean }

export interface FakeAppServerState {
  methods: string[];
  forbidden: string[];
  answers: Record<string, unknown>[];
  threads: Map<string, { id: string; model: string; params: Record<string, unknown>; warm: boolean }>;
  turns: number;
  booted: boolean;
  initialized: boolean;
  unsubscribed: string[];
  interrupts: number;
  threadStarts: Record<string, any>[];
  turnStarts: Record<string, any>[];
}

export function fakeAppServer(send: (message: Record<string, unknown>) => void, options?: FakeAppServerOptions): {
  receive(line: string): Promise<void>;
  state: FakeAppServerState;
  setNext(scene: string): void;
  options: FakeAppServerOptions;
};
