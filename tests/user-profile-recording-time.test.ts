// I-287 step 1b2: the 「允许记录」 switch file (user-profiles/recording.json) also keeps when the choice last flipped the switch, so her day knows where
// an off stretch began across a restart. Only a field added: same version, a file without it reads as before; the same choice again does not move it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UserProfileStore, type UserProfileScope } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';

const a: UserProfileScope = { characterId: 'char-a', providerScope: 'p' };
const b: UserProfileScope = { characterId: 'char-b', providerScope: 'p' };

async function withDir(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-rec-time-'));
  try { await run(path.join(dir, 'profiles')); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } // a click is still written after dispose
}

test('the switch keeps when it last flipped: a real flip moves the time, the same choice again does not, and it survives a restart', () => withDir(async dir => {
  let now = 1_000;
  const s = new UserProfileStore(dir, { now: () => now });
  assert.equal(s.recordingChoice(), null, 'nothing read yet');
  await s.activate(a);
  assert.equal(s.recordingChoice(), null, 'never chosen');
  now = 2_000; s.setEnabled(true); await s.settled();
  assert.deepEqual(s.recordingChoice(), { on: true, at: 2_000 });
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'recording.json'), 'utf8')), { version: 1, on: true, at: 2_000 });
  now = 3_000; s.setEnabled(true); await s.settled();
  assert.deepEqual(s.recordingChoice(), { on: true, at: 2_000 }, 'on again is not a flip');
  now = 4_000; s.setEnabled(false); await s.settled();
  assert.deepEqual(s.recordingChoice(), { on: false, at: 4_000 });
  await s.activate(b);
  assert.deepEqual(s.recordingChoice(), { on: false, at: 4_000 }, 'the same for every character');
  s.dispose();
  const again = new UserProfileStore(dir, { now: () => 9_000 });
  await again.activate(b);
  assert.deepEqual(again.recordingChoice(), { on: false, at: 4_000 }, 'after a restart');
  again.dispose();
}));

test('a switch file from before the time existed reads as before, with no time; a broken time is no time', () => withDir(async dir => {
  const first = new UserProfileStore(dir); await first.activate(a); first.setEnabled(true); await first.settled(); first.dispose();
  await writeFile(path.join(dir, 'recording.json'), JSON.stringify({ version: 1, on: true }) + '\n');
  const old = new UserProfileStore(dir);
  assert.equal((await old.activate(a))?.enabled, true);
  assert.deepEqual(old.recordingChoice(), { on: true, at: null });
  old.dispose();
  for (const at of [-5, 1.5, 'soon', Number.MAX_SAFE_INTEGER + 2]) {
    await writeFile(path.join(dir, 'recording.json'), JSON.stringify({ version: 1, on: false, at }) + '\n');
    const odd = new UserProfileStore(dir);
    assert.equal((await odd.activate(a))?.enabled, false);
    assert.deepEqual(odd.recordingChoice(), { on: false, at: null }, String(at));
    odd.dispose();
  }
}));

test('the management surface hands the choice out read only; null before the profile is read or after it is closed', () => withDir(async dir => {
  const store = new UserProfileStore(dir, { now: () => 5_000 });
  const management = new UserProfileManagement(store, () => undefined);
  assert.equal(management.recordingChoice(), null);
  const view = await management.activate(a);
  assert.ok(view);
  const off = management.setEnabled({ scopeId: view.scopeId, generation: view.generation, revision: view.revision, enabled: false });
  assert.deepEqual(management.recordingChoice(), { on: false, at: null }, 'off was already the state: the choice is known, but it flipped nothing, so no time');
  management.setEnabled({ scopeId: off.scopeId, generation: off.generation, revision: off.revision, enabled: true });
  assert.deepEqual(management.recordingChoice(), { on: true, at: 5_000 });
  management.dispose();
  assert.equal(management.recordingChoice(), null);
}));
