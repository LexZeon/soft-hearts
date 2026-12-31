// The names of what our own writers leave beside a file when a write is cut off (docs/claude/2026-12-25-readings-leftovers.md). One list,
// read by the start-up sweep (electron/foundation/leftover-temps.ts) and by the maintainer's profile backup, which does not copy them.
// Strict on purpose: a name is ours only as one writer really makes it, for the file that writer really writes. Anything else is left alone.

const HEX = '[0-9a-f]';
const UUID = `${HEX}{8}-${HEX}{4}-${HEX}{4}-${HEX}{4}-${HEX}{12}`;
const base = real => real.slice(real.lastIndexOf('/') + 1);
const one = (...names) => real => names.includes(base(real));
const pictures = real => /^our-things\/[^/]+\/[^/]+\.(?:png|jpg)$/u.test(real);

/** Each way of naming: the tail, and which files (their path inside the profile) are written that way. */
const STYLES = [
  // electron/foundation/atomic-file.ts, at-once.ts and the writers that copy their naming: any file of the profile.
  { tail: new RegExp(`\\.${UUID}\\.tmp$`, 'u'), of: () => true },
  // electron/memory/her-day/store-disk.ts takeFiles: moved aside to be deleted. Deleted words, whatever else is there.
  { tail: new RegExp(`\\.${UUID}\\.taking$`, 'u'), of: real => real.startsWith('her-day/'), gone: true },
  // electron/initiative/give/store.ts (pictures); electron/actions/motion-weights.ts until 2026-12-25.
  { tail: new RegExp(`\\.${HEX}{12}\\.tmp$`, 'u'), of: pictures },
  { tail: new RegExp(`\\.${HEX}{24}\\.tmp$`, 'u'), of: one('motion-tag-annotations.json') },
  // electron/memory/memory-recycle-bin.ts (until 2026-12-25) and electron/safety/agent-channel/credentials.ts (its token is made anew at every start).
  { tail: new RegExp(`\\.\\d{1,10}\\.${HEX}{8}\\.tmp$`, 'u'), of: one('settings.json', 'over.json') },
  { tail: new RegExp(`\\.\\d{1,10}\\.${HEX}{8}\\.tmp$`, 'u'), of: one('agent-channel.json'), gone: true },
  // electron/safety/agent-channel/interconnect.ts (until 2026-12-25), electron/profile.ts.
  { tail: /\.\d{1,10}\.\d{13}\.tmp$/u, of: one('interconnect.json') },
  { tail: /\.\d{1,10}\.tmp$/u, of: one('settings.json') },
  // One fixed name each: electron/mood/mood-file.ts, electron/safety/claude-tasks/ipc.ts (until 2026-12-25), electron/memory/app-session/host.ts.
  { tail: /\.tmp$/u, of: one('mood-state.json', 'claude-tasks.json', 'app-session.json', 'app-stop.json') },
  { tail: /\.now\.tmp$/u, of: one('app-session.json', 'app-stop.json') },
];

/**
 * What `relative` (a '/'-separated path inside the profile) is left over from: `real`, the file it was written for, and `gone`, true when
 * what it holds is never the only copy worth keeping. Null: not a name our writers make.
 */
export function leftoverOf(relative) {
  if (!relative.endsWith('.tmp') && !relative.endsWith('.taking')) return null;
  for (const style of STYLES) {
    const found = style.tail.exec(relative);
    if (!found) continue;
    const real = relative.slice(0, found.index);
    if (base(real) && style.of(real)) return { real, gone: style.gone === true };
  }
  return null;
}
