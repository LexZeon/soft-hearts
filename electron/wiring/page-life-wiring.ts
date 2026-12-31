// A window's page that dies comes back by itself (docs/claude/2026-12-21-page-comes-back.md): the watch (electron/foundation/page-life/) on her
// small window and the control window, what the user is told when it stops trying, the journal rows, and the words the new page missed
// (electron/brain/page-catch-up.ts). electron/wiring/shell-wiring.ts loadWindowsEarly starts it, after both windows have all their listeners.
// Her full-screen pages (Unbound) are watched for the same endings (watchFullPage) and never loaded again here: her host takes her home.
// Every part lets go of a dead page in electron/main.ts's window list (render-process-gone) before this loads the next one, so a
// microphone, a camera or a screen that was in use is off when the page is back, and only the user turns it on again.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder.
import { app, crashReporter, dialog, type BrowserWindow } from 'electron';
import type { ChatStarted, StreamEvent } from '../../shared/brain';
import type { PageWindow } from '../../shared/foundation/page-life';
import { t } from '../../shared/foundation/ui-language';
import type { VoiceConversationEvent } from '../../shared/voice/voice-conversation';
import { PageCatchUp, type CatchUpWindow, type VoiceDraft } from '../brain/page-catch-up';
import { pruneCrashDumps, startCrashDumps } from '../foundation/page-life/crash-dumps';
import { watchPage, type PageHostWindow } from '../foundation/page-life/host';
import type { PageLife, PageLifeRow } from '../foundation/page-life/plan';
import type { PartIpc } from './ipc-wiring';
import { bringHer, smallPageBack } from './stage-window-wiring';
import { exiting } from './quit-wiring';
import { needs } from './stage-wiring';
import { noteModelShown } from './model-trial-wiring';
import { tellReplyWaiting, updateTray, windows } from './shell-wiring';

/** The dump of a page that just died is written after the news of it. */
const PRUNE_AFTER_MS = 20_000;

/** The two windows that are loaded again here. */
type OwnWindow = Extract<PageWindow, 'small' | 'control'>;
const lives: { small: PageLife | null; control: PageLife | null } = { small: null, control: null };
const contents: { small: BrowserWindow | null; control: BrowserWindow | null } = { small: null, control: null };
const pageOf = (window: CatchUpWindow): OwnWindow => window === 'controls' ? 'control' : 'small';
let words: PageCatchUp | null = null;
const missed = (): PageCatchUp => words ??= new PageCatchUp(window => {
  const win = contents[pageOf(window)], life = lives[pageOf(window)];
  return !!win && !win.isDestroyed() && (win.webContents.isCrashed() || (!!life && life.phase !== 'up'));
});

/** wireHealth's step, before the app is ready: the next death leaves something to read (on this computer only). */
export function wireCrashDumps(): void {
  startCrashDumps(crashReporter as unknown as Parameters<typeof startCrashDumps>[0]);
  pruneDumps();
}
function pruneDumps(): void { try { pruneCrashDumps(app.getPath('crashDumps')); } catch { /* the folder is made with the first dump */ } }

/** Both windows, once each has all its listeners. `load` loads the window's own page (electron/wiring/shell-wiring.ts loadWindow). */
export function watchPages(control: BrowserWindow, small: BrowserWindow, load: (win: BrowserWindow, small: boolean) => Promise<void>): void {
  const watch = (win: BrowserWindow, window: OwnWindow) => {
    contents[window] = win;
    lives[window] = watchPage(win as unknown as PageHostWindow, {
      closing: () => exiting,
      load: () => load(win, window === 'small'),
      record: row => recordEnd(window, row),
      lost: () => { missed().lost(window === 'small' ? 'pet' : 'controls'); tray(); pruneLater(); }, // no-pet-ok: the existing window kind value
      loaded: () => { if (window === 'small') smallPageBack(); },
      back: () => tray(),
      stopped: () => { tray(); void tellStopped(window).catch(() => undefined); },
    });
  };
  watch(control, 'control'); watch(small, 'small');
}
/** Her full-screen pages are made anew each time she goes out, so what is counted is kept here. */
const fullEnds: { ends: number[] } = { ends: [] };
/**
 * A full-screen page of hers, right after its window is made (electron/unbound/electron-host.ts): a dead or stuck one leaves the same row, and a
 * stuck one is ended. Nothing loads it again: with its page gone the window goes, and she is home in the small window (UnboundMode.windowGone).
 */
