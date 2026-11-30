export const name: string;
export function personaFor(id: string, directory?: string): string | null;
export function toolNames(toolSet: unknown): string[] | null;
export function apply(ctx: { on(name: string, listener: (payload: any) => unknown): unknown }): void;
