/**
 * What is known about what the user turned off while she was out, when the file that says so (entry-store.ts) could not be read
 * (docs/claude/2026-12-25-readings-held.md), and how it joins this run once the file opens. Pure; the store and the bundle both use it.
 */
import { BUNDLE_ITEMS, PERSISTENT_ITEMS, type BundleItem, type BundleSession } from './bundle-list';

/** `off`: turned off by the user. `unsure`: not known; not turned on for the user, like `off`, and said as what it is. */
export interface KnownOff { off: readonly BundleItem[]; unsure: readonly BundleItem[] }

/** The file opened: what this run knows by itself (the user switched it) stands; about the rest the file is asked. */
export function joinOff(file: KnownOff, run: KnownOff): { off: BundleItem[]; unsure: BundleItem[] } {
  const asked = (item: BundleItem) => run.unsure.includes(item);
  return { off: BUNDLE_ITEMS.filter(item => run.off.includes(item) || (asked(item) && file.off.includes(item))),
    unsure: BUNDLE_ITEMS.filter(item => asked(item) && file.unsure.includes(item)) };
}

/**
 * The session to write while one of a run that died while she was out has not been put back yet: what outlives a restart (only the face check) and was
 * turned on then stays in it, so a new session (or none) never takes its place.
 */
export function withLeftover(session: BundleSession | null, leftover: BundleSession | null): BundleSession | null {
  const owed = leftover ? leftover.attempted.filter(item => PERSISTENT_ITEMS.includes(item) && !leftover.touched.includes(item)) : [];
  if (!leftover || !owed.length) return session;
  return session ? { ...session, attempted: [...new Set([...session.attempted, ...owed])] } : { ...structuredClone(leftover), attempted: owed };
}
