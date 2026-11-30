// T-654 (a) (Codex audit of every path a key takes, 2026-11-26; docs/claude/2026-11-27-codex-five-audits.md): an old settings.json gets the
// memory pin written back at its first load after 0.2.0 (I-222, memory-pin.ts). That first rewrite copied the file as it was, so plaintext
// key fields an old or hand-edited file carried (provider.apiKey, voiceInput.apiKey, tts.apiKey, tts.fishApiKey) and unknown fields whose
// names look like secrets were written back to disk, though a save never writes them (persist deletes the plaintext; the unknown-field
// rule refuses secret-like names). Now the first rewrite follows the save's rules: no plaintext key, no refused unknown field; the four
// ciphertext fields stay exactly as stored (even ones this machine cannot decrypt), the pin is added and ordinary unknown fields stay.
// Real SettingsStore in a temporary folder, synthetic placeholders only, no real key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SettingsStore } from '../electron/settings/settings';
import { withStoredMemoryPin } from '../electron/settings/memory-pin';
import { AssetRegistry } from '../electron/foundation/assets';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';

const PLAINTEXT = 'cx654-synthetic-plaintext-placeholder';
const CIPHER = 'Y3g2NTQtc3ludGhldGljLWNpcGhlcg==';
const secret = { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' };

async function withDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-cx654-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

/** A settings.json from before the pin (no provider.memoryModel) with plaintext key fields, ciphertext and two unknown fields. */
function oldFile(): Record<string, unknown> {
  const file = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, any>;
  file.provider = { kind: 'claude', baseUrl: DEFAULT_SETTINGS.provider.baseUrl, model: 'sonnet', apiKey: PLAINTEXT, futureMode: 'compact' };
  file.voiceInput = { ...(file.voiceInput ?? {}), apiKey: PLAINTEXT };
  file.tts = { ...(file.tts ?? {}), apiKey: PLAINTEXT, fishApiKey: PLAINTEXT };
  Object.assign(file, { apiKeyEncrypted: CIPHER, voiceInputApiKeyEncrypted: CIPHER, ttsApiKeyEncrypted: CIPHER, ttsFishApiKeyEncrypted: CIPHER });
  file.futureOptions = { accessToken: PLAINTEXT };
  file.futureHarmless = { level: 3 };
  return file;
}

test('the first pin write keeps no plaintext key and no secret-like unknown field; ciphertext, the pin and ordinary unknown fields stay', async () => withDirectory(async directory => {
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify(oldFile()));
  await new SettingsStore(directory, secret, new AssetRegistry(), undefined, () => {}).load();
  const text = await readFile(path.join(directory, 'settings.json'), 'utf8'), written = JSON.parse(text);
  assert.equal(written.provider.memoryModel, 'sonnet', 'the pin is written (I-222)');
  assert.ok(!text.includes(PLAINTEXT), 'no plaintext key and no secret-like unknown field is written back');
  for (const key of ['apiKeyEncrypted', 'voiceInputApiKeyEncrypted', 'ttsApiKeyEncrypted', 'ttsFishApiKeyEncrypted'])
    assert.equal(written[key], CIPHER, `${key} stays as stored, though this machine cannot decrypt it`);
  assert.equal(written.provider.futureMode, 'compact', 'an ordinary unknown field stays (keep-unknown-fields)');
  assert.deepEqual(written.futureHarmless, { level: 3 });
  assert.equal(written.futureOptions, undefined);
}));

test('withStoredMemoryPin: the pin added, the four plaintext key fields gone, everything else as it was', () => {
  const raw = { provider: { kind: 'claude', model: 'haiku', apiKey: PLAINTEXT }, voiceInput: { baseUrl: 'http://127.0.0.1:9', apiKey: PLAINTEXT },
    tts: { provider: 'fish', apiKey: PLAINTEXT, fishApiKey: PLAINTEXT, fishVoiceId: 'g6' }, ttsFishApiKeyEncrypted: CIPHER, persona: 'p' };
  const out = withStoredMemoryPin(raw, 'haiku');
  assert.deepEqual(out, { provider: { kind: 'claude', model: 'haiku', memoryModel: 'haiku' }, voiceInput: { baseUrl: 'http://127.0.0.1:9' },
    tts: { provider: 'fish', fishVoiceId: 'g6' }, ttsFishApiKeyEncrypted: CIPHER, persona: 'p' });
  assert.equal((raw.provider as { apiKey?: string }).apiKey, PLAINTEXT, 'the stored object is not changed');
});
