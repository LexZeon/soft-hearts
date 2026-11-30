// I-246 fifth shared batch: an edition's own chat block in the two shared chat contracts, without changing them. Every edition branch
// used to add its block to tests/chat-slot-contract.test.ts and tests/chat-engine-contract.test.ts by hand (gem, open, deep: the same two
// shared files each). Now an edition declares its worlds in tests/helpers/<edition id>-chat-worlds.ts (scripts/dev/edition-thin.json
// allows tests/helpers/{edition}-*), exporting either or both:
//   CHAT_SLOT_WORLDS    { name: () => Promise<ChatSlotUnderTest> }   played through tests/helpers/chat-slot-contract.ts
//   CHAT_ENGINE_WORLDS  { name: (seen, kit) => EngineWorld | Promise<EngineWorld> }   played through the engine contract's scenes; `kit`
//                       gives the contract's own options(seen) and plain(prompt), so the world is built the way the shared ones are.
// An engine world's name starts with the agent id of the block it plays (the contract checks every block in the wiring table is played).
// The Claude edition has no such file: both contracts are exactly what they were. Loading starts nothing but the import.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ChatEngine, ChatEngineOptions, ChatEngineTask, ChatUsage } from '../../electron/brain/chat-slot';
import { EDITION } from '../../shared/foundation/edition.mjs';
import type { ChatSlotUnderTest } from './chat-slot-contract';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** One engine under the engine contract. */
export interface EngineWorld {
  engine: ChatEngine;
  task(scene: 'reply' | 'tools-at-start' | 'wants-tool' | 'held' | 'fails-midway'): ChatEngineTask;
  /** Whether a clean reply's usage is known in this world (the scripted fake reports none). */
  reportsUsage: boolean;
  dispose(): void | Promise<void>;
}
/** What the contract saw of one engine: every usage report and every failure told to the availability. */
export interface Seen { usage: (ChatUsage | null)[]; failures: unknown[] }
/** The engine contract's own helpers, handed to an edition's world. */
export interface EngineKit {
  options(seen: Seen, more?: Record<string, unknown>): ChatEngineOptions;
  plain(prompt: string): ChatEngineTask;
}
export type EngineWorldMaker = (seen: Seen, kit: EngineKit) => EngineWorld | Promise<EngineWorld>;
export interface EditionChatWorlds {
  slots: Readonly<Record<string, () => Promise<ChatSlotUnderTest>>>;
  engines: Readonly<Record<string, EngineWorldMaker>>;
}

/** Where an edition declares its worlds (a repository path). */
export function editionChatWorldsFile(id: string): string {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(id)) throw new Error(`not an edition id: ${id.slice(0, 40)}`);
  return `tests/helpers/${id}-chat-worlds.ts`;
}

/** This edition's worlds (none on the Claude edition, or when the file is not there). Throws when the file exports something else. */
export async function editionChatWorlds(edition: { id: string } = EDITION, root = ROOT): Promise<EditionChatWorlds> {
  const none: EditionChatWorlds = { slots: {}, engines: {} };
  if (edition.id === 'claude') return none;
  const file = path.join(root, editionChatWorldsFile(edition.id));
  if (!existsSync(file)) return none;
  const loaded = await import(pathToFileURL(file).href) as { CHAT_SLOT_WORLDS?: unknown; CHAT_ENGINE_WORLDS?: unknown };
  const table = <T>(value: unknown, what: string): Readonly<Record<string, T>> => {
    if (value === undefined) return {};
    if (!value || typeof value !== 'object' || !Object.values(value).every(make => typeof make === 'function')) throw new Error(`${editionChatWorldsFile(edition.id)}: ${what} must map names to functions`);
    return value as Record<string, T>;
  };
  return { slots: table(loaded.CHAT_SLOT_WORLDS, 'CHAT_SLOT_WORLDS'), engines: table(loaded.CHAT_ENGINE_WORLDS, 'CHAT_ENGINE_WORLDS') };
}
