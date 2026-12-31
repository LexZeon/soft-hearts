/**
 * Where everybody stands as you see it (2026-12-25, docs/claude/2026-12-25-stand-side-by-side.md): the stage's side of shared/unbound/company/side-by-side.ts.
 *  - `clearOf`: where one comes out, or ends a walk of her own, beside everybody on her display: those who stand there, those on their way (their goal),
 *    and those still coming out (their window is not shown yet, but their place is taken: two asked out together used to get the same spot);
 *  - `look`: after each report, once everybody has stood still a while, one who hides somebody (or is hidden) is asked to walk aside (company/tidy.ts).
 * Memory only.
 */
import type { StageBody } from '../../../shared/unbound/company/bodies';
import { standBeside, type Standing } from '../../../shared/unbound/company/side-by-side';
import { TIDY, tidyStep, type TidyPerson } from '../../../shared/unbound/company/tidy';
import { FALLBACK_HEIGHT_M } from '../../../shared/unbound/screen-terms';
import type { Placement } from '../../../shared/unbound/world';
import type { UnboundWorld } from '../../../shared/unbound/scene';
import type { ClearStart, HerPlace } from '../her-place';
import { sameDisplay } from './display-room';

export interface StandingLinks {
  /** Everyone on stage or on her way out to it, the first one first. */
  keys(): string[];
  /** Her host's side of where she stands; null: she has none (yet). */
  her(key: string): Pick<HerPlace, 'placement' | 'heightM' | 'halfWidthShare' | 'outlineM' | 'byUser' | 'stood'> | null;
  /** Her world as her window shows it. */
  world(key: string): UnboundWorld | null;
  /** Her page's last report on the display she is on; null: none yet. */
  body(key: string): StageBody | null;
  display(key: string): number | undefined;
  first(key: string): boolean;
  /** She may not be asked to walk now (she is leaving, asleep, saying something). */
  held(key: string): boolean;
  /** Her page hears where to walk. */
  ask(key: string): void;
  clock(): number;
}
export interface StandAsk { xM: number; depthM: number; n: number }

export class Standings {
  private readonly asked = new Map<string, { stand: StandAsk; at: number }>();
  private readonly askedAt = new Map<string, number>();
  private still = { key: '', since: 0, done: false };
  private asks = 0;

  constructor(private readonly links: StandingLinks) {}

  /** She stands there (or will): her goal while she walks, her own place while a close moment has her at the lens or a pull has her in hand. */
  private standing(key: string): Standing | null {
    const her = this.links.her(key), body = this.links.body(key), home = her?.placement ?? null;
    const at = body && !body.closing ? body.goal ?? body : home ?? body;
    if (!at) return null;
    const heightM = her?.heightM ?? body?.heightM ?? FALLBACK_HEIGHT_M;
    return { xM: at.xM, depthM: at.depthM, heightM, faceM: body?.faceM ?? null, halfM: body?.halfM ?? her?.outlineM ?? (her?.halfWidthShare != null ? her.halfWidthShare * heightM : null), ...(body ? { radiusM: body.radiusM } : {}) };
  }
  private room(key: string): string[] { const mine = this.links.display(key); return this.links.keys().filter(other => other !== key && sameDisplay(mine, this.links.display(other))); }

  /** The place one comes out at, arrives at on another display or walks to, beside everybody else on her display (as it is when nobody is in the way). */
  clearOf(key: string, at: Placement, frame: Parameters<ClearStart>[1], who: Parameters<ClearStart>[2]): Placement {
    const others = this.room(key).flatMap(other => this.standing(other) ?? []);
    const got = standBeside(frame, { ...at, heightM: who.heightM, halfM: who.halfM }, others, { whole: who.whole, from: who.from ?? null, oneRow: who.oneRow === true });
    return got.xM === at.xM && got.depthM === at.depthM ? at : got;
  }

  /** What her view asks her to do now (company/bodies.ts StageView.stand). */
  askOf(key: string): StandAsk | null { return this.asked.get(key)?.stand ?? null; }
  /** She came to stand somewhere, or left: nothing is asked of her any more. */
  done(key: string): void { this.asked.delete(key); }
  forget(key: string): void { this.asked.delete(key); this.askedAt.delete(key); }

  /** After a report: everybody stood still long enough and somebody is hidden: one walks. */
  look(): void {
    const now = this.links.clock();
    for (const [key, ask] of this.asked) if (now - ask.at > TIDY.giveUpMs) this.asked.delete(key);
    const keys = this.links.keys(), people = keys.map(key => ({ key, body: this.links.body(key), her: this.links.her(key) }));
    if (keys.length < 2 || this.asked.size || people.some(p => !p.body || !p.her || p.body.pulled || p.body.closing || p.body.goal || Math.hypot(p.body.vxM, p.body.vdM) > 0.02)) { this.still.key = ''; return; }
    const key = people.map(p => `${p.key}:${p.her!.stood}:${p.body!.xM.toFixed(1)}:${p.body!.depthM.toFixed(1)}:${(p.body!.halfM ?? 0).toFixed(1)}`).join('|');
    if (key !== this.still.key) this.still = { key, since: now, done: false };
    if (this.still.done || now - this.still.since < TIDY.settleMs) return;
    let wait = false;
    for (const room of this.rooms(keys)) {
      const frame = this.links.world(room[0]!);
      if (!frame || room.length < 2) continue;
      const list = room.map((id): TidyPerson => {
        const { body, her } = people.find(p => p.key === id)!, may = body!.free && !this.links.held(id) && now - (this.askedAt.get(id) ?? -Infinity) > TIDY.againMs;
        if (!may) wait = true;
        return { ...this.standing(id)!, id, movable: may, byUser: her!.byUser, stood: her!.stood, first: this.links.first(id) };
      });
      const step = tidyStep(frame, list, frame.display.height > frame.display.width, now - this.still.since > TIDY.patienceMs);
      if (!step) continue;
      this.asked.set(step.id, { stand: { ...step.at, n: ++this.asks }, at: now });
      this.askedAt.set(step.id, now);
      this.links.ask(step.id);
      return;
    }
    if (!wait) this.still.done = true; // nothing to do for the way they stand now: not worked out again until somebody moves
  }
  private rooms(keys: readonly string[]): string[][] {
    const rooms: string[][] = [];
    for (const key of keys) { const room = rooms.find(r => sameDisplay(this.links.display(r[0]!), this.links.display(key))); if (room) room.push(key); else rooms.push([key]); }
    return rooms;
  }
}
