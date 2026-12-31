// DeepSeek review c638 item 18: a power cut while the conversion wrote "saving began" left an empty marker; the next start read it as "never began",
// removed the backup, and left the half of the new character that was already saved. Real stores, a fake Claude, a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { relationshipFileName } from '../electron/memory/relationship/store';
import { ALL_KEPT, makeFixture, providerScope, withDirectory } from './helpers/convert-fixture';

const NEW = '00000000-1111-4222-8333-444444444444', BACKUP = '20261224T120000Z-job1';
const there = (file: string) => stat(file).then(() => true, () => false);

for (const [what, commit, job, bundle, known] of [
  ['the job marker names the new card', '', { newId: NEW, providerScope }, null, true],
  ['a job marker of the version before: the staged bundle names her', '{"newId":"000', {}, { newId: NEW, providerScope }, true],
  ['nothing says who she was', '', {}, null, false],
] as const) test(`a damaged commit marker, ${what}: the backup stays`, async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory), root = path.join(directory, 'character-convert');
  await fixture.companion.relationship.adopt(NEW, { ...(await fixture.companion.relationship.snapshot(fixture.sourceId)), backfilled: [] });
  const staging = path.join(root, 'staging', 'job-1'), backup = path.join(root, 'backups', BACKUP);
  await mkdir(staging, { recursive: true }); await mkdir(backup, { recursive: true }); await writeFile(path.join(backup, 'characters.json'), '{}');
  await writeFile(path.join(staging, 'job.json'), JSON.stringify({ backup: BACKUP, made: [], ...job }));
  if (bundle) await writeFile(path.join(staging, 'bundle.json'), JSON.stringify(bundle));
  await writeFile(path.join(staging, 'commit.json'), commit);
  await fixture.service.ensureRecovered();
  assert.equal(await there(path.join(backup, 'characters.json')), true, 'the backup is still there');
  assert.equal(await there(path.join(directory, 'relationship', relationshipFileName(NEW))), !known, known ? 'the half that was saved is taken back' : 'nothing is removed on a guess');
  assert.equal(await there(staging), !known, 'the marker goes only when what it guards is settled');
}));

test('the markers of a running conversion: the job marker names the backup and the new card before anything is translated', async () => withDirectory(async directory => {
  let seen: Record<string, unknown> | null = null;
  const fixture = await makeFixture(directory, { model: async () => {
    const staging = path.join(directory, 'character-convert', 'staging'), [folder] = await readdir(staging);
    seen ??= JSON.parse(await readFile(path.join(staging, folder!, 'job.json'), 'utf8')) as Record<string, unknown>;
    throw new Error('stopped');
  } });
  await fixture.service.start({ characterId: fixture.sourceId, language: 'en', names: ALL_KEPT }); await fixture.service.idle();
  assert.deepEqual(Object.keys(seen!).sort(), ['backup', 'made', 'newId', 'providerScope']);
  assert.equal(seen!.providerScope, providerScope); assert.equal(typeof seen!.newId, 'string');
}));
