// deep edition: the app's own DeepSeek blocks, as electron/brain/edition-blocks.ts plugs them in. One resident Harness process for the
// whole run (resident.ts), the chat and small-call blocks over it (slot.ts), the direct fallback beside it (../deepseek/slot.ts), and
// the chooser between them (connection.ts). Nothing here runs at import: the process starts at the first prewarm or turn.
//
// What the app gives the resident: the program the edition file names (`dsh`, found by the shared agent-program table with the
// install place edition-blocks.ts declares), the profile's own folder (`<profile>/deepseek-harness`), the shipped patch and plugin
// (resources/deepseek-harness when packaged, scripts/editions/deep/harness from source), the agent environment, the checked cmd.exe
// line, and the process-tree kill.
import path from 'node:path';
import { EDITION } from '../../../../shared/foundation/edition.mjs';
// Leaf modules only: the agent-program index imports edition-blocks.ts, which imports this file (an import cycle at start).
import { agentProgramEnvironment, discoverAgentProgram } from '../../agent-program/discover';
import { commandShellLine, needsCommandShell } from '../../agent-program/command-shell';
import { HARNESS_PROGRAM_ENTRY } from './program';
import { chatAgentKey } from '../../agent-key';
import { slotChatEngine, type ChatEngine, type ChatEngineOptions } from '../engine';
import type { ChatSlot } from '../contract';
import { createDeepSeekChatSlot } from '../deepseek/slot';
import { migrateOldDeepKey } from '../deepseek/old-key';
import { createDeepConnectionSlot, deepConnection } from './connection';
// The brain's launch with its harness hook: not a Claude Code start (its environment is harnessEnvironment, never claudeEnvironment;
// tests/claude-env-from-session.test.ts lists this file among the other processes).
import { launchClaude } from '../../claude-launch';
import { HarnessResident, harnessSpawner } from './resident';
import { createHarnessChatSlot, HARNESS_AGENT, harnessModel } from './slot';

export { HARNESS_AGENT } from './slot';

/** The folder in the profile that holds everything of the app's Harness process (data map row `deepseek-harness`). */
export const HARNESS_FOLDER = 'deepseek-harness';
/** The direct fallback's agent id in the edition file (its key file is deepseek-key.json). */
export const DIRECT_AGENT = 'deepseek';

interface ElectronLike { app?: { isPackaged?: boolean; getPath(name: string): string; getAppPath(): string }; safeStorage?: import('../../agent-key').SecretBox }
let electronCache: Promise<ElectronLike | null> | null = null;
/** Electron's app, imported only when the main process needs it (a plain Node test never gets here). */
function electronApp(): Promise<ElectronLike | null> {
  electronCache ??= import('electron').then(module => module as unknown as ElectronLike, () => null);
  return electronCache;
}

async function profileFolder(): Promise<string | null> {
  const app = (await electronApp())?.app;
  try { return app ? app.getPath('userData') : null; } catch { return null; }
}

/** The one resident Harness process of this run. */
export const harnessResident = new HarnessResident({
  findProgram: async () => {
    const agent = EDITION.agents[HARNESS_AGENT];
    if (!agent) return null;
    const found = await discoverAgentProgram(agent.command, { places: HARNESS_PROGRAM_ENTRY.places, override: HARNESS_PROGRAM_ENTRY.override });
    return found.status === 'found' ? found.path : null;
  },
  homeRoot: async () => { const profile = await profileFolder(); return profile ? path.join(profile, HARNESS_FOLDER) : null; },
  resources: async () => {
    const app = (await electronApp())?.app;
    return app?.isPackaged ? path.join(process.resourcesPath, 'deepseek-harness') : path.join(app?.getAppPath() ?? process.cwd(), 'scripts', 'editions', 'deep', 'harness');
  },
  environment: () => agentProgramEnvironment(process.env),
  // Through the brain's launch (off the main thread). Its harness hook is only ever installed by the packaging smoke and the pretrial,
  // which turn the owned placeholder DSH_PATH names into the fake Harness (scripts/editions/deep/smoke-stand-in.mjs); in the app it is
  // exactly the off-main launch.
  spawn: (program, args, options) => harnessSpawner((file, list, launch) => launchClaude(file, list, launch), commandShellLine, program => needsCommandShell(program))(program, args, options),
  // The whole tree (cmd.exe -> DeepSeek Harness.exe), from the launch worker.
  killTree: child => { if (child.terminate) child.terminate(); else child.kill(); },
});

let migrated: Promise<void> | null = null;
/** The old deep clone's key moves into the shared key file once per run (before the first look at it). */
function migrateOnce(): Promise<void> {
  migrated ??= (async () => {
    const electron = await electronApp();
    const directory = await profileFolder();
    if (!electron?.safeStorage || !directory) return;
    const { moved } = await migrateOldDeepKey({ directory, secret: electron.safeStorage, agent: DIRECT_AGENT });
    if (moved) console.info('[deep] the old DeepSeek API key moved into the encrypted key file once.');
  })().catch(() => {});
  return migrated;
}

/** A DeepSeek API key is stored for the fallback: then conversations go direct. */
async function useDirect(): Promise<boolean> {
  await migrateOnce();
  return !!(await chatAgentKey());
}

/** The host's engine around a block, plus the prewarm the resident needs (opening the app starts Harness and readies a session). */
function deepEngine(slot: ChatSlot, options: ChatEngineOptions): ChatEngine {
  const base = slotChatEngine(slot, options);
  return {
    ...base,
    get active() { return base.active; },
    stream: base.stream,
    prewarm() { void deepConnection({ useDirect }).then(which => { if (which === 'harness') harnessResident.warm(harnessModel(undefined)); }); },
    dispose() { base.dispose(); harnessResident.dispose(); },
  };
}

const harnessChat = createHarnessChatSlot(harnessResident);
const directChat = createDeepSeekChatSlot();

/** Her chat on deep: the Harness by default, the direct API when the user stored a key. */
export const deepChatSlot: ChatSlot = createDeepConnectionSlot({ harness: harnessChat, direct: directChat, useDirect }, deepEngine);
/** Small calls on deep: the same choice, the same resident process (each call its own session), thinking off. */
export const deepSmallCallSlot: ChatSlot = createDeepConnectionSlot({ harness: harnessChat, direct: directChat, useDirect });
