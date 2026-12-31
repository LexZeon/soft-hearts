/** The permission bundle on the profile file it is kept in (entry-store.ts): what it saves, and what it learns when a file that could not be opened at the start opens. No Electron import. */
import type { UnboundEntryStore } from './entry-store';
import { PermissionBundle, type BundlePorts } from './permission-bundle';

/** A file held by another program is looked at again this often, also when nobody goes out: a session of a run that died is put back as soon as it can be read. */
export const HELD_AGAIN_MS = 30_000;
const everyWhile = (ms: number, run: () => void): (() => void) => { const timer = setInterval(run, ms); timer.unref?.(); return () => clearInterval(timer); };

export async function createEntryBundle(store: UnboundEntryStore, ports: Omit<BundlePorts, 'save' | 'saveOff' | 'open'> & Partial<Pick<BundlePorts, 'save'>>, every = everyWhile): Promise<PermissionBundle> {
  const record = await store.ready;
  const bundle: PermissionBundle = new PermissionBundle({
    save: session => store.setSession(() => bundle.toWrite(session)), saveOff: (off, unsure) => store.setOff(off, unsure), open: () => store.open(), ...ports,
  }, record.session, record.off, record.unsure);
  store.onOpened = found => bundle.found(found);
  if (store.held) { const stop = every(HELD_AGAIN_MS, () => { void store.open().then(open => { if (open) stop(); }); }); }
  return bundle;
}
