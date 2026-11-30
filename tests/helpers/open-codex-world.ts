// soft hearts open (I-246 step 7): the Codex block on the stand-in codex, as the contract suites want it (tests/helpers/chat-slot-contract.ts,
// tests/chat-engine-contract.test.ts). A fresh block per world: the app-server, its warm threads and the zero-tool check's kept answers
// belong to the block.
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FolderGuardDeps, RunCommand } from '../../electron/brain/chat-slot/codex/folder-guard';
import { createCodexBlock, type CodexChatSlotSeams } from '../../electron/brain/chat-slot/codex/slot';
import type { ChatScene } from './chat-slot-contract';
import { CODEX_SCENE, FakeCodex } from './open-fake-codex';

export type OpenCodexBlockWorld = ReturnType<typeof createCodexBlock> & { slot: ReturnType<typeof createCodexBlock>['chat']; codex: FakeCodex; temp: string; dispose(): Promise<void> };

export const FAKE_SID = 'S-1-5-21-11-22-33-1001';

/**
 * A stand-in for whoami and icacls (folder-guard.ts): whoami names FAKE_SID; icacls succeeds, and `/save` writes the DACL `dacl(root)`
 * gives (default: private to FAKE_SID). Every call is kept in `calls`. No real permission is changed.
 */
export function fakeFolderCommands(dacl: (root: string) => string = () => `D:PAI(A;OICI;FA;;;${FAKE_SID})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`) {
  const calls: { file: string; args: string[] }[] = [];
  const run: RunCommand = async (file, args) => {
    calls.push({ file, args: [...args] });
    if (/whoami/i.test(file)) return { code: 0, stdout: `"host\\one","${FAKE_SID}"` };
    const save = args.indexOf('/save');
    if (save >= 0) writeFileSync(args[save + 1]!, Buffer.from(dacl(args[0]!), 'utf16le'));
    return { code: 0, stdout: '' };
  };
  return { calls, run, deps: { platform: 'win32', run } satisfies FolderGuardDeps };
}

/** The block on a fresh stand-in, with its folders in a temporary folder of the test's own (its permissions set by a stand-in icacls). */
export async function openCodexBlock(seams: CodexChatSlotSeams = {}, codex = new FakeCodex()): Promise<OpenCodexBlockWorld> {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-open-codex-'));
  const block = createCodexBlock({ launch: codex.launch, binary: async () => 'C:/fake/codex.exe', tempRoot: temp, log: () => {}, folderGuard: { ...fakeFolderCommands().deps, tmpdir: temp }, ...seams });
  return {
    ...block, slot: block.chat, codex, temp,
    dispose: async () => { codex.release(); block.chat.shutdown(); await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); },
  };
}

/** The chat-slot contract's view: a scene is the turn's text, and the zero-tool check acts it out too (tools-at-start, no-start-report). */
export async function openCodexWorld() {
  const world = await openCodexBlock();
  return {
    slot: world.slot,
    input: (scene: ChatScene) => { world.codex.next = scene; return { text: CODEX_SCENE + scene }; },
    release: () => world.codex.release(),
    dispose: world.dispose,
  };
}
