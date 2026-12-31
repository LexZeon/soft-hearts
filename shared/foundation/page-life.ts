// A window's page that went away (docs/claude/2026-12-21-page-comes-back.md): the closed words a journal row may hold. Shared by the host's
// watch (electron/foundation/page-life/) and the journal's builder (shared/stage/journal-entries.ts 'page-life').
import { GPU_PROCESS_ENDS } from './gpu-reset';

/** Electron's `render-process-gone` reasons, plus two the host finds itself: the page stopped answering, or did not load. */
export const PAGE_ENDS = [...GPU_PROCESS_ENDS, 'hung', 'load-failed'] as const;
export type PageEnd = (typeof PAGE_ENDS)[number];
/** Whose page: her small window, the control window, a full-screen page of hers (Unbound), or her reply bubble. */
export const PAGE_WINDOWS = ['small', 'control', 'full', 'bubble'] as const;
export type PageWindow = (typeof PAGE_WINDOWS)[number];
/** 'gone': the page ended; 'back': it is loaded again; 'stopped': it ended too often, so nothing reloads it until the user asks. */
export const PAGE_LIFE_EVENTS = ['gone', 'back', 'stopped'] as const;
export type PageLifeEvent = (typeof PAGE_LIFE_EVENTS)[number];

export function pageEnd(reason: unknown): PageEnd {
  return typeof reason === 'string' && (PAGE_ENDS as readonly string[]).includes(reason) ? reason as PageEnd : 'unknown';
}
