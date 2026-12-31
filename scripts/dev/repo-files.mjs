// The files a repository check looks at, by folder.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Every file under `folders` of `root`, as `src/cards/x.ts`. In a repository (or one of its worktrees): the tracked and the new ones, not the
 * ignored. A package is built from a frozen copy that is no repository; git lists nothing there (it stands in an ignored folder of the real one),
 * and a check that asked git had looked at nothing (2026-12-25: the size check stopped a package). In such a copy every file on disk is source.
 */
export function repoFiles(root, folders) {
  if (fs.existsSync(path.join(root, '.git'))) {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', ...folders], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return out.split('\0').map(file => file.replace(/\\/g, '/')).filter(Boolean);
  }
  const under = folder => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true }); } catch { return []; }
    return entries.flatMap(entry => entry.isDirectory() ? (entry.name === 'node_modules' ? [] : under(`${folder}/${entry.name}`)) : entry.isFile() ? [`${folder}/${entry.name}`] : []);
  };
  return folders.flatMap(folder => under(folder.replace(/\/+$/, ''))).sort();
}
