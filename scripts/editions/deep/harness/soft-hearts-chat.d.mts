export const name: string;
export function personaFor(id: string, directory?: string): string | null;
export function toolNames(toolSet: unknown, scope?: unknown): string[] | null;
export const NO_TOOLS_REASON: string;
export function closeTools(agentCtx: unknown): string[];
export function apply(ctx: { on(name: string, listener: (payload: any) => unknown): unknown }): void;
