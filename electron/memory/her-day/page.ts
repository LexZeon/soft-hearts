// 她的一天 (I-287 step 1i, docs/claude/2026-12-10-i287-step1i-switch-page-model.md): what the page shows for one character, read in one go. The page
// itself is a later batch; this is the read it will make. It never writes to the disk, never calls a model, and changes nothing held in memory: her files
// stay byte for byte, the working ledger is not read in (core.ledgerPreview), nothing is marked changed. What it returns is a copy.
//  - her own switch, and whether her day is being recorded now; when not, why, in closed words, outermost first;
//  - each of her four files: there or not, what is wrong with it (damaged, too large, a newer app's, unreadable), and whether "重新开始" is offered;
//  - today's time bar as it would be read now: seen, with you, nobody saw her (and why), and the holes (time nobody knows about). While she is not
//    recorded, the time since that began is shown as the hole it will become;
//  - every day kept, newest first, with her entries (those she keeps to herself too, flagged as they are) and "接下来想做的";
//  - her world: the items and who put each there, the expressions she does not say and whose list it is;
//  - the world page's generation: is there a page, automatic tries today and the bound, is it being written right now.
import type {
  HerDayNotRecording, HerDayPage, HerDayPageBar, HerDayPageDay, HerDayPageFile, HerDayPageWorld, HerDayPageWorldStatus,
} from '../../../shared/memory/her-day/page-view';
import type { HerDayCore } from './core';
import { blocksOfDay, gapsOf } from './days';
import { appendUnrecorded, lastKnown } from './ledger';
import { worldTriesOn } from './settings';
import { herDayFile, type HerDayFileKind } from './store';
import { daySwitch } from './switch';

// The page's types are in shared/memory/her-day/page-view.ts (the control window draws them too); re-exported here for the host's own callers.
export { HER_DAY_NOT_RECORDING } from '../../../shared/memory/her-day/page-view';
export type { HerDayNotRecording, HerDayPage, HerDayPageBar, HerDayPageDay, HerDayPageFile, HerDayPageWorld, HerDayPageWorldStatus };

const KINDS: readonly HerDayFileKind[] = ['days', 'world', 'ledger', 'settings'];

/** The page for one character. `writingFor`: the character whose world page is being written now (world-writer.ts), or null. */
export function herDayPage(core: HerDayCore, characterId: string, writingFor: string | null = null, showEarlier = false): HerDayPage {
  const store = core.store, now = Math.floor(core.now()), today = core.calendar.dateKey(now);
  const states = store.fileStates(characterId);
  const own = daySwitch(core, characterId);
  const gate = store.recordingState();
  const notRecording: HerDayNotRecording[] = [];
  if (!core.knobs.live.writing) notRecording.push('master-off');
  else if (gate === false) notRecording.push('recording-off');
  else if (gate === null) notRecording.push('recording-unknown');
  if (!own.on) notRecording.push('character-off');
  if (states.days.blocked || states.ledger.blocked || states.settings.blocked) notRecording.push('files');
  const files = KINDS.map((kind): HerDayPageFile => {
    const state = states[kind];
    return { kind, file: herDayFile(characterId, kind), present: state.present, problem: state.problem, blocked: state.blocked, startOver: state.blocked && state.problem !== null && state.problem !== 'newer' };
  });

  // Today's bar, as the next read would see it (a copy: nothing is read in or written). Not recorded now: from when that began, it is a hole.
  const ledger = core.ledgerPreview(characterId);
  if (notRecording.length) {
    const known = lastKnown(ledger), settings = store.settings(characterId);
    const choice = core.choice();
    const since = !own.on && !states.settings.blocked && settings.from !== null ? settings.from
      : gate === false && choice && !choice.on && choice.at !== null ? Math.max(choice.at, known ?? choice.at) : known;
    if (since !== null && since < now) appendUnrecorded(ledger, { from: since, to: now });
  }
  const view = gapsOf(ledger, now, core.knobs);
  let lifeLog: ReturnType<typeof core.options.lifeLog> = [];
  try { lifeLog = core.options.lifeLog(characterId, now); } catch { /* shown without what she did on screen */ }
  const blocks = blocksOfDay({ at: now, calendar: core.calendar, lifeLog, ledger, view, now, previous: store.day(characterId, today)?.blocks }, core.knobs);
  const dayFrom = core.calendar.dayStart(now), dayTo = Math.min(core.calendar.nextDayStart(now), now);
  const holes = view.holes.filter(h => h.from < dayTo && h.to > dayFrom).map(h => ({ from: Math.max(h.from, dayFrom), to: Math.min(h.to, dayTo) }));

  const older = store.earlierState(characterId);
  const days = (showEarlier ? store.allDays(characterId) : store.days(characterId)).map(day => structuredClone({
    date: day.date, entries: day.entries, next: day.next,
    stretches: day.blocks.filter(b => day.entries.some(e => e.block === b.id)).map(b => ({ id: b.id, from: b.from, to: b.to, kind: b.kind, ...(b.kind === 'seen' ? { activity: b.activity } : {}) })),
  })).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const page = store.world(characterId);
  const world = page ? { items: structuredClone(page.items), banned: [...(page.banned ?? [])], bannedBy: page.bannedBy ?? null } : null;
  return {
    characterId, switch: own, recording: notRecording.length === 0, notRecording, files,
    today: { date: today, blocks: structuredClone(blocks.filter(b => b.from < now)), holes },
    days, world,
    earlier: { count: older.count, shown: showEarlier && older.count > 0, nearlyFull: older.nearlyFull, unreadable: older.problem !== null },
    worldStatus: { hasPage: page !== null, triesToday: worldTriesOn(store.settings(characterId), today), triesPerDay: core.knobs.live.worldAttemptsPerDay, generating: writingFor === characterId },
  };
}
