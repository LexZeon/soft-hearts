// soft hearts gem: the Antigravity block on the stand-in agy (tests/fixtures/gem-fake-agy.mjs), through the block's REAL starter
// (workspace, agent file, deny list file, spawn, tree kill), with three seams: the stand-in instead of agy (SOFT_HEARTS_GEM_AGY_COMMAND),
// a temporary workspace (its path names the user on Windows, so the identity check gets an empty identity), and a stand-in for whoami and
// icacls (the folder's permissions are tested on their own in tests/gem-agy-workspace.test.ts).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAgySlot, type AgySlot, type AgySlotOptions } from '../../electron/brain/chat-slot/antigravity';
import { AGY_COMMAND_SEAM, realAgyStarter, type AgyProcess, type AgyStarter } from '../../electron/brain/chat-slot/antigravity/process';
import type { RunCommand } from '../../electron/brain/chat-slot/antigravity/workspace';
import type { ChatScene } from './chat-slot-contract';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FAKE_AGY = path.resolve(here, '..', 'fixtures', 'gem-fake-agy.mjs');
export const AGY_SCENE = '场景:';
const SID = 'S-1-5-21-1000-2000-3000-1001';

/** whoami and icacls as a private folder would answer them (the saved DACL: the user, SYSTEM and Administrators only, protected). */
export const privateFolderRun: RunCommand = async (file, args) => {
  if (/whoami/i.test(file)) return { code: 0, stdout: `"host\\one","${SID}"\r\n` };
  if (args.includes('/save')) writeFileSync(args[args.indexOf('/save') + 1], Buffer.from(`${args[0]}\r\nD:PAI(A;OICI;FA;;;${SID})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)\r\n`, 'utf16le'));
  return { code: 0, stdout: '' };
};

export interface AgyRecord { start?: { pid: number; helper: number | null; args: string[]; cwd: string; cwdEntries: string[]; agent: string; agentFile: string | null;
  settings: unknown; plumbing: string[] }; message?: string; pid?: number }

export interface AgyWorld {
  slot: AgySlot;
  starter: AgyStarter;
  base: string;
  /** Everything the stand-in agy recorded, in order. */
  records(): AgyRecord[];
  release(): void;
  dispose(): Promise<void>;
}

export interface AgyWorldOptions extends Omit<AgySlotOptions, 'starter'> {
  /** FAKE_AGY_* settings for the stand-in. */
  fake?: Record<string, string>;
  env?: NodeJS.ProcessEnv;
  /** What runs instead of agy (default: node and the stand-in). */
  command?: readonly string[];
  afterWrite?: (files: { folder: string; settingsFile: string }) => void;
  /** Whether the conversations the stand-in saved are deleted after each process (default: the knob, on). */
  forgetConversations?: boolean;
}

export function agyWorld(options: AgyWorldOptions = {}): AgyWorld {
  const base = mkdtempSync(path.join(tmpdir(), 'sh-gem-agy-'));
  const recordFile = path.join(base, 'record.ndjson'), releaseFile = path.join(base, 'release');
  const env = { ...process.env, ...options.env, [AGY_COMMAND_SEAM]: JSON.stringify(options.command ?? [process.execPath, FAKE_AGY]), FAKE_AGY_RECORD: recordFile,
    FAKE_AGY_RELEASE: releaseFile, ...options.fake };
  const real = realAgyStarter({ env, identity: { username: '', home: '' }, workspaceBase: path.join(base, 'ws'), workspace: { run: privateFolderRun, tmpdir: base },
    ...(options.afterWrite ? { afterWrite: options.afterWrite } : {}), ...(options.forgetConversations === undefined ? {} : { forgetConversations: options.forgetConversations }) });
  // Every stand-in this world started, so dispose() ends the ones a test left open (a test that never closes its conversation).
  const started: AgyProcess[] = [];
  const exitedYet = new Set<AgyProcess>();
  const starter: AgyStarter = async spec => { const process = await real(spec); started.push(process); process.onExit(() => exitedYet.add(process)); return process; };
  // The slot scrubs error texts with the real identity (the starter's empty one is only for the temporary workspace's path).
  const slot = createAgySlot({ ...options, starter });
  return {
    slot, starter, base,
    records: () => existsSync(recordFile) ? readFileSync(recordFile, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as AgyRecord) : [],
    release: () => writeFileSync(releaseFile, 'go'),
    dispose: async () => {
      writeFileSync(releaseFile, 'go');
      for (const process of started) process.stop();
      for (let i = 0; i < 150 && started.some(process => !exitedYet.has(process)); i++) await new Promise(resolve => setTimeout(resolve, 20));
      for (let i = 0; i < 40; i++) {
        try { rmSync(base, { recursive: true, force: true }); return; } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
      }
    },
  };
}

/** The contract suite's view of it (tests/helpers/chat-slot-contract.ts): the init after the first message, so a scene can choose it. */
export function agyContractWorld() {
  const world = agyWorld({ fake: { FAKE_AGY_INIT: 'lazy' } });
  return { slot: world.slot, input: (scene: ChatScene) => ({ text: AGY_SCENE + scene }), release: () => world.release(), dispose: () => world.dispose() };
}
