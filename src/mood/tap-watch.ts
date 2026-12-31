/**
 * A tap on her in the small window (2026-12-22, docs/claude/2026-12-22-small-window-tap.md): a left press on her let go without a drag.
 *
 * no-pet-ok: the next line names the existing input class
 * It only watches the surface's own pointer events beside the touch input (PetInteraction), so it changes nothing of what a press does:
 * the pinch and the pull stay as they are, and whenever one of them reports (`used`) this press is theirs and no tap is sent. "A tap" is the
 * same rule as full-screen's click (shared/unbound/click.ts: stayed in place, quick; a double click counts once). What she does about it is
 * the host's: the same touch path as a full-screen click (kind 'click'), with its chance and limits.
 *
 * Only what is on this surface counts: her bubble is another window, and the toolbar, the chat box and the panels are other elements
 * (`blocks` covers the ones drawn over her). The part comes from the point pressed, at the press (`hit`).
 */
import { eventTime, moveSamples } from '../../shared/foundation/event-time';
import { ClickClassifier, CLICK_RULES } from '../../shared/unbound';
import { KnockCounter, type CompanionTapReport } from '../../shared/mood';

export interface TapWatchPorts {
  /** She may be touched now. */
  canTouch(): boolean;
  /** Window coordinates covered by a control. */
  blocks(clientX: number, clientY: number): boolean;
  /** What of her is at this point (surface CSS px), or null: not on her. */
  hit(x: number, y: number): Omit<CompanionTapReport, 'tap'> | null;
  /** `at`: the pressed point (surface CSS px). */
  send(report: CompanionTapReport, at: { x: number; y: number }): void;
  /** 暗号: two or more quick taps on her, once they are over (beside the taps themselves, which go on as ever). */
  knocks?(count: number): void;
}

export class TapWatch {
  private readonly classifier = new ClickClassifier();
  private pressedAt = 0;
  private press: { id: number; x: number; y: number; part: Omit<CompanionTapReport, 'tap'> } | null = null;
  private readonly view: Window;
  private readonly run = new KnockCounter(count => { if (this.ports.canTouch()) this.ports.knocks?.(count); }, { set: (done, ms) => setTimeout(done, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) });

  constructor(private readonly surface: HTMLElement, private readonly ports: TapWatchPorts,
    /** When the button moved, not when a busy window saw it. */ private readonly time: (event: Event) => number = event => eventTime(event, this.view.performance.now())) {
    this.view = surface.ownerDocument.defaultView!;
    surface.addEventListener('pointerdown', this.down);
    surface.addEventListener('pointermove', this.move);
    surface.addEventListener('pointerup', this.up);
    surface.addEventListener('pointercancel', this.cancel);
    this.view.addEventListener('blur', this.cancel);
    this.view.addEventListener('resize', this.cancel);
  }

  /** This press became a pinch or a pull (or the context moved): it is no tap. */
  readonly used = (): void => { this.cancel(); };
  readonly cancel = (): void => { this.drop(); this.run.cancel(); };
  /**
   * The touch input beside this one let go of the touch in progress (its onCancel). 'press': it only had no use for this press (her body while she
   * sleeps, where a pull is refused), so nothing went on and the taps before it still count; any other reason ends them.
   */
  readonly released = (reason?: string): void => { if (reason !== 'press') this.cancel(); };
  private drop(): void { this.press = null; this.classifier.cancel(); }

  private point(event: PointerEvent): { x: number; y: number } {
    const rect = this.surface.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  private readonly down = (event: PointerEvent): void => {
    this.drop();
    if (event.button !== 0 || event.isPrimary === false || (event.pointerType && event.pointerType !== 'mouse')) { this.run.cancel(); return; }
    if (!this.ports.canTouch() || this.ports.blocks(event.clientX, event.clientY)) { this.run.cancel(); return; }
    const at = this.point(event);
    let part: Omit<CompanionTapReport, 'tap'> | null = null;
    try { part = this.ports.hit(at.x, at.y); } catch { part = null; }
    if (!part) { this.run.cancel(); return; } // beside her: the taps before it are over
    this.press = { id: event.pointerId, x: at.x, y: at.y, part };
    this.pressedAt = this.time(event); this.run.down(this.pressedAt);
    this.classifier.down(at.x, at.y, this.pressedAt, true);
  };
  private readonly move = (event: PointerEvent): void => {
    const press = this.press;
    if (!press || event.pointerId !== press.id) return;
    for (const sample of moveSamples(event)) { // a busy page folds the path into one event
      const at = this.point(sample);
      if (Math.hypot(at.x - press.x, at.y - press.y) > CLICK_RULES.maxMovePx) this.cancel(); // a drag, even one that comes back
    }
  };
  private readonly up = (event: PointerEvent): void => {
    const press = this.press;
    if (!press || event.pointerId !== press.id || event.button !== 0) return;
    this.press = null;
    const at = this.point(event), now = this.time(event);
    if (now - this.pressedAt <= CLICK_RULES.maxHoldMs) this.run.knock(now); else this.run.cancel(); // every quick tap counts here, the second of a double click too
    if (!this.classifier.up(at.x, at.y, now) || !this.ports.canTouch()) return; // it may have stopped being touchable while held
    this.ports.send({ tap: true, part: press.part.part, side: press.part.side }, { x: press.x, y: press.y });
  };

  dispose(): void {
    this.cancel();
    this.surface.removeEventListener('pointerdown', this.down);
    this.surface.removeEventListener('pointermove', this.move);
    this.surface.removeEventListener('pointerup', this.up);
    this.surface.removeEventListener('pointercancel', this.cancel);
    this.view.removeEventListener('blur', this.cancel);
    this.view.removeEventListener('resize', this.cancel);
  }
}
