// 她的一天 (I-287 step 1b): 「她的世界」 as the host keeps it: one page per character, in a file of its own (`<key>.world.json`, store.ts). The pure rules are in
// shared/memory/her-day/world.ts (what the user wrote or edited is never overwritten by a regenerated page or by her; an id is never given twice); here the
// page is read, changed and stored. Reading the page is always allowed (it is the user's own page to look at); every change is a write, so with 「允许记录」
// off it is refused like any other. A world file that cannot be read (damaged, from a newer app, too large) is not written over: the page reads as none and
// every change is refused ('blocked') until the file is mended (this batch: the user's own edits are refused then too).
// Every answer says whether the page is on the disk (`stored`) or only held in memory for the next write to carry (see outcomes.ts).
import { mergeRegenerated, userRemoveWorldItem, userSetBanned, userSetWorldItem, emptyWorld } from '../../../shared/memory/her-day/world';
import type { HerWorldKind, HerWorldPage } from '../../../shared/memory/her-day/types';
import type { HerDayCore } from './core';
import { refused, savedFrom, type Saved } from './outcomes';

/** The page, or null when none has been made for her yet (or her world file cannot be read). */
export const worldOf = (core: HerDayCore, characterId: string): HerWorldPage | null => core.store.world(characterId);

/**
 * A page the model generated from her card (readWorldAnswer's page). The first one becomes her page; a later one (the user asked to rewrite it) goes
 * through mergeRegenerated, which keeps what the user wrote and what she added herself. The page now held, with whether it is on the disk.
 */
export function saveGeneratedWorld(core: HerDayCore, characterId: string, generated: HerWorldPage): Promise<Saved<HerWorldPage>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    const current = core.store.world(characterId);
    const next = current ? mergeRegenerated(current, generated, core.knobs) : generated;
    return savedFrom(await core.store.writeWorld(characterId, next), next);
  });
}

export interface UserWorldChange { id?: string; kind: HerWorldKind; name: string; note: string }
/** The user edits an item or adds one (it becomes theirs: she never overwrites it). Refused: 'unchanged' (an empty name, a wrong kind), 'off', 'blocked'. */
export function userSetItem(core: HerDayCore, characterId: string, change: UserWorldChange): Promise<Saved<HerWorldPage>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    const current = core.store.world(characterId) ?? emptyWorld();
    const next = userSetWorldItem(current, change, core.calendar.dateKey(core.now()), core.knobs);
    return next === current ? refused('unchanged') : savedFrom(await core.store.writeWorld(characterId, next), next);
  });
}

/**
 * The user's own list of what she does not say (the page shows the card's list; they change it). It becomes theirs and a regenerated page keeps it. Refused:
 * 'unchanged' (no page yet: the list lives on the page), 'off', 'blocked'.
 */
export function userSetBannedList(core: HerDayCore, characterId: string, list: readonly string[]): Promise<Saved<HerWorldPage>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    const current = core.store.world(characterId);
    if (!current) return refused('unchanged');
    const next = userSetBanned(current, list, core.knobs);
    return savedFrom(await core.store.writeWorld(characterId, next), next);
  });
}

/** The user removes an item; its id is not given again. Refused: 'unchanged' (no page, or no such item), 'off', 'blocked'. */
export function userRemoveItem(core: HerDayCore, characterId: string, itemId: string): Promise<Saved<HerWorldPage>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    const current = core.store.world(characterId);
    if (!current) return refused('unchanged');
    const next = userRemoveWorldItem(current, itemId);
    return next === current ? refused('unchanged') : savedFrom(await core.store.writeWorld(characterId, next), next);
  });
}
