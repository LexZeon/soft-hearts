// 「她眼中的你」 on the user profile page: what the control window sees of her note about the user (electron/memory/her-note/) and may ask.
// The window names the page it is looking at (scope and writing time), so a change made meanwhile is never written over or removed unseen.

export interface HerNotePageView {
  /** The shown character and connection (the user profile's scope id), or null while there is none. */
  scopeId: string | null;
  /** The current page, or null when she has not written one (or `recordingOff`). */
  note: { text: string; writtenAt: number; editedByUser: boolean } | null;
  /** 「允许记录」 is off: whether there is a page is not said, and none is shown. */
  recordingOff?: true;
  /** Longest a page may be. */
  maxChars: number;
  /** 'stale': the page changed since it was read (this view is the new one); nothing was done. 'invalid': empty or too long. */
  outcome?: 'saved' | 'deleted' | 'stale' | 'invalid';
}

export type HerNotePageRequest =
  | { action: 'read' }
  | { action: 'save'; scopeId: string; writtenAt: number; text: string }
  | { action: 'delete'; scopeId: string; writtenAt: number };
