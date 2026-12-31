// When an entry of the heavy-job folders (a running job's slot, a waiter's ticket) whose process cannot be identified now is stale
// (DeepSeek c598 item 4). Pure: the caller (liveSlots in presence.mjs) has already dropped dead PIDs (a dead PID is dead whatever its
// procStart) and PIDs seen to belong to another process; what is left is a live PID whose start time was not written, or could not be read
// this time (no PowerShell, a timeout, no rights). That must never block for ever: a PID reused by an unrelated process would hold the
// one heavy slot, or the head of the queue, while the reader stays broken.
//   slots    by age: startedAt (or the file's time) older than maxAgeMs (MAX_UNIDENTIFIED_SLOT_AGE_MS, 6 h: far beyond any real job).
//   tickets  by heartbeat: the waiter rewrites its ticket every poll, so a file not rewritten for heartbeatMs (TICKET_STALE_MS) is a
//            waiter that is gone. A waiter can wait longer than any job runs, so its age since queuing says nothing. A live waiter whose
//            ticket was swept (it slept, it was blocked) writes it again on its next poll, keeping its place (its first since).

/** A waiter rewrites its ticket at least every poll (5 s, plus a start-time read of at most 8 s): two minutes is many missed polls. */
export const TICKET_STALE_MS = 2 * 60_000;

/**
 * Whether an entry nobody can identify now is stale. `info` is the parsed file ({ startedAt } for slots, { since } for tickets); `modified()`
 * reads the file's modification time in ms (it may throw: the file is gone, so not stale here; the next reader sees it gone). `heartbeatMs`
 * set: judged by the file's time (tickets); otherwise by its start (slots).
 */
export function unidentifiedStale(info, { now, maxAgeMs, heartbeatMs = null, modified }) {
  const read = () => { try { return modified(); } catch { return now; } };
  if (Number.isFinite(heartbeatMs) && heartbeatMs > 0) return now - read() > heartbeatMs;
  let startedAt = Date.parse(info?.startedAt ?? info?.since ?? '');
  if (!Number.isFinite(startedAt)) startedAt = read();
  return now - startedAt > maxAgeMs;
}
