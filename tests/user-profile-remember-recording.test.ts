import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { ProfileViewGate } from '../src/memory/ProfileViewGate';
import os from 'node:os';
import path from 'node:path';
import { RECORDING_ON_MARKER, UserProfileStore, userProfileScopeId, type UserProfileScope } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';

const a: UserProfileScope = { characterId: 'char-a', providerScope: 'p' };
const b: UserProfileScope = { characterId: 'char-b', providerScope: 'p' };

async function withDir(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-p001-'));
  try { await run(path.join(dir, 'profiles')); } finally { await rm(dir, { recursive: true, force: true }); }
}
const fresh = (dir: string) => new UserProfileStore(dir);

test('a blocked recording.json cannot be reported saved before quitting', () => withDir(async dir => {
  const s = fresh(dir);
  await s.activate(a); s.setEnabled(true); await s.settled();
  const file = path.join(dir, 'recording.json'), held = file + '.held';
  await rename(file, held); await mkdir(file);
  const off = s.setEnabled(false);
  await s.settled();
  const stillOff = !s.diaryTicket(), warned = s.view().recordingUnsaved;
  s.dispose();
  await rmdir(file); await rename(held, file);
  const next = fresh(dir);
  await next.activate(a);
  const restartedOn = !!next.diaryTicket();
  next.dispose();
  assert.ok(stillOff);
  assert.ok(restartedOn, 'the test put back the last readable on choice');
  assert.equal(off.recordingUnsaved, undefined, 'not a failure at click time');
  assert.ok(warned, 'the failed write must be reported before quitting');
}));

for (const failure of ['choice', 'marker'] as const) test('off stays visible and retries a failed ' + failure, t => withDir(async dir => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let blocked = false, refused = 0;
  const atomic = { rename: async (...args: Parameters<typeof rename>) => {
    if (blocked) { refused++; throw Object.assign(Error('full'), { code: 'ENOSPC' }); }
    await rename(...args);
  } };
  const store = new UserProfileStore(dir, failure === 'choice' ? { choiceAtomic: atomic } : { atomic });
  const gate = new ProfileViewGate();
  let warnings = 0;
  const page = new UserProfileManagement(store, view => {
    if (view && 'recordingUnsaved' in view && view.recordingUnsaved) warnings++;
    gate.event(view);
  }, () => a);
  await page.activate(a);
  const toggle = (enabled: boolean) => {
    const { scopeId, revision, generation } = page.get()!;
    return page.setEnabled({ scopeId, revision, generation, enabled });
  };
  toggle(true); await store.settled();
  blocked = true;
  const off = toggle(false);
  assert.equal(off.enabled, false);
  assert.equal(store.diaryTicket(), null);
  await store.settled();
  assert.equal(off.recordingUnsaved, undefined);
  assert.equal(off.recordingSaving, true);
  assert.equal(refused, 1);
  const failed = page.get()!;
  assert.equal(page.get()?.recordingUnsaved, true);
  assert.equal(gate.view?.recordingUnsaved, true);
  assert.equal(gate.response(off.scopeId, off), false, 'the click response must not hide an actual failure');
  t.mock.timers.tick(5000); await store.settled();
  assert.equal(refused, 2);
  assert.equal(warnings, 1, 'notify only on the first failure');
  assert.equal(store.diaryTicket(), null);
  blocked = false;
  t.mock.timers.tick(5000); await store.settled();
  assert.equal(page.get()?.recordingUnsaved, undefined);
  assert.equal(gate.view?.recordingUnsaved, undefined);
  assert.equal(gate.response(off.scopeId, failed), false, 'a late failure cannot restore the warning');
  assert.equal(gate.response(off.scopeId, off), false, 'a late click cannot put a confirmed save back in flight');
  const disk = JSON.parse(await readFile(path.join(dir, 'profile-' + userProfileScopeId(a) + '.json'), 'utf8'));
  assert.deepEqual(disk.blocked, []);
  page.dispose();
  const again = fresh(dir);
  assert.equal((await again.activate(a))?.enabled, false);
  assert.equal(again.diaryTicket(), null);
  again.dispose();
}));

