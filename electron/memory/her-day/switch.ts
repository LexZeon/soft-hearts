// 她的一天 (I-287 step 1i, docs/claude/2026-12-10-i287-step1i-switch-page-model.md): each character's own switch of 「她的一天」 (plan, point 4: "默认开，跟着
// '允许记录'，页面上每个角色有自己的开关"). It lives in her settings file (settings.ts, store.ts): on by default, kept across restarts, removed and put back
// with her other files, never in an exported card.
// Off, for this character the host does what it does with 「允许记录」 off, and the others go on as they were:
//  - nothing recorded or held: no presence change, no interaction, no closed stretch (host.ts tick, noteInteraction), her working ledger is let go;
//  - nothing written: every write of hers answers 'off' (store.ts put; only the switch's own file is written, behind the shared gate);
//  - nothing said: no chat lines, no inner-loop or return view, no evening wrap-up in the diary's call, no world page generated (host.ts, the sources below);
//  - what is on the disk stays, and the user's own deletions and the bin still reach it.
// The stretch she is off is a hole in her time bar, by the rule of off-stretch.ts: from the moment she went off (or, when something of hers was waiting to
// be written and could not be, from the earliest moment that speaks of) to the moment she comes back on; across restarts (the switch file keeps where
// it began); nothing is written into it afterwards. The shared gate (master switch, 「允许记录」) stays the outermost layer: closed, the switch is not even
// changed (nothing may be written).
import type { HerDayDiarySource } from './evening-source';
import type { HerDayInnerSource } from './inner-loop-source';
import type { HerDayCore } from './core';
import { refused, type Saved } from './outcomes';

/** Her own switch as the page shows it: on or off, and since when (null: never flipped, it has always been on). */
export interface DaySwitchState { on: boolean; since: number | null }

const validId = (id: unknown): id is string => typeof id === 'string' && id.trim() !== '' && id.length <= 256 && !id.includes('\0');

/**
 * Turns her day on or off for one character. Refused: 'off' (the shared gate is closed: nothing may be written), 'no-card' (no such character),
 * 'blocked' (her settings file cannot be read: it is not written over; the page offers "重新开始"), 'unchanged' (it already is). `stored` false: the switch
 * is in effect in memory and its file did not take the write (the clock tries again; until then a restart would not know it).
 */
export function setDayEnabled(core: HerDayCore, characterId: string, on: boolean): Promise<Saved<DaySwitchState>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    if (!validId(characterId) || !core.options.characterExists(characterId)) return refused('no-card');
    if (core.store.fileStates(characterId).settings.blocked) return refused('blocked');
    const settings = core.store.settings(characterId);
    if (settings.on === on) return refused('unchanged');
    const now = Math.floor(core.now());
    if (!on) {
      // What of hers is waiting is written first, while she is still on: it was made before the switch. What still cannot be written is dropped, and the
      // hole begins where it began (forgetOne), so the stretch it spoke of never reads as the last state going on.
      if (core.isDirty(characterId)) await core.writeLedger(characterId);
      if (core.store.waiting(characterId)) await core.store.flushWaiting(characterId);
      const unknown = core.unknownSince(characterId);
      const outcome = await core.store.writeSettings(characterId, { ...settings, on: false, at: now, from: unknown === null ? now : Math.min(now, unknown) });
      if (outcome === 'off' || outcome === 'blocked') return refused(outcome);
      core.forgetOne(characterId); // nothing of hers is held while she is off
      return { ok: true, value: { on: false, since: now }, stored: outcome === 'stored' };
    }
    // On: the switch file first (it carries where the off stretch began, so a ledger write that never lands is caught up when the ledger is next read),
    // then the hole goes into her ledger and the ledger is written now.
    const outcome = await core.store.writeSettings(characterId, { ...settings, on: true, at: now });
    if (outcome === 'off' || outcome === 'blocked') return refused(outcome);
    if (core.resumeOwn(characterId, { from: settings.from, to: now })) await core.writeLedger(characterId);
    return { ok: true, value: { on: true, since: now }, stored: outcome === 'stored' };
  });
}

/** Her own switch as it is held now (a settings file that cannot be read is off). Reads, never writes. */
export function daySwitch(core: HerDayCore, characterId: string): DaySwitchState {
  const settings = core.store.settings(characterId);
  const on = !core.store.fileStates(characterId).settings.blocked && settings.on;
  return { on, since: settings.at };
}

/**
 * The two calls that carry her day (the inner loop's, the diary's) are asked through these: a character whose own switch is off gets nothing added. The
 * sources themselves ask the shared gate; what they read for the prompt (her day record, her world page) is read before any host method that would
 * refuse, so the switch has to be asked in front of them. What they hand back goes through the host, which asks it again (host.ts).
 */
export function dayGatedInnerLoop(core: HerDayCore, source: HerDayInnerSource): HerDayInnerSource {
  return { waitMs: () => source.waitMs(), begin: async characterId => (core.ownOff(characterId) ? null : source.begin(characterId)) };
}
export function dayGatedDiary(core: HerDayCore, source: HerDayDiarySource): HerDayDiarySource {
  return { extra: (characterId, date) => (core.ownOff(characterId) ? null : source.extra(characterId, date)) };
}
