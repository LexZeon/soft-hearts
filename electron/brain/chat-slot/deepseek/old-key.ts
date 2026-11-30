// deep edition (after DeepSeek's key.ts, C-437): the old deep clone kept its DeepSeek API key encrypted in `settings.json`
// (`deepseekApiKeyEncrypted`). At the first start of this version it moves, once, into the shared key entry's file
// (`<profile>/deepseek-key.json`, electron/brain/agent-key/service.ts: `{ version: 1, keyEncrypted }`, safeStorage). A key file of
// our own, even a cleared one, means the old field was already considered: it is never read again. Nothing here writes a key in
// plaintext or says it anywhere; the old field itself is left as it was (the settings store owns that file).
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../../foundation/atomic-file';
import { AgentKeyService, agentKeyFile, usableAgentKey, type SecretBox } from '../../agent-key';

/** The old deep clone's encrypted field in its settings.json. */
export const OLD_DEEP_KEY_FIELD = 'deepseekApiKeyEncrypted';

export interface OldKeyOptions {
  /** The profile folder. */
  readonly directory: string;
  readonly secret: SecretBox;
  /** The edition file's direct agent id (`deepseek`: the file is deepseek-key.json). */
  readonly agent?: string;
  readonly writeAtomic?: AtomicFileWriter;
  readonly now?: () => number;
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await readFile(file, 'utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

/** The once-only move. Never throws into startup; `moved` only when a usable key landed in the new file. */
export async function migrateOldDeepKey(options: OldKeyOptions): Promise<{ moved: boolean }> {
  const write = options.writeAtomic ?? atomicWriteFile;
  const file = path.join(options.directory, agentKeyFile(options.agent ?? 'deepseek'));
  try {
    if (await readJson(file)) return { moved: false };
    const encoded = (await readJson(path.join(options.directory, 'settings.json')))?.[OLD_DEEP_KEY_FIELD];
    if (typeof encoded !== 'string' || !encoded) return { moved: false };
    const now = new Date((options.now ?? Date.now)()).toISOString();
    let key: string | null = null;
    if (options.secret.isEncryptionAvailable()) {
      try { key = usableAgentKey(options.secret.decryptString(Buffer.from(encoded, 'base64'))); } catch { key = null; }
    }
    await mkdir(options.directory, { recursive: true });
    // Unusable on this machine: marked as read (no key in it) so a later start does not try again.
    if (!key) { await write(file, JSON.stringify({ version: 1, oldSettingsReadAt: now, updatedAt: now }, null, 2)); return { moved: false }; }
    // Saved by the shared key entry itself (it encrypts and owns the file: data map row agent-key, never carried).
    await new AgentKeyService({ agent: options.agent ?? 'deepseek', wanted: true, directory: options.directory, secret: options.secret, packaged: true, writeAtomic: write,
      now: options.now }).save(key);
    return { moved: true };
  } catch { return { moved: false }; }
}
