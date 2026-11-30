export declare const FAKE_CODEX_OVERRIDES: readonly string[];
export declare const FAKE_CODEX_CATALOG: string;
export declare const FAKE_CODEX_PROMPT_INPUT: string;
export declare function verifyCodexArguments(args: unknown): { ok: boolean; command: 'catalog' | 'probe' | 'app-server' | 'other'; model: string | null; reason: string | null };
