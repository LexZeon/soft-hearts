/**
 * What there is to look at, as the host tells a window of hers: places only, and only places this app has anyway (its own windows, the
 * cursor, the screens, a place you named; on stage, where the others stand), and where another program's window is while the owner's own switch
 * for that is on. Never a title, a program's name or a picture. In that window's units: -1..1 across it, y up; further out is outside it. Memory only.
 */
export const SIGHT_KINDS = ['said', 'opened', 'window', 'switched', 'other'] as const;
export type SightKind = typeof SIGHT_KINDS[number];
export interface Sight { readonly id: string; readonly kind: SightKind; readonly x: number; readonly y: number }
export interface SightsReading { /** The cursor, not cut off at the window's edge; null: 「看鼠标」 is off. */ readonly pointer: { readonly x: number; readonly y: number } | null; readonly sights: readonly Sight[] }

/** The id of another program's window that a line named begins with this: she looks at it as at any place you name, and nothing of it goes further. */
export const THEIRS = 'theirs:';
export const SIGHT_LIMIT = 40;
export const MOST_SIGHTS = 12;
export interface Rect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= SIGHT_LIMIT;

/** The window's check of the host's answer: anything off, or any field that is not a place, and there is nothing to look at. */
export function parseSightsReading(value: unknown): SightsReading | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => key !== 'pointer' && key !== 'sights') || !Array.isArray(v.sights) || v.sights.length > MOST_SIGHTS) return null;
  const p = v.pointer as Record<string, unknown> | null;
  if (p !== null && (!p || typeof p !== 'object' || Object.keys(p).length !== 2 || !num(p.x) || !num(p.y))) return null;
  const sights: Sight[] = [];
  for (const item of v.sights as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object' || Object.keys(item).length !== 4 || typeof item.id !== 'string' || !/^[a-z]+:[a-z0-9-]{1,40}$/.test(item.id)
      || !(SIGHT_KINDS as readonly unknown[]).includes(item.kind) || !num(item.x) || !num(item.y)) return null;
    sights.push({ id: item.id, kind: item.kind as SightKind, x: item.x, y: item.y });
  }
  return { pointer: p === null ? null : { x: p.x as number, y: p.y as number }, sights };
}

/** A point of the screen (Electron's coordinates) in the units of the window at `of`; null: not usable. */
export function toUnits(point: { x: number; y: number }, of: Rect): { x: number; y: number } | null {
  if (!(of.width > 0) || !(of.height > 0) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const round = (v: number) => Math.round(Math.max(-SIGHT_LIMIT, Math.min(SIGHT_LIMIT, v)) * 100) / 100 + 0;
  return { x: round((point.x - of.x - of.width / 2) / (of.width / 2)), y: round(-(point.y - of.y - of.height / 2) / (of.height / 2)) };
}
/** Where somebody looks at a window: its middle, a little above it. */
export const lookedAtSpot = (rect: Rect): { x: number; y: number } => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height * 0.42 });
