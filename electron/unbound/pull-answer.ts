/**
 * Step 5c (拉她), the host's answer to the page's pull messages (moved out of electron/unbound/host.ts unchanged on 2026-11-24, I-209 step 1,
 * so the host file only shrinks): only from the shown window while she can be touched (as a click). A start makes the pull yours in the
 * arbiter (her own things ease out); a report goes to the touch brain as kind 'pull'; an end where she walked along makes that spot her
 * place (as a walk of hers would) and keeps her own walks away for a while. C468-A: a pull's result belongs to the character it was on; if
 * the scene named another one meanwhile, the pull ends and its result counts for nobody.
 */
import { parseUnboundPull } from '../../shared/unbound/pull';
import { NEUTRAL_MOOD } from '../../shared/unbound/director';
import { PULL_KNOBS, pullStanceOf, type PullStanceOf } from '../../shared/stage';
import type { UnboundHostPorts, UnboundWindowLike } from './host-ports';
import type { LifeHost } from './life';
import type { PeekDirectorHost } from './peek';

export interface PullAnswerLinks {
  ports(): Pick<UnboundHostPorts, 'life' | 'peek' | 'pull'>;
  /** The window she is shown in, visible. */
  shown(win: UnboundWindowLike): boolean;
  life(): LifeHost | null;
  peek(): PeekDirectorHost | null;
  /** A walk of hers ended here (her place follows and is kept). */
  arrived(at: { xM: number; depthM: number }): void;
  /**
   * C468-A: the character she is with now (the companion's mood view), read when a pull starts and when its report comes. A scene that
   * named another character while your hand was on her is another her: the pull ends for the one it was on, and its result (where she
   * walked, the touch her mood would feel) is not the new one's.
   */
  character(): string | null;
}

export class UnboundPullAnswer {
  /** C468-A: the character the running pull belongs to (null: not known, or no pull). */
  private owner: string | null = null;
  constructor(private readonly links: PullAnswerLinks) {}
  private get ports() { return this.links.ports(); }
  private get life() { return this.links.life(); }
  private get peek() { return this.links.peek(); }
  private currentCharacter(): string | null { try { return this.links.character(); } catch { return null; } }

  answer(win: UnboundWindowLike, value: unknown): { accepted: boolean; stance?: PullStanceOf | null; sleepy?: number } | undefined {
    const message = parseUnboundPull(value);
    if (!message || !this.links.shown(win)) return message?.phase === 'start' ? { accepted: false } : undefined;
    if (message.phase === 'start') {
      // Asleep: not a pull (the first version neither wakes her nor drags a sleeping body). Otherwise her stance from her mood now.
      const asleep = (() => { try { return this.ports.life?.asleep() ?? this.ports.peek?.asleep() ?? false; } catch { return false; } })();
      if (asleep) return { accepted: false };
      this.owner = this.currentCharacter();
      this.life?.pulled('start');
      const mood = (() => { try { return this.ports.life?.mood() ?? this.ports.peek?.mood() ?? null; } catch { return null; } })();
      return { accepted: true, stance: mood ? pullStanceOf({ values: mood, baseline: NEUTRAL_MOOD, sleepy: mood.A }) : null, sleepy: mood?.A ?? 0 };
    }
    // A long pull says "still holding" once before its end report (shared/behaviors/pull/session.ts): the owner stays until the end.
    const owner = this.owner, now = this.currentCharacter(), finished = message.report.ended !== 'holding';
    if (finished) this.owner = null;
    if (owner !== null && now !== null && owner !== now) {
      // C468-A: the character changed while you were pulling her. End the pull state (it is not on any more), but count nothing on the new
      // one: no place from the old walk, no "pulled along", no touch for her mood, no peek after a let-go near the lens.
      if (finished) this.life?.pulled('end');
      return;
    }
    const ended = message.report.ended;
    if (ended !== 'holding') {
      const walked = typeof message.report.steps === 'number' && message.report.steps > 0;
      this.life?.pulled('end', walked, PULL_KNOBS.stayMinutes);
      if (walked && message.place) this.links.arrived(message.place);
      if (walked && message.place && message.near) this.peek?.pulledNear(message.nearHeldMs); // I-159 E, I-184: let go at the eyes: she decides (after the place)
    }
    if (message.stick !== true) try { this.ports.pull?.(message.report); } catch (error) { console.error(error); } // I-196: a joystick pull is a pull, never a touch for the touch brain
  }
}
