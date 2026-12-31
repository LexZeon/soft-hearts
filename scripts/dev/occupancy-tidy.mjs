// Self-healing for our lines on the bridge's 真机占用.md (2026-11-16). A heavy job that is killed (sub-agent stopped, session
// interrupted) leaves its "Claude 重活 pid N（scripts/dev/presence.mjs）" line behind, and Codex then waits for hours. A line is
// stale when its process is gone, when the process with that pid was born after the line was written (pids are reused), or when it is
// older than 12 hours. Only lines that start with "Claude 重活 pid" are ever touched; everything else, including line endings, stays byte for byte.
// 2026-12-27: the birth time replaces a guess from the command line ("is it ours?"): a job begun by a relative path, or in another copy of
// the repository, counted as a stranger's and lost its line while it ran.
import { execFileSync } from 'node:child_process';

export const HEAVY_LINE = /^Claude 重活 pid (\d+)（scripts\/dev\/presence\.mjs）/u;
export const MAX_LINE_AGE_MS = 12 * 60 * 60_000;
/** A line states its minute only, and its process is there before it: a process born later than this after that minute has the pid of a dead one. */
export const BORN_AFTER_MS = 90_000;

/** When these processes were born: Map pid → ms | null (alive, not told); a missing pid is gone. Throws when it cannot ask. No command line is read. */
export function readBirths(pids, run = execFileSync) {
  const ids = [...new Set(pids)].filter(Number.isSafeInteger);
  const map = new Map();
  if (!ids.length) return map;
  const script = `Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { $at = ''; try { $at = [DateTimeOffset]::new($_.StartTime).ToUnixTimeMilliseconds() } catch {}; "$($_.Id)\`t$at" }; exit 0`;
  const out = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  for (const row of String(out).split(/\r?\n/)) {
    const [pid, at] = row.split('\t');
    if (/^\d+$/.test(pid)) map.set(Number(pid), /^\d+$/.test(at?.trim() ?? '') ? Number(at) : null);
  }
  return map;
}

/** The start time a line states in its second field ("2026-11-16 03:05 -08:00"), in ms; null when it is not readable. */
export function lineStart(line) {
  const match = /^[^｜]*｜\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?\s*(Z|[+-]\d{2}:\d{2})?/u.exec(line);
  if (!match) return null;
  const at = Date.parse(`${match[1]}T${match[2]}:00${match[3] ?? ''}`);
  return Number.isFinite(at) ? at : null;
}

/**
 * Our stale lines. `lookup(pids)` returns Map pid → birth in ms (null = alive, not told); a pid missing from the map is gone. When the
 * lookup throws, only the age rule applies. The lookup takes a second or more: whoever writes the file reads it again after this.
 */
export function staleLines(text, { now = Date.now(), lookup = readBirths, maxAgeMs = MAX_LINE_AGE_MS } = {}) {
  const heavy = String(text).split(/\r?\n/).flatMap(line => { const found = HEAVY_LINE.exec(line); return found ? [{ line, pid: Number(found[1]), start: lineStart(line) }] : []; });
  if (!heavy.length) return [];
  let births = null;
  try { births = lookup(heavy.map(one => one.pid)); } catch { births = null; }
  return heavy.filter(({ pid, start }) => {
    if (start !== null && now - start > maxAgeMs) return true;
    if (!births) return false;
    if (!births.has(pid)) return true;
    const born = births.get(pid);
    return born !== null && start !== null && born > start + BORN_AFTER_MS;
  }).map(one => one.line);
}

/** The file without these lines; the separators are kept as they are. */
export function withoutLines(text, lines) {
  const parts = String(text).split(/(\r?\n)/), gone = new Set(lines); // text, separator, text, …
  if (!gone.size) return String(text);
  const kept = [];
  for (let index = 0; index < parts.length; index += 2) if (!gone.has(parts[index])) { kept.push(parts[index]); if (index + 1 < parts.length) kept.push(parts[index + 1]); }
  return kept.join('');
}

/** Both at once, for a text nobody else writes. Returns { text, removed: [line…] }. */
export function tidyOccupancy(text, options = {}) {
  const removed = staleLines(text, options);
  return { text: withoutLines(text, removed), removed };
}
