// Types for scripts/dev/rerecord-goldens.mjs (tests/edition-thin.test.ts imports it).
export interface Golden { readonly id: string; readonly file: string; readonly args: readonly string[]; readonly names: boolean; readonly heavy: boolean; readonly test: string }
export const GOLDENS: readonly Golden[];
export function pickGoldens(options?: { all?: boolean; only?: readonly string[] | null; editionId?: string; mainToo?: boolean }): Golden[];