for (const full of [false, true]) test('C821: switching before the marker rename only warns for a failed choice, full=' + full, t => withDir(async dir => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let switched: Promise<unknown> | undefined, closing = false, outOfSpace = full, writes = 0, warnings = 0;
  const store = new UserProfileStore(dir, {
    atomic: { flush: async () => { if (closing) switched = page.activate(b); } },
    choiceAtomic: { rename: async (from, to) => {
      writes++;
      if (closing && outOfSpace) throw Object.assign(Error('full'), { code: 'ENOSPC' });
      await rename(from, to);
    } },
  });
  const page = new UserProfileManagement(store, view => {
    if (view && 'recordingUnsaved' in view && view.recordingUnsaved) warnings++;
  });
  const toggle = (enabled: boolean) => {
    const { scopeId, revision, generation } = page.get()!;
    page.setEnabled({ scopeId, generation, revision, enabled });
  };
  await page.activate(a);
  toggle(true); await store.settled();
  closing = true; toggle(false); await store.settled();
  assert.ok(switched, 'switched between writing the temporary marker and committing it');
  await switched;
  assert.equal(page.get()?.scopeId, userProfileScopeId(b));
  assert.equal(page.get()?.enabled, false);
  assert.equal(page.get()?.recordingUnsaved, full || undefined);
  assert.equal(warnings > 0, full);
  outOfSpace = false;
  t.mock.timers.tick(5000); await store.settled();
  assert.equal(writes, full ? 3 : 2);
  assert.equal(page.get()?.recordingUnsaved, undefined);
  assert.equal(page.get()?.recordingSaving, undefined);
  page.dispose();
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('profile-')), ['profile-' + userProfileScopeId(a) + '.json']);
  const again = fresh(dir);
  assert.equal((await again.activate(a))?.enabled, false);
  assert.equal((await again.activate(b))?.enabled, false);
  again.dispose();
}));

test('a late failed close cannot warn for a different close still writing', () => withDir(async dir => {
  let writes = 0, warnings = 0;
  const store = new UserProfileStore(dir, { choiceAtomic: { rename: async (from, to) => {
    if (++writes === 2) throw Error('full');
    await rename(from, to);
  } } });
  await store.activate(a);
  store.setEnabled(true); await store.settled();
  const changed = () => { if (store.view().recordingUnsaved) warnings++; };
  store.setEnabled(false, changed); store.setEnabled(true); store.setEnabled(false, changed);
  await store.settled();
  assert.equal(warnings, 0);
  assert.equal(store.view().enabled, false);
  assert.equal(store.view().recordingSaving, undefined);
  store.dispose();
}));

for (const queued of [true, false]) test('a newer choice retires an off write, queued retry ' + queued, t => withDir(async dir => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let writes = 0;
  const store = new UserProfileStore(dir, { choiceAtomic: { rename: async (from, to) => {
    if (++writes === 2) throw Error('full');
    await rename(from, to);
  } } });
  await store.activate(a);
  store.setEnabled(true); await store.settled();
  store.setEnabled(false);
  if (queued) await store.settled();
  store.setEnabled(true); await store.settled();
  t.mock.timers.tick(5000); await store.settled();
  assert.equal(writes, 3);
  assert.equal(store.view().recordingUnsaved, undefined);
  store.dispose();
  const again = fresh(dir);
  assert.equal((await again.activate(a))?.enabled, true);
  again.dispose();
}));

test('P-001: recording ON survives a restart; the switch itself stays instant', () => withDir(async dir => {
  const first = fresh(dir); await first.activate(a);
  assert.equal(first.setEnabled(true).enabled, true);
  await first.settled(); first.dispose();
  const second = fresh(dir);
  assert.equal((await second.activate(a))?.enabled, true);
  assert.ok(second.diaryTicket(), 'diary writer gate is open again');
  second.dispose();
}));

test('the switch follows the user across characters and restarts (default off, then always the last choice)', () => withDir(async dir => {
  const s = fresh(dir); await s.activate(a);
  assert.equal(s.view().enabled, false, 'default off');
  s.setEnabled(true); await s.settled();
  assert.equal((await s.activate(b))?.enabled, true, 'another character: the same choice');
  s.dispose();
  const again = fresh(dir);
  assert.equal((await again.activate(b))?.enabled, true, 'after a restart');
  again.setEnabled(false); await again.settled();
  assert.equal((await again.activate(a))?.enabled, false, 'turned off on one character: off on the others too');
  again.dispose();
  const third = fresh(dir);
  assert.equal((await third.activate(a))?.enabled, false, 'and after a restart');
  third.dispose();
}));

