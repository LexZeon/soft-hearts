// Outside exam, question 5: after the user takes a name back, is the word anywhere in her relationship folder? And what of the two new marks
// is written whatever 「允许记录」 says? A temp folder, made-up names, no profile. Run: tsx scripts/dev/knows-its-off-exam/privacy.ts
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RelationshipHost } from '../../../electron/memory/relationship/host';

const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-off-exam-'));
const dump = async (dir: string): Promise<string> => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(async entry =>
  entry.isDirectory() ? dump(path.join(dir, entry.name)) : `--- ${path.relative(directory, path.join(dir, entry.name))}\n${await readFile(path.join(dir, entry.name), 'utf8')}\n`))).join('');
try {
  const journal: unknown[] = [];
  const host = new RelationshipHost({ directory, developerMode: () => true, journal: (_id, entry) => journal.push(entry) });
  await host.setNickname('c1', '阿栗');
  await host.noteHerNickname('c1', '糯米');
  await host.setNickname('c1', null);
  await host.removeHerNickname('c1', '糯米');
  await new Promise(resolve => setTimeout(resolve, 300));
  const files = await dump(directory);
  console.log('names in folder after removing:', ['阿栗', '糯米'].filter(name => files.includes(name)), 'in journal:', ['阿栗', '糯米'].filter(name => JSON.stringify(journal).includes(name)));
  console.log('untold', JSON.stringify(host.names.untold('c1')));
  host.names.heard('c1'); host.names.sawScreen('c1', Date.now());
  await new Promise(resolve => setTimeout(resolve, 300));
  console.log(await dump(directory));
} finally { await rm(directory, { recursive: true, force: true }); }
