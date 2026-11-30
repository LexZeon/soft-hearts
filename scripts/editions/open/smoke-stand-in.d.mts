import type { SmokeStandIn } from '../../lib/smoke-stand-in.mjs';
export declare const FAKE_CODEX_MARKER: string;
export declare const PRETRIAL_CODEX_MARKER: string;
export declare const FAKE_CODEX_REPLY: readonly string[];
export interface FakeCodexTurn { key: string; spawn: number; seq: number; parsed: boolean; opening: boolean | null; currentUser: string | null; historyLength: number | null; model?: string; replies: number; interrupted: boolean }
export interface FakeCodexSpawn { index: number; pid: number | null; cwdEmpty: boolean | null; start: { command: string; argvOk: boolean; model: string | null; helper: boolean } | null; stdinEnded: boolean; unexpected: number }
export declare function readFakeCodexLogs(directory: string): { spawns: FakeCodexSpawn[]; turns: FakeCodexTurn[] };
export declare const SMOKE_STAND_IN: SmokeStandIn;