test('profiles from before the global switch keep their own value until the next click', () => withDir(async dir => {
  const s = fresh(dir); await s.activate(a); s.setEnabled(true); await s.settled(); s.dispose();
  await rm(path.join(dir, 'recording.json'));
  const old = fresh(dir);
  assert.equal((await old.activate(a))?.enabled, true, 'the per-character marker still decides');
  assert.equal((await old.activate(b))?.enabled, false, 'a never-set character is off');
  old.dispose();
}));

test('P-001: turning it off is remembered too and a never-set scope leaves no file', () => withDir(async dir => {
  const s = fresh(dir); await s.activate(a); s.setEnabled(false); await s.settled();
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('profile-')), [], 'no profile file for a never-set scope (only the choice itself)');
  s.setEnabled(true); await s.settled(); s.setEnabled(false); await s.settled();
  assert.equal((await s.activate(a))?.enabled, false);
  const file = path.join(dir, `profile-${userProfileScopeId(a)}.json`);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).blocked, [], 'the marker is gone again');
  s.dispose();
}));

test('P-001: an unreadable marker means off; the file keeps the old key set so an older build still reads it', () => withDir(async dir => {
  let s = fresh(dir); await s.activate(a); s.setEnabled(true); await s.settled();
  const file = path.join(dir, `profile-${userProfileScopeId(a)}.json`);
  const on = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(Object.keys(on), ['version', 'scopeId', 'revision', 'entries', 'blocked']);
  assert.deepEqual(on.blocked, [RECORDING_ON_MARKER]);
  await writeFile(file, JSON.stringify({ ...on, blocked: ['0'.repeat(64)] }));
  await rm(path.join(dir, 'recording.json')); s.dispose(); s = fresh(dir); // a profile from before the global switch: the per-scope marker decides
  assert.equal((await s.activate(b))?.enabled, false);
  assert.equal((await s.activate(a))?.enabled, false, 'some other fingerprint is not the marker');
  // A damaged marker makes the whole file unreadable (kept as is, as for any damaged profile); the switch is not on either.
  await writeFile(file, JSON.stringify({ ...on, blocked: [RECORDING_ON_MARKER.toUpperCase()] }));
  assert.equal((await s.activate(b))?.enabled, false);
  await assert.rejects(s.activate(a));
  assert.throws(() => s.view(), 'no profile is shown, so nothing is recorded');
  s.dispose();
}));

test('P-001: management off tells the app, and the off is what a restart sees', () => withDir(async dir => {
  const store = fresh(dir), forgot: string[] = [];
  const management = new UserProfileManagement(store, () => {}, () => a, { off: () => { forgot.push('off'); } });
  await management.activate(a);
  const ask = (enabled: boolean) => { const v = management.get()!; return management.setEnabled({ scopeId: v.scopeId, generation: v.generation, revision: v.revision, enabled }); };
  ask(true); await store.settled();
  ask(false); await store.settled();
  assert.deepEqual(forgot, ['off']);
  const again = fresh(dir);
  assert.equal((await again.activate(a))?.enabled, false);
  again.dispose(); management.dispose();
}));

test('P-001: quick on-off-on writes the last choice', () => withDir(async dir => {
  const s = fresh(dir); await s.activate(a);
  s.setEnabled(true); s.setEnabled(false); s.setEnabled(true); await s.settled();
  assert.equal((await s.activate(a))?.enabled, true);
  s.dispose();
}));

test('an unreadable recording.json is off for everyone, whatever the per-character marker says; the next click repairs it', () => withDir(async dir => {
  const s = fresh(dir); await s.activate(a); s.setEnabled(true); await s.settled(); s.dispose();
  await writeFile(path.join(dir, 'recording.json'), '{not json');
  const old = fresh(dir);
  assert.equal((await old.activate(a))?.enabled, false, 'her marker may be older than the last "off"');
  assert.equal((await old.activate(b))?.enabled, false, 'b never set: off');
  old.setEnabled(true); await old.settled(); old.dispose();
  const again = fresh(dir);
  assert.equal((await again.activate(a))?.enabled, true, 'the new click is remembered');
  again.dispose();
}));
