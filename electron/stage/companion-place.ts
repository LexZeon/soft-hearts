import fs from 'node:fs';
import path from 'node:path';
import type { Bounds } from './pet-view'; // no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)
import { clampPetBounds } from './pet-view'; // no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)
import { initialPetPosition } from './pet-placement'; // no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)

// I-297: where her small window was left, with the display it was on, so the next start opens her there. Kept in a small file
// beside the settings (not in AppSettings: the display ids are machine facts, not something an export or card should carry).
export interface PlaceDisplay { id: number; bounds: Bounds; workArea: Bounds }
/** The offset is from the display's top-left, so a display that was moved in the arrangement still gets her at the same spot on it. */
export interface CompanionPlace { displayId: number; displayBounds: Bounds; dx: number; dy: number }

const FILE = 'companion-place.json';
const same = (a: Bounds, b: Bounds) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isBounds = (v: unknown): v is Bounds => !!v && typeof v === 'object' && ['x', 'y', 'width', 'height'].every(k => finite((v as Record<string, unknown>)[k]));

/** The display her window centre is on (nearest one when the centre is in a gap), and her spot on it. */
export function placeOf(window: Bounds, displays: readonly PlaceDisplay[]): CompanionPlace | null {
  if (!isBounds(window) || !displays.length) return null;
  const cx = window.x + window.width / 2, cy = window.y + window.height / 2;
  const inside = displays.find(d => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height);
  const display = inside ?? [...displays].sort((a, b) => dist(cx, cy, a.bounds) - dist(cx, cy, b.bounds))[0]!;
  return { displayId: display.id, displayBounds: { ...display.bounds }, dx: window.x - display.bounds.x, dy: window.y - display.bounds.y };
}
function dist(x: number, y: number, b: Bounds): number {
  const ex = Math.max(b.x - x, 0, x - (b.x + b.width)), ey = Math.max(b.y - y, 0, y - (b.y + b.height));
  return ex * ex + ey * ey;
}

/**
 * Where she opens. The remembered display is found by its id (and must still be the same size), or failing that by the same
 * rectangle; fully inside its work area. A display that is gone, or no memory, gives the primary display's usual corner.
 */
export function startingCompanionPosition(
  saved: unknown, displays: readonly PlaceDisplay[], primary: PlaceDisplay, size: { width: number; height: number },
  environment: Record<string, string | undefined>, channel: string | undefined,
): { x: number; y: number } {
  const fallback = () => {
    const at = initialPetPosition(primary.workArea, environment, channel); // no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)
    const c = clampPetBounds({ ...at, ...size }, primary.workArea); // no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)
    return { x: c.x, y: c.y };
  };
  if (channel !== 'stable' && environment.SOFT_HEARTS_TEST_PET_CORNER) return fallback(); // test launches never use a remembered place  no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)
  const place = saved as Partial<CompanionPlace> | null;
  if (!place || typeof place !== 'object' || !isBounds(place.displayBounds) || !finite(place.dx) || !finite(place.dy)) return fallback();
  const display = displays.find(d => d.id === place.displayId && d.bounds.width === place.displayBounds!.width && d.bounds.height === place.displayBounds!.height)
    ?? displays.find(d => same(d.bounds, place.displayBounds!));
  if (!display) return fallback();
  const c = clampPetBounds({ x: display.bounds.x + place.dx, y: display.bounds.y + place.dy, ...size }, display.workArea); // no-pet-ok: the existing names (pet-view, clampPetBounds, initialPetPosition, SOFT_HEARTS_TEST_PET_CORNER)
  return { x: c.x, y: c.y };
}

export class CompanionPlaceStore {
  constructor(private readonly dir: string) {}
  load(): unknown { try { return JSON.parse(fs.readFileSync(path.join(this.dir, FILE), 'utf8')); } catch { return null; } }
  /** A failed write only means she opens on the primary display next time. */
  save(place: CompanionPlace | null): void {
    if (!place) return;
    try { fs.writeFileSync(path.join(this.dir, FILE), JSON.stringify(place)); } catch { /* not worth stopping her for */ }
  }
}

/**
 * The control window: its usual size, or the whole work area of a screen that is smaller. The smallest size follows too, or a 1080p laptop
 * at 150% (672 high) would hold the window taller than the screen with its bottom out of reach (2026-12-25).
 */
export function controlWindowSize(workArea: Bounds): { width: number; height: number; minWidth: number; minHeight: number } {
  const width = Math.min(1260, workArea.width), height = Math.min(850, workArea.height);
  return { width, height, minWidth: Math.min(960, width), minHeight: Math.min(680, height) };
}

/** The window's first position at startup: the remembered one, else the primary display's usual corner. */
export function companionStartAt(
  userData: string, screen: { getAllDisplays(): PlaceDisplay[]; getPrimaryDisplay(): PlaceDisplay },
  environment: Record<string, string | undefined>, channel: string | undefined,
): { x: number; y: number } {
  return startingCompanionPosition(new CompanionPlaceStore(userData).load(), screen.getAllDisplays(), screen.getPrimaryDisplay(), { width: 400, height: 560 }, environment, channel);
}
