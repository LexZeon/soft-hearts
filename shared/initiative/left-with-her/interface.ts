/**
 * 寄放她这（先放你这儿，早开登记 'left-with-her'，默认关；docs/claude/2026-12-25-night-left-with-her.md）: what the user wrote, sealed and left with her. She knows
 * only that there is a letter and when it came; the words stay out of everything she reads until the user presses 让她也看. Shapes only, pure.
 */

/** One letter as it is kept (`<profile>/left-with-her.json`). */
export interface LeftLetter {
  readonly id: string;
  readonly at: number;
  readonly text: string;
  /** It lies with her; false: the user took it back. */
  readonly hers: boolean;
  /** The user pressed 让她也看 then, and she has not read it yet. */
  readonly asked?: number;
  /** She has read it. */
  readonly seen?: true;
  /** She has been told of this letter at least once: what happens to it later is something that happened for her too. */
  readonly known?: true;
}

export const LEFT_EVENTS = ['left', 'back', 'shown', 'gone'] as const;
export type LeftEventKind = (typeof LEFT_EVENTS)[number];
/** Something she has not been told yet; told once, on a reply that finished. It never holds a word of the letter. */
export interface LeftEvent {
  readonly id: string;
  readonly kind: LeftEventKind;
  readonly letter: string;
  readonly at: number;
  /** When the letter was sealed, and whether she had read it then (the letter may be gone when she is told). */
  readonly sealedAt: number;
  readonly seen?: true;
  /** Its words went with a reply that had not finished then: whether she read it is not known, and nothing is said about that. */
  readonly unsure?: true;
}
export interface LeftMet { readonly id: string; readonly seen?: true }
export interface LeftRow {
  readonly letters: readonly LeftLetter[];
  readonly untold: readonly LeftEvent[];
  /** Letters thrown away before the reply that told her of them (`seen`: that showed her the words) finished: the recycle bin's copy, made before, does not say so. No word of them. */
  readonly met?: readonly LeftMet[];
}
/** One letter on its way through the recycle bin: with what she had not been told about it. */
export interface LeftPart { readonly letter: LeftLetter; readonly untold: readonly LeftEvent[] }

/** One envelope on the page. The words are not in it: they come only as the answer to 拿回来看 (LeftView.open). */
export interface LeftItemView { id: string; at: number; hers: boolean; waiting?: true; seen?: true }
export interface LeftView {
  /** Whose page it is: a request names her, and one made for another character than the one here now does nothing. */
  who: string;
  max: number;
  chars: number;
  items: LeftItemView[];
  /** Kept letters could not be read from the disk: nothing is taken in until they can. */
  broken?: true;
  /** Only in the direct answer to 拿回来看, never in what is sent to the window by itself. */
  open?: { id: string; text: string };
}

/** The page's requests (they ride the existing restoreHerFolderItem call: the preload may not grow). Control window only. */
export type LeftRequest = { left: 'seal'; who: string; text: string } | { left: 'read' | 'show' | 'throw'; who: string; id: string };
export function readLeftRequest(value: unknown): LeftRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.who !== 'string' || !v.who || Object.keys(v).length !== 3) return null;
  if (v.left === 'seal') return typeof v.text === 'string' ? { left: 'seal', who: v.who, text: v.text } : null;
  if (v.left !== 'read' && v.left !== 'show' && v.left !== 'throw') return null;
  return typeof v.id === 'string' && v.id ? { left: v.left, who: v.who, id: v.id } : null;
}
