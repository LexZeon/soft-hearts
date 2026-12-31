// 她的一天 (I-287 step 1, the page): the control window's 「她的一天」 page, as the app wires it. Two calls from the control window (getHerDay, changeHerDay) and one
// push to it (desk:her-day, when her day changed under an open page). The rules are in electron/memory/her-day/page-actions.ts (every field checked, deletions
// and "重新开始" into the recycle bin first); this file only hands it the app's own pieces: the host, the bin, the three copies the bin takes, the world writer.
// The master switch (knobs.live.writing) is off as shipped: then `shown` is false, the page says so and hides itself, and every change is refused. What turns it
// on (the early-features row `her-day`; for a development run SOFT_HEARTS_HER_DAY_PAGE, which a packaged build never reads): electron/memory/her-day/page-dev.ts.
import { app } from 'electron';
import { HER_DAY_KNOBS } from '../../shared/behaviors/her-day/knobs';
import { takeHerDayEntry, takeHerDayFile, takeHerDayWorld } from '../memory/recycle-wiring';
import { createPageActions, type PageActions } from '../memory/her-day/page-actions';
import { herDayDevNote, herDayPageDev, herDayPageShown, herDayRunKnobs, type HerDayPageDev } from '../memory/her-day/page-dev';
import { createPageWatch } from '../memory/her-day/page-watch';
import type { PartIpc } from './ipc-wiring';
import { recycleSingle, recycleStores } from './memory-recycle-wiring';
import type { HerDayHost } from '../memory/her-day/host';
import type { WorldWriter } from '../memory/her-day/world-writer';
import type { MemoryNeeds } from './memory-wiring';

/** What a development run asked for (always 'off' in a packaged build); read once. */
let dev: HerDayPageDev | null = null;
export function herDayDev(): HerDayPageDev {
  if (dev) return dev;
  const profile = app.getPath('userData');
  const note = herDayDevNote(process.env, app.isPackaged, profile);
  if (note) console.warn(note);
  return dev = herDayPageDev(process.env, app.isPackaged, profile);
}
/** The knobs this run uses (memory-her-day-wiring.ts hands them to the host): as shipped, except that 'live' or the early-features row turns the master switch on. */
export const herDayKnobs = () => herDayRunKnobs(HER_DAY_KNOBS, herDayDev());

/** The host and the world writer, set by memory-her-day-wiring.ts when the unit starts (this file never imports it: that one imports this). */
let actions: PageActions | null = null;
let activeCharacter: () => string | null = () => null;
function pageActions(): PageActions | null { return actions; } // null until the unit has started: the window reads "not shown" until then

function makeActions(day: HerDayHost, world: WorldWriter | undefined): PageActions {
  return createPageActions({
    host: day,
    bin: { recycled: (take, remove, removed) => recycleSingle(take as never, remove, removed) },
    takeEntry: (characterId, date, entryId) => takeHerDayEntry(recycleStores(), characterId, date, entryId),
    takeFile: (characterId, kind) => takeHerDayFile(recycleStores(), characterId, kind),
    takeWorld: characterId => takeHerDayWorld(recycleStores(), characterId),
    shown: () => herDayPageShown(day.core.knobs, herDayDev()),
    writingFor: () => world?.writingFor ?? null,
    regenerate: id => world ? world.regenerate(id) : Promise.resolve({ ok: false, why: 'failed' }),
  });
}

/**
 * Her own switch for the Agent internal channel (set_setting her_day): the same call the page's switch makes (so 「允许记录」 and the master switch
 * are checked the same way); nothing else of the page (editing, deleting, starting over) is reachable from here.
 */
export const herDaySwitch = {
  enabled(): boolean | null { const id = activeCharacter(), view = id ? pageActions()?.read(id) : null; return view?.shown && view.page ? view.page.switch.on : null; },
  async set(on: boolean, characterId?: string): Promise<boolean> {
    const id = characterId ?? activeCharacter();
    return !!id && (await pageActions()?.change({ kind: 'switch', characterId: id, on }))?.ok === true;
  },
};

const NOT_SHOWN = { rev: 0, shown: false, page: null, limits: { entry: 0, name: 0, note: 0 } } as const;

/** The two calls of the page (the control window only). */
export function registerHerDayPage(ipc: PartIpc): void {
  const { host } = ipc;
  host('getHerDay', characterId => pageActions()?.read(characterId) ?? NOT_SHOWN);
  host('changeHerDay', async request => pageActions()?.change(request) ?? { ok: false, why: 'not-ready', view: NOT_SHOWN });
}

/**
 * Called once when her day's unit starts: hands the page the host and the world writer, and returns the clock's part of the page: while the control window
 * is open, tell it when her day changed (page-watch.ts). `needs.controls` is read when called (the window can be made and closed at any time).
 */
export function connectHerDayPage(day: HerDayHost, world: WorldWriter | undefined, needs: Pick<MemoryNeeds, 'controls' | 'characterCards'>): () => void {
  actions = makeActions(day, world);
  activeCharacter = () => { try { return needs.characterCards.getActive().id; } catch { return null; } };
  const watch = createPageWatch({
    visible: () => { const win = needs.controls; return !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized(); },
    characterId: () => { try { return needs.characterCards.getActive().id; } catch { return null; } },
    read: id => pageActions()?.read(id) ?? NOT_SHOWN,
    send: view => { const win = needs.controls; if (win && !win.isDestroyed()) win.webContents.send('desk:her-day', view); },
  });
  return () => watch.tick();
}
