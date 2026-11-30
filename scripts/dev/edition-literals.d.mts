// Types for scripts/dev/edition-literals.mjs (tests/edition-literals.test.ts imports it).
export const NAME_TOKENS: readonly (readonly [string, string])[];
export const KEEP: ReadonlySet<string>;
export const KEEP_REASONS: Readonly<Record<string, string>>;
export function templateText(text: string): string;
export function rewriteSource(file: string, source: string): string | null;
