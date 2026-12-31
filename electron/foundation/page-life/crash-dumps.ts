// A page that dies leaves a small technical file on this computer (docs/claude/2026-12-21-page-comes-back.md), so the next death can be explained.
// Before 2026-12-21 the app started no crash reporter: the first evening's death left nothing but "the page is gone".
// Never sent anywhere (uploadToServer is false and no address exists). A dump may hold a few words that were on the thread's stack, so it
// stays in the profile, is listed in the data map (row crash-dumps) and only the newest few are kept.
import { readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';

export const CRASH_DUMPS_KEPT = 3;

export interface CrashReporterLike { start(options: { uploadToServer: false; submitURL: ''; compress: false; ignoreSystemCrashHandler: false }): void }

/** Once, before the app is ready and after its profile is set. */
export function startCrashDumps(reporter: CrashReporterLike): void {
  try { reporter.start({ uploadToServer: false, submitURL: '', compress: false, ignoreSystemCrashHandler: false }); } catch { /* the app starts all the same */ }
}

/** Keeps the newest dumps under the crash folder (`reports/` on Windows, `pending/` and `completed/` on macOS); returns how many it removed. */
export function pruneCrashDumps(directory: string, keep = CRASH_DUMPS_KEPT): number {
  const dumps: { file: string; at: number }[] = [];
  const look = (folder: string, depth: number): void => {
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) { if (depth > 0) look(file, depth - 1); }
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.dmp')) try { dumps.push({ file, at: statSync(file).mtimeMs }); } catch { /* gone meanwhile */ }
    }
  };
  look(directory, 1);
  let removed = 0;
  for (const { file } of dumps.sort((a, b) => b.at - a.at).slice(Math.max(0, keep))) try { unlinkSync(file); removed++; } catch { /* still being written: the next prune takes it */ }
  return removed;
}
