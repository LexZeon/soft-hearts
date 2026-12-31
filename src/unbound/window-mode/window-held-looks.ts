/**
 * The looks that hold her for as long as something between you two lasts: being hurt (window-hurt.ts, I-263) and sitting beside you (window-quiet.ts,
 * I-233, I-309), between them being jealous or curious (window-wants.ts, I-312), and over all of them, while you are in danger, that she is not calm herself (window-worried.ts, I-313): then the others and her mood's own look wait. The hurt goes over the other two and first of them. Each reads her view by itself; neither touches a frame while it has nothing to show.
 */
import { WindowHurt } from './window-hurt';
import { WindowNegative, type NegativeGates } from './window-negative';
import { WindowQuiet } from './window-quiet';
import { WindowStartle, type StartleGates } from './window-startle';
import { WindowWants, type WantsGates } from './window-wants';
import { WindowWorried } from './window-worried';
import { worryHolds, worrySerious, type MoodView } from '../../../shared/mood';

export class WindowHeldLooks {
  readonly hurt = new WindowHurt();
  readonly quiet: WindowQuiet;
  readonly wants = new WindowWants();
  readonly worried = new WindowWorried();
  readonly negative = new WindowNegative();
  readonly startle = new WindowStartle();
  private seen: MoodView | null = null; private under: MoodView | null = null;
  constructor(random?: () => number) { this.quiet = new WindowQuiet(random); }
  reset(): void { this.hurt.reset(); this.quiet.reset(); this.wants.reset(); this.worried.reset(); this.negative.reset(); this.startle.reset(); }
  /** What the looks under her worry read: nothing to show while it holds her, so each goes back by its own way. */
  below(view: MoodView | null, held = worryHolds(view)): MoodView | null {
    if (!held) return view;
    if (view !== this.seen) { this.seen = view; this.under = { ...view!, expressions: false }; }
    return this.under;
  }
  apply(dt: number, view: MoodView | null, gates: WantsGates & NegativeGates & StartleGates, ...rest: [Parameters<WindowHurt['apply']>[3], Parameters<WindowHurt['apply']>[4], Parameters<WindowHurt['apply']>[5]]): void {
    const under = this.below(view), hurt = this.below(view, worrySerious(view)); // she holds nothing against you for longer than she is still
    this.quiet.apply(dt, under, gates, ...rest); this.wants.apply(dt, under, under === view ? gates : { ...gates, worried: true }, ...rest); const other = !!WindowNegative.asked(hurt); this.hurt.apply(dt, hurt, other ? { ...gates, other } : gates, ...rest); this.negative.apply(dt, hurt, gates, this.hurt.state?.weight ?? 0, ...rest); this.worried.apply(dt, view, this.wants.active ? { ...gates, aside: this.wants.aside } : gates, ...rest);
    this.startle.apply(dt, view, gates, ...rest);
  }
}