export function watchFullPage(win: BrowserWindow): void {
  const life = watchPage(win as unknown as PageHostWindow, { closing: () => exiting, load: null, history: fullEnds, record: row => recordEnd('full', row), lost: pruneLater, back() {}, stopped() {} });
  win.once('show', () => life.stage(false)); // shown once she is on it
}
/** What the reply window offers about its own page (both absent in a test's stand-in). `retryPage`: she is asked for again. */
export interface BubblePage { setPagePorts?(ports: { closing(): boolean; record(row: PageLifeRow): void }): void; retryPage?(): void }
/** Her reply bubble watches its own page (electron/brain/reply-window.ts); this gives it the journal and the quit. */
export function watchBubblePage(reply: BubblePage): void {
  reply.setPagePorts?.({ closing: () => exiting, record: row => { recordEnd('bubble', row); if (row.event !== 'back') pruneLater(); } });
}
/** A first load that failed, or worked on a later try (start-load-wiring.ts): the same rows a page's later endings leave. */
export function recordStartLoad(window: PageWindow, row: PageLifeRow): void { try { recordEnd(window, row); } catch { /* the journal is not up yet: the printed line stays */ } }
function recordEnd(window: PageWindow, row: PageLifeRow): void { needs.appJournal.record({ type: 'page-life', characterId: needs.journalCharacterId(), window, ...row }); }
function pruneLater(): void { setTimeout(pruneDumps, PRUNE_AFTER_MS).unref(); }
/** Either window's page about its own stage: it is loading a model now, or its stage is there (or has nothing to load). src/stage/stage-work.ts */
export function registerPageLife({ scopedHost }: Pick<PartIpc, 'scopedHost'>): void {
  scopedHost('tookHalfLine', (sender, groupId: unknown) => { if (contents.small?.webContents.id === sender && typeof groupId === 'string') missed().received(groupId); }, false);
  scopedHost('noteStageWork', (sender, loading: unknown, shown: unknown) => { if (shown && contents.small?.webContents.id === sender) noteModelShown(shown); // her window only: who stands there now
    for (const window of ['small', 'control'] as const) if (contents[window]?.webContents.id === sender) lives[window]?.stage(loading === true); }, false);
}
function tray(): void { try { updateTray(); } catch { /* the tray is made later */ } }

/** One plain sentence and one button; nothing is loaded again until the user asks (here, 显示桌宠, or 一键恢复桌宠). */
async function tellStopped(window: OwnWindow): Promise<void> {
  const answer = await dialog.showMessageBox({ type: 'info', title: 'soft hearts', noLink: true, defaultId: 0, cancelId: 1,
    message: window === 'small' ? t('她的画面连着出了几次问题，先不自动打开了。') : t('控制窗口连着出了几次问题，先不自动打开了。'),
    buttons: [window === 'small' ? t('让她回来') : t('重新打开'), t('先不用')] });
  if (answer.response !== 0) return;
  if (window === 'small') await bringHer(); else await lives.control?.bring();
}

/** Her page is there and so is her stage. True before it is watched (the start is the ready chain's). */
export function smallPageUp(): boolean { return !lives.small || lives.small.shown; }
/** Her page can be told something now (its stage may still be loading: what the page needs it for, it keeps). */
export function smallPageHears(): boolean { return !lives.small || lives.small.phase === 'up'; }
/** The user wants to see her: a dead or stuck page is on its way back when this settles. True when it had to be loaded again. */
export async function bringSmallPage(): Promise<boolean> {
  needs.petReply?.retryPage?.(); // her bubble too, if it stopped coming back; no-pet-ok: the part's existing name
  return await lives.small?.bring() ?? false;
}

// ---- the words a new page missed

/** A message of the user's was accepted: both windows show it (and her full screen that she is thinking); a page that is gone now is told when it is back. */
export function tellChatStarted(started: ChatStarted): void { missed().started(started); for (const win of windows()) win.webContents.send('desk:chat-started', started); tellReplyWaiting(started.id); }
export function noteChatStream(event: StreamEvent): void { missed().stream(event); }
export function noteVoiceEvent(event: VoiceConversationEvent): void { missed().voice(event); }
export function keepHalfLine(draft: VoiceDraft): void { missed().keep(draft); }
/** A page has just read her recent conversation (the first thing a new page does with its chat): what it missed follows. */
export function tellMissed(window: CatchUpWindow): void {
  const win = contents[pageOf(window)], { started, stream, drafts } = missed().take(window);
  if (!win || win.isDestroyed() || (!started && !drafts.length)) return;
  setTimeout(() => { // after the answer it asked for has been drawn
    if (win.isDestroyed()) return;
    if (started) win.webContents.send('desk:chat-started', started);
    for (const event of stream) win.webContents.send('desk:stream', event);
    for (const draft of drafts) win.webContents.send('desk:voice-conversation', draft);
  }, 300);
}
