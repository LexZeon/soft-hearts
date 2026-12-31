// 记忆's window and quit steps (wiring rewrite step 5b, docs/claude/2026-11-17-wiring-step-5b.md), moved from electron/main.ts's
// windowEvents and before-quit word for word. electron/main.ts's order lists say which run when, in which order: wireWindowEvents
// (electron/wiring/window-events-wiring.ts) for a window's events, wireQuit (electron/wiring/quit-wiring.ts) before quitting; the wiring
// golden pins both. A window step is called with the window's scope (win, owner, windowId).
// What they read: 记忆's own live bindings, imported; the experience journal and the app session (made by electron/main.ts while it is
// evaluated, before any step can run), bound once by wireMemoryCleanup.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { app, type BrowserWindow } from 'electron';
import type { MediaOwner } from '../../shared/foundation/runtime-state';
import { apart } from '../foundation/quit-wait/apart';
import { settleWithin } from '../foundation/settle-within';
import { flushSaid } from './said-words-wiring';
import { moments } from './initiative-moments-wiring';
import { disposeByEar, flushReminderFiles } from './reminder-ear-wiring';
import type { AppJournal, readBuildCommit } from '../memory';
import type { AppSessionHost } from '../memory/app-session/host';
import type { JournalExtras } from '../memory/journal/extras';
import { recordingOffSettled } from '../memory/privacy-wiring';
import { diaryWriter, herDay, herDayWorld, herNote, memoryNotes, movingMemory, reviewWriter, semantic, textInvitationMemory, textMemorialHost, upcoming, userProfileManagement,
  userProfileSource, userProfiles } from './memory-wiring';

/** The experience journal's objects electron/main.ts makes (fixed once made). */
export interface MemoryCleanupNeeds {
  readonly appJournal: AppJournal;
  readonly buildCommit: ReturnType<typeof readBuildCommit>;
  readonly appSession: AppSessionHost;
  readonly journalExtras: JournalExtras;
  journalCharacterId(): string | null;
}
let appJournal!: AppJournal;
let buildCommit!: ReturnType<typeof readBuildCommit>;
let appSession!: AppSessionHost;
let journalExtras!: JournalExtras;
let journalCharacterId!: () => string | null;

/** electron/main.ts binds the steps once its journal objects are made. */
export function wireMemoryCleanup(needs: MemoryCleanupNeeds): void {
  ({ appJournal, buildCommit, appSession, journalExtras } = needs);
  journalCharacterId = () => needs.journalCharacterId();
}

// ---- window steps

/** Page-gone step: the companion's renderer is gone: a text memorial being written stops. */
export function cancelPetMemorial(win: BrowserWindow, owner: MediaOwner, windowId: number): void {
  if(owner==='pet')textMemorialHost?.cancel();
}

// ---- quit steps

/** Quit step, first: the experience journal's stop line is written now, synchronously. */
export function noteQuitting(): void {
  appJournal.appQuitting(app.getVersion(), buildCommit, journalCharacterId(), appSession.stop()); // I-022: the stop is written now, synchronously; it never waits
}
/** Quit step: her profile source, diary, note, moving memory, look-backs, the writer of her world, profile management and text memorials stop. */
export function releaseProfile(): void {
  userProfileSource.clear();
  diaryWriter?.dispose(); herNote?.writer.dispose(); movingMemory?.handoff.dispose();
  reviewWriter?.dispose();
  herDayWorld?.dispose(); // I-287: a call for 「她的世界」 that is still running is stopped, so no model process outlives the app
  if (herDay) herDay.finishBeforeRelease(() => userProfileManagement?.dispose());
  else userProfileManagement?.dispose();
  disposeByEar(); // I-317: a sentence still being read is not acted on, and no model process outlives the app
  textMemorialHost?.dispose();
}
/** Flush step: the ledger of when she was seen and what she keeps of the user's words. Before the notes: a note call that is slow to stop does not keep these waiting. */
export async function flushHerDays(): Promise<void> {
  await apart([
    () => herDay?.flush(), // I-287: nothing is written while 「允许记录」 is off
    () => flushSaid(), // I-309
    () => settleWithin(flushReminderFiles()), // a reminder whose save was refused gets one more try
    () => moments?.flushNight(), // I-188: last active minute, even between periodic saves
  ]);
}
/** Flush step: chat notes, recall by meaning and plans finish their pending saves. */
export async function flushMemoryNotes(): Promise<void> {
  await apart([
    () => memoryNotes?.dispose(), // I-021: the running note call stops; pending note saves finish
    async () => { try { await semantic?.recall.flush(); } finally { semantic?.host.dispose(); } }, // I-111: computed vectors are written; the embedding process ends
    () => upcoming?.dispose(), // P-001: pending mark saves finish
  ]);
}
/** Flush step, last: text invitations, the journal's reading and lines, the 「允许记录」 switch and what turning it off takes away, her page and the thing that moved her are written. */
export async function flushMemoryStores(): Promise<void> {
  await apart([
    () => textInvitationMemory?.flush(),
    () => { journalExtras.readingLedger.closing(); journalExtras.reading.flush(); },
    () => appJournal.flush(),
    // The 「允许记录」 switch's file write (≤1.5 s in all), so a restart reads the new value; and every clear and deletion still on its way (2026-12-24).
    () => settleWithin(apart([() => userProfiles?.settled(), () => userProfiles?.companionStores().upcoming?.settled?.(), () => recordingOffSettled(),
      () => herNote?.store.settled(), () => movingMemory?.store.settled()])),
  ]);
}
