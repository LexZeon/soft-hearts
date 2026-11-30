// T-654 (b) (Codex audit of every path a key takes, 2026-11-26; docs/claude/2026-11-27-codex-five-audits.md): a development profile seeded
// from stable copies settings.json; when the Local State key that decrypts it is missing, the seed says the keys need filling in again
// (secretsNeedReentry). Drama 3's key has its own ciphertext field (ttsFishApiKeyEncrypted, I-070), which the check did not list, so a
// profile with only Drama 3 configured got no "fill the key in again" hint. Synthetic profiles in a temporary folder only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { seedProfile } from '../scripts/lib/desktop-profiles.mjs';

test('a profile with only Drama 3\'s key and no Local State is reported as needing re-entry', async () => {
  const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'soft-cx654-profiles-')));
  try {
    const stable = path.join(temporary, 'stable'), target = path.join(temporary, 'dev');
    await mkdir(stable, { recursive: true }); await mkdir(target);
    await writeFile(path.join(stable, 'settings.json'), JSON.stringify({ tts: { provider: 'fish' }, ttsFishApiKeyEncrypted: 'Y3g2NTQtc3ludGhldGlj' }));
    const summary = await seedProfile(stable, target);
    assert.deepEqual({ encryptedSettings: summary.encryptedSettings, secretKey: summary.secretKey, secretsNeedReentry: summary.secretsNeedReentry },
      { encryptedSettings: true, secretKey: false, secretsNeedReentry: true });
  } finally {
    assert.ok(path.basename(temporary).startsWith('soft-cx654-profiles-'));
    await rm(temporary, { recursive: true, force: true });
  }
});
