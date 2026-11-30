// Types for scripts/dev/edition-thin.mjs (tests/edition-thin.test.ts imports it).
export const THIN_FILE: string;
export const MAIN_EDITION: string;
export function patternRegex(pattern: string): RegExp;
export function allowedFor(patterns: readonly string[], edition: { id: string; agents?: Record<string, unknown> }): RegExp[];
export function outsideFiles(changed: readonly string[], patterns: readonly string[], edition: { id: string; agents?: Record<string, unknown> }): string[];
export function thinVerdict(outside: readonly string[], baseline: { count?: number } | undefined): { count: number; baseline: number; grew: boolean };
export function baselineFile(id: string): string;
export function baselineOf(config: { baseline?: Record<string, { count?: number }> }, id: string, read?: (file: string) => { count?: number } | null): { count?: number; reason?: string } | undefined;
