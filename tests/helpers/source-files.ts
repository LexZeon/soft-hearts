import { readdirSync } from 'node:fs';

/**
 * Every file under these folders of the project, as `src/cards/x.ts`, sorted. For tests that read the app's own source. Not `git ls-files`:
 * a package is built from a frozen copy that is not a repository, and there git lists nothing, so the test is red (or checks nothing).
 */
export function sourceFiles(...folders: string[]): string[] {
  const under = (folder: string): string[] => readdirSync(folder, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? under(`${folder}/${entry.name}`) : entry.isFile() ? [`${folder}/${entry.name}`] : []);
  return folders.flatMap(under).sort();
}
