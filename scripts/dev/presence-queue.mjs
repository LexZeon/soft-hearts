// First come, first served for the heavy slot (2026-12-15). With the tray on "在" only one heavy job runs; the waiters used to poll
// every few seconds and whoever asked first after a release won, so a job that had waited an hour could lose to one that had just
// arrived. A waiter now writes a ticket and may take a free slot only when no older live ticket exists.
//
// Ticket: %USERPROFILE%\.claude-presence\queue\<pid>.json  =  { "pid": 123, "label": "full test suite", "since": "2026-12-15T09:00:00.000Z", "procStart": 1765789200000 }
//   since      ISO time the waiter first had to queue (order: since, then pid).
//   tree, beside  the waiter's folder and whether it only reads it (optional, presence-tree.mjs): with "不在" only these two decide.
//   procStart  the waiter's own process start time in epoch ms, the same identity check slots use; optional. A reused pid never counts.
//   The file itself is the heartbeat: the waiter rewrites it every poll. A ticket whose process cannot be identified now (no procStart, or
//   its start time cannot be read) and that nobody rewrote for TICKET_STALE_MS is a waiter that is gone (presence-stale.mjs); a live waiter
//   whose ticket was swept that way writes it again on its next poll, with its first since.
// Any worker (another repo's clone, Codex's offline job) joins by writing the same file, rewrites it at least every TICKET_STALE_MS, and
// takes the slot (slots/<pid>.json, see presence.mjs) only when no older live ticket exists; it deletes its ticket when it takes the slot,
// on every exit path, and while it cannot read the queue (DeepSeek c598 item 4: a waiter that could not tell kept its ticket, and a
// free slot stayed empty for everyone).
// "不在": no limit across folders; the jobs of one folder queue the same way among themselves. A queue folder that cannot be listed is "cannot tell" (the caller withdraws its ticket and backs off).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { TICKET_STALE_MS } from './presence-stale.mjs';

export const QUEUE_SUBDIR = 'queue';

const sinceMs = ticket => { const value = Date.parse(ticket.startedAt ?? ''); return Number.isFinite(value) ? value : Infinity; }; // unreadable: still being written, so newest

/**
 * Live tickets older than ours (ours is { pid, since } with since in ms; a waiter that has no ticket yet passes "now").
 * `list` is liveSlots bound to the queue folder: it drops dead and reused-pid tickets and throws, when strict, on an unreadable folder.
 * A folder that does not exist yet is an empty queue, not "cannot tell".
 */
export function olderTickets(list, { dir, pid, since }) {
  let tickets;
  try { tickets = list({ dir, except: pid, strict: true, sub: QUEUE_SUBDIR, heartbeatMs: TICKET_STALE_MS }); } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  return tickets.filter(ticket => sinceMs(ticket) < since || (sinceMs(ticket) === since && ticket.pid < pid)).sort((a, b) => sinceMs(a) - sinceMs(b) || a.pid - b.pid);
}

/**
 * Write our ticket; returns { since (ms), refresh, leave }. `refresh` writes it again (the heartbeat; also brings back a ticket a reader swept).
 * Both throw when the folder cannot be written (the caller treats that as "cannot tell").
 */
export function joinQueue(label, { dir, pid, now = new Date(), procStart, about = {} }) {
  const folder = path.join(dir, QUEUE_SUBDIR);
  const file = path.join(folder, pid + '.json');
  const body = JSON.stringify({ pid, label, since: now.toISOString(), ...(procStart === undefined ? {} : { procStart }), ...about }) + '\n';
  const write = () => { mkdirSync(folder, { recursive: true }); writeFileSync(file, body); };
  write();
  return { since: now.getTime(), refresh: write, leave: () => { try { rmSync(file, { force: true }); } catch { /* Swept by the next reader. */ } } };
}

/** Run `leave` when the process ends or is signalled; returns the function that takes the hooks off again. */
export function leaveOnExit(leave, proc = process) {
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const onExit = () => leave();
  const handlers = signals.map(signal => [signal, () => { leave(); off(); try { proc.kill(proc.pid, signal); } catch { proc.exit(1); } }]);
  const off = () => { proc.removeListener('exit', onExit); for (const [signal, handler] of handlers) proc.removeListener(signal, handler); };
  proc.on('exit', onExit);
  for (const [signal, handler] of handlers) proc.on(signal, handler);
  return off;
}
