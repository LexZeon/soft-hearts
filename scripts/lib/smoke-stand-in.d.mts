import type { Edition } from '../../shared/foundation/edition.mjs';
export interface RealCountTrace { readonly under: 'home' | 'public'; readonly path: readonly string[] }
export interface RealCount {
  readonly programs: readonly string[];
  readonly commandShell: boolean;
  readonly line: string;
  readonly sample: string;
  readonly liveVariable: string | null;
  readonly traces: readonly RealCountTrace[];
}
export interface SmokeStandIn {
  readonly agent: string;
  readonly script: string;
  readonly marker: string;
  readonly reply: readonly string[];
  readLogs(folder: string): { spawns: any[]; turns: any[] };
  readonly launch: { first: string | null; flags: readonly string[]; pairs: readonly (readonly [string, string])[]; empty: readonly string[]; turnFolder: string } | null;
  readonly model: string;
  readonly modelOn: 'argv' | 'conversation';
  readonly findings: Readonly<Record<string, boolean | number>>;
  readonly maxSpawns: number | null;
  readonly process: 'per-conversation' | 'whole-run' | 'per-turn';
  readonly programVariable: string;
  readonly workPlaceVariable: string | null;
  readonly programs: readonly string[];
  readonly pretrial: { readonly script: string; readonly marker: string } | null;
  readonly realCount?: RealCount | null;
}
export declare const CLAUDE_CODE_STAND_IN: SmokeStandIn & { readonly pretrial: { readonly script: string; readonly marker: string } };
export declare function standInFile(edition?: Edition): string;
export declare function checkRealCount(raw: unknown, where?: string): RealCount | null;
export declare function checkStandIn(raw: unknown, where: string): SmokeStandIn;
export declare function smokeChatStandIn(edition?: Edition, root?: string): Promise<SmokeStandIn>;
