export interface FakeClaudeState {
  servers: string[]; calls: string[][]; commands: Record<string, string>; status?: Record<string, string>; rows?: string[]; wrap?: number;
  failList?: boolean; failGet?: boolean; getParts?: Record<string, [string, string]>; getScope?: string; failAdd?: boolean | string[]; failRemove?: string[];
  hang?: string[]; collide?: Record<string, string>; env?: Record<string, string[]>;
}
export interface FakeClaudeResult { code: number; stdout: string; stderr: string; hang: boolean }
export function runFake(args: string[], state: FakeClaudeState): FakeClaudeResult;
