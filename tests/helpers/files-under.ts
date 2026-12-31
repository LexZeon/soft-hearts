import { existsSync, type Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';

/**
 * Every plain file under `directory`, folders inside included; none when the directory itself is not there. Read while something is still being deleted,
 * one listing can fail half-way (a folder it had seen is gone): that is not "empty", so it is read again. A `.catch(() => [])` there once said
 * "every screenshot is gone" while they were still going (2026-12-26), and would say the same if they stayed.
 */
export async function filesUnder(directory: string): Promise<Dirent[]> {
  for (let attempt = 1; ; attempt++) {
    try { return (await readdir(directory, { recursive: true, withFileTypes: true })).filter(item => item.isFile()); }
    catch (error) {
      if (!existsSync(directory)) return [];
      if (attempt === 500) throw error;
      await new Promise(resolve => setImmediate(resolve));
    }
  }
}
