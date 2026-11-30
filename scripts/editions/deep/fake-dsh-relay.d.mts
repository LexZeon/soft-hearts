export const FAKE_DSH_RELAY_MARKER: string;
export function createDshRelay(options: { relay(message: Record<string, unknown>): void; spawn: number; pid: number }): { respond(turn: any): Promise<void>; fromRunner(message: any): void; runnerClosed(): void };
