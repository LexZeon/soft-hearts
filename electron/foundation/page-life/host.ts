// PageLife (plan.ts) on a real window. Takes the window as a structure, so tests hand it a fake one.
import { PAGE_LIFE_KNOBS, PageLife, type PageLifeKnobs, type PageLifeRow } from './plan';

export interface PageContents {
  isDestroyed(): boolean;
  isDevToolsOpened(): boolean;
  forcefullyCrashRenderer(): void;
  readonly mainFrame: { executeJavaScript(code: string): Promise<unknown> };
  on(event: string, listener: (...args: any[]) => void): unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
}
export interface PageHostWindow { isDestroyed(): boolean; readonly webContents: PageContents }
export interface PageHostPorts {
  /** The app is closing: a page that ends now is not brought back. */
  closing(): boolean;
  /** Null: the window is not loaded again here (PageLifePorts.load). */
  load: (() => Promise<unknown>) | null;
  record(row: PageLifeRow): void;
  lost(): void;
  loaded?(): void;
  back(): void;
  stopped(): void;
  now?(): number;
  later?(run: () => void, ms: number): () => void;
  every?(run: () => void, ms: number): () => void;
  /** When pages of this kind ended lately, for a window that is made anew each time. */
  history?: { ends: number[] };
}
const watched = new WeakMap<object, PageLife>();
/** False while a watched page is not there to be handed anything: ended, not loaded (no process died), or on its way back. */
export function pageStands(contents: object): boolean { const life = watched.get(contents); return !life || life.phase === 'up'; }

/** Windows whose first load is still the start-up's to retry (start-load.ts): the watch does not load them meanwhile. */
const starting = new WeakSet<object>();
/** Until the returned call, this window's endings are left to the caller. */
export function holdForStart(contents: object): () => void { starting.add(contents); return () => { starting.delete(contents); }; }

/** Chromium's "this navigation was replaced by another": not a failure. */
const ABORTED = -3;

/** Watches the window's page from now on. Call it after every other listener on the window is registered: what a dead page held is let go of before it is loaded again. */
export function watchPage(win: PageHostWindow, ports: PageHostPorts, knobs: PageLifeKnobs = PAGE_LIFE_KNOBS): PageLife {
  const contents = win.webContents;
  const later = ports.later ?? ((run: () => void, ms: number) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); });
  const every = ports.every ?? ((run: () => void, ms: number) => { const timer = setInterval(run, ms); timer.unref?.(); return () => clearInterval(timer); });
  let loadedOnce = false; // the first load is the start-up's own business (electron/main.ts tells the user when it fails)
  const there = () => { try { return !win.isDestroyed() && !contents.isDestroyed(); } catch { return false; } };
  const reload = ports.load;
  const life = new PageLife({
    now: ports.now ?? Date.now, later,
    wanted: () => there() && !ports.closing(),
    ask: () => { try { return contents.mainFrame.executeJavaScript('0'); } catch (error) { return Promise.reject(error); } },
    paused: () => !loadedOnce || contents.isDevToolsOpened(),
    kill: () => contents.forcefullyCrashRenderer(),
    load: reload && (() => reload().catch((error: unknown) => { if ((error as { errno?: unknown } | null)?.errno !== ABORTED) throw error; })), // the page loaded itself again meanwhile
    record: ports.record, lost: ports.lost, loaded: ports.loaded, back: ports.back, stopped: ports.stopped,
  }, knobs, ports.history);
  watched.set(contents, life);
  contents.on('did-start-navigation', details => { if (details?.isMainFrame && !details.isSameDocument) life.opens(); });
  contents.on('did-finish-load', () => { loadedOnce = true; });
  contents.on('render-process-gone', (_event, details) => { if (!starting.has(contents)) life.gone(details?.reason, details?.exitCode); });
  contents.on('did-fail-load', (_event, code, _text, _url, mainFrame) => { if (mainFrame && code !== ABORTED && loadedOnce) life.gone('load-failed', code); });
  const stop = every(() => life.tick(), knobs.tickMs);
  contents.on('destroyed', () => { stop(); life.dispose(); });
  return life;
}
