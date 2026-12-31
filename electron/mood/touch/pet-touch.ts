// no-pet-ok: the header below names the existing method and file
// I-136 Unbound v1 step 5a 拉她 and the tap (2026-12-22), the companion window's reports (preload `petTouch`; src/mood/pet-pull.ts and
// tap-watch.ts send them). Only the companion window, only
// while it is shown, and only a report's own fields: anything else the page sends is dropped here, and parseTouchEvent (sink.ts) checks
// the words and clamps the numbers again. The host adds kind 'pull', the place 'pet' and its own time. Nothing new is sensed or sent:
// it says which part was pulled and how, like a click on her in Unbound (electron/unbound/typing.ts).
import { parseTouchEvent, type TouchEvent } from '../../../shared/mood/touch';

const FIELDS = ['part', 'side', 'strength', 'direction', 'heldMs', 'ended', 'response', 'steps'] as const;

/** A tap on her (no drag): the same 'click' touch a click on her full-screen is, from the small window. Part and side only. */
export function companionTapEvent(value: unknown, at: number): TouchEvent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  // no-pet-ok: the stored place value of a companion-window touch
  return raw.tap === true ? parseTouchEvent({ kind: 'click', where: 'pet', at, part: raw.part, side: raw.side ?? null }) : null;
}

/** The pull as a touch event, or null when it is not exactly one (an end is required: 'holding' or how it ended). */
export function petPullEvent(value: unknown, at: number): TouchEvent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const picked: Record<string, unknown> = { kind: 'pull', where: 'pet', at };
  for (const key of FIELDS) if (Object.hasOwn(raw, key)) picked[key] = raw[key];
  if (raw.side === undefined) picked.side = null;
  const event = parseTouchEvent(picked);
  return event && event.ended ? event : null;
}

export interface PetTouchWindow { webContents: { id: number }; isVisible(): boolean; isMinimized(): boolean }

/** The host handler: true when it was the shown companion window's own report and the brain side took it. */
export function acceptPetTouch(sender: number, pet: PetTouchWindow | null | undefined, value: unknown, report: (event: TouchEvent) => boolean, clock: () => number = Date.now): boolean {
  if (!pet || sender !== pet.webContents.id || !pet.isVisible() || pet.isMinimized()) return false;
  const at = clock(), event = companionTapEvent(value, at) ?? petPullEvent(value, at);
  return event ? report(event) : false;
}
