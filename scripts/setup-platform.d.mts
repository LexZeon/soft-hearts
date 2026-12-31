// Types for TypeScript tests that import scripts/setup-platform.mjs (2026-11-25: tests/claude-env-*.test.ts).
export function platformTarget(platform: string, arch: string): { platform: string; arch: string; os: string };
export function pinnedPnpm(packageManager: string | undefined): string;
export function checkNode(version: string): void;
export function executableFile(file: string): Promise<boolean>;
export function findOnPath(name: string, env: NodeJS.ProcessEnv, isExecutable?: (file: string) => Promise<boolean>): Promise<string | null>;
export function findUnixClaude(env: NodeJS.ProcessEnv, options?: Record<string, unknown>): Promise<import('./claude-discovery.mjs').ClaudeDiscovery>;
export function claudeVersion(file: string, run?: (file: string) => Promise<string>): Promise<string>;
/** The setup check's sentence when only the Claude desktop app's own copy of Claude Code is here (scripts/setup.ps1 prints the same). */
export const CLAUDE_DESKTOP_BUNDLED_NEXT_STEP: string;
export function claudeNextStep(status: string): string;
export const OTHER_AGENTS: readonly { id: string; command: string; label: string }[];
export function findOtherAgents(env: NodeJS.ProcessEnv, isExecutable?: (file: string) => Promise<boolean>, table?: readonly { id: string; command: string; label: string }[]): Promise<{ id: string; command: string; label: string; path: string }[]>;
export function otherAgentHint(agents: readonly { label: string; path: string }[]): string;
export function setupPlan(options: { platform: string; arch: string; nodeVersion: string; packageManager: string | undefined; args: string[] }): { version: string; commands: string[][]; launch: boolean };
export function applicationEnvironment(env: NodeJS.ProcessEnv, nodeExecutable: string, agentPath?: string | null, variable?: string | null): NodeJS.ProcessEnv;
/** This edition's chat agent (the edition file's chat slot): the program name setup prints and the command it looks up. */
export interface SetupAgent { readonly id?: string; readonly command: string; readonly program: string }
export interface SetupAgentFound { readonly status: string; readonly path: string | null }
/** An edition's own part of setup on macOS and Linux (scripts/editions/<id>/setup-unix.mjs, default export). */
export interface EditionSetup {
  find?(env: NodeJS.ProcessEnv, options?: Record<string, unknown>): Promise<SetupAgentFound>;
  pathVariable?: string;
  signedIn?(file: string, env: NodeJS.ProcessEnv): Promise<string[]>;
}
export const CHAT_AGENT: SetupAgent;
export const CLAUDE_CODE_COMMAND: string;
export function findAgentProgram(command: string, env: NodeJS.ProcessEnv, options?: { platform?: string; home?: string; isExecutable?: (file: string) => Promise<boolean> }): Promise<SetupAgentFound>;
export function editionSetup(root: string, id?: string, load?: (file: string) => Promise<{ default?: EditionSetup }>): Promise<EditionSetup>;
export function findChatAgent(env: NodeJS.ProcessEnv, options?: { agent?: SetupAgent; own?: EditionSetup } & Record<string, unknown>): Promise<SetupAgentFound>;
export function chatAgentLine(agent: SetupAgent, found: SetupAgentFound, variable?: string | null): string;
export function chatAgentReport(options: { agent?: SetupAgent; found: SetupAgentFound; env: NodeJS.ProcessEnv; own?: EditionSetup; variable?: string | null; start?: boolean;
  otherAgents?: () => Promise<{ label: string; path: string }[]>; version?: (file: string) => Promise<string>; loggedIn?: (file: string, env: NodeJS.ProcessEnv) => Promise<boolean | null> }): Promise<string[]>;
export function packagingArguments(platform: string, arch: string, args: string[]): string[];
