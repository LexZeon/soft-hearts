// What a cut-off write left behind goes at the start of the next run (docs/claude/2026-12-25-readings-leftovers.md). A process killed
// between writing `<file>.<id>.tmp` and renaming it leaves the whole text there for good: deleting a memory or a character never touched it,
// and backups carried it along. Run once, by the process that holds the profile, before any store saves (electron/wiring/ready-wiring.ts).
//  - Only the folders the data map names, only names our writers make (shared/foundation/temp-names.mjs), for a file the data map names there.
//  - Regular files only; no link is followed (folders are entered only when they are folders themselves); nothing is removed recursively.
//  - The file it was written for is there: the temporary goes. It is not: this may be the only copy, so it is kept as
//    `<file>.cut-off-<time>` (a row of the data map), beside where it belongs, the way a file that cannot be used is.
// Not swept: her shared folder and her own folders (the user's places, outside our hands), the recycle bin's entries (the bin sweeps its
// own), the chat working folder, downloaded components and motions.
import { lstatSync, readdirSync, renameSync, unlinkSync, type Stats } from 'node:fs';
import path from 'node:path';
import { leftoverOf } from '../../shared/foundation/temp-names.mjs';
import { DATA_MAP } from './data-map';
import type { DataStoreRow } from './data-map-types';

/** Files of ours whose data map row names only their folder. */
const INSIDE_A_FOLDER = [
  'our-things/*/*.png', 'our-things/*/*.jpg', 'character-stickers/index.json',
  'character-convert/staging/*/job.json', 'character-convert/staging/*/bundle.json', 'character-convert/staging/*/commit.json',
];

/** Folder pattern ('*': any one folder) to the file names written there. */
function sweptFolders(): Map<string, RegExp[]> {
  const rows: readonly DataStoreRow[] = DATA_MAP;
  const paths = [...rows.filter(row => row.scope !== 'outside-profile').flatMap(row => row.paths), ...INSIDE_A_FOLDER];
  const folders = new Map<string, RegExp[]>();
  for (const pattern of paths) {
    const parts = pattern.split('/'), name = parts.pop()!, folder = parts.join('/');
    if (/^\*+$/u.test(name) || folder.includes('**') || name.includes('.unreadable-') || pattern === 'recycle-bin/*/*.json') continue;
    const test = new RegExp(`^${name.split('*').map(text => text.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')).join('.*')}$`, 'u');
    folders.set(folder, [...folders.get(folder) ?? [], test]);
  }
  return folders;
}

const look = (file: string): Stats | null => { try { return lstatSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; } };

/** The real folders under `root` that match, as '/'-separated prefixes. */
function matching(root: string, pattern: string): string[] {
  let found = [''];
  for (const part of pattern ? pattern.split('/') : []) {
    found = found.flatMap(prefix => {
      try {
        if (part !== '*') return lstatSync(path.join(root, prefix, part)).isDirectory() ? [`${prefix}${part}/`] : [];
        return readdirSync(path.join(root, prefix), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => `${prefix}${entry.name}/`);
      } catch { return []; }
    });
  }
  return found;
}

/** Synchronous, so that nothing of this run can be writing while it looks. Never throws: what cannot be handled stays for the next start. */
export function sweepLeftoverTemps(root: string, now: number = Date.now()): { removed: number; kept: number } {
  const done = { removed: 0, kept: 0 };
  for (const [pattern, names] of sweptFolders()) {
    for (const prefix of matching(root, pattern)) {
      let entries;
      try { entries = readdirSync(path.join(root, prefix), { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const left = leftoverOf(prefix + entry.name);
        if (!left || !names.some(test => test.test(left.real.slice(prefix.length)))) continue;
        const file = path.join(root, prefix, entry.name), real = path.join(root, left.real);
        try {
          if (left.gone || look(real)) { unlinkSync(file); done.removed++; continue; }
          let at = now;
          while (look(`${real}.cut-off-${at}`)) at++; // a rename would write over one set aside earlier
          renameSync(file, `${real}.cut-off-${at}`);
          done.kept++;
        } catch { /* held or denied: the next start tries again */ }
      }
    }
  }
  return done;
}
