// no-pet-ok-file: names the existing element ids of the small window (pet-look-screen, chat-form, ub-more-panel, ...), which keep their old names
/**
 * I-259 round 3 (docs/claude/2026-11-28-i259-round2.md, section 「收尾」; plan section 2 moment 7): the talk bar in a narrow window.
 * The bar holds the phone, the talk box, the look keys (「给她看看屏幕」, 「让她看看我」, each only while its sense is on) and send. The talk box is
 * the part you write in, so it keeps a usable width (MIN_TALK_PX, about five Chinese characters of the box's own font) whatever else
 * happens. When the room is short:
 *   1. the look keys fold into 「更多」, the less important first (「让她看看我」 before 「给她看看屏幕」), exactly like the strip's keys;
 *   2. when even that is not enough, the phone and send keys shrink (they never fold);
 *   3. the placeholder takes a shorter wording that fits (barPlaceholder in bottom-bar.ts) instead of being cut in the middle of a word.
 * A look key is an action, not the sign that a sense is on: the signs (the strip's lit key, the small icons) are never touched here, so a
 * sense that is on stays visible however narrow the window is (I-161). The decisions are pure (planBar, textWidth, fitText); the DOM part
 * (NarrowBar) only moves the two buttons, the same buttons with their ids, and never switches anything. Called by NarrowFold's layout.
 */

/** The talk box never gets narrower than this (CSS px, the box with its padding): about five Chinese characters at 12 px, 6 px padding each side. */
export const MIN_TALK_PX = 76;
/** The room each part takes in the bar's grid, margins included (measured in the real window, 2026-11-28). Compact: phone and send shrink to 24 px keys. */
export const SLOT = Object.freeze({ phone: 40, send: 40, look: 34, phoneCompact: 29, sendCompact: 29 });

export interface LookKey { id: string; /** A bigger number folds first. */ importance: number; shown: boolean }
export interface BarPlan { /** Look keys to fold into 「更多」, least important first. */ folded: string[]; /** The phone and send keys are small. */ compact: boolean; /** The talk box's width with this plan (it may be under MIN_TALK_PX only when the window is under what the plan can fix). */ talk: number }

/** The look keys, most important first. 「给她看看屏幕」 is used more than 「让她看看我」, so the second folds first. */
export const LOOK_KEYS: readonly { id: string; importance: number }[] = Object.freeze([
  { id: 'pet-look-screen', importance: 1 },
  { id: 'pet-look-me', importance: 2 },
]);

/** What to fold and whether to shrink the phone and send keys, so the talk box in `barWidth` keeps `minTalk`. Only look keys that are shown count. */
export function planBar(barWidth: number, looks: readonly LookKey[], minTalk = MIN_TALK_PX): BarPlan {
  const kept = looks.filter(key => key.shown);
  const folded: string[] = [];
  const talkWith = (count: number, compact: boolean) => barWidth - (compact ? SLOT.phoneCompact + SLOT.sendCompact : SLOT.phone + SLOT.send) - count * SLOT.look;
  for (const key of [...kept].sort((a, b) => b.importance - a.importance)) {
    if (talkWith(kept.length - folded.length, false) >= minTalk) break;
    folded.push(key.id);
  }
  const left = kept.length - folded.length;
  const compact = talkWith(left, false) < minTalk;
  return { folded, compact, talk: Math.max(0, talkWith(left, compact)) };
}

/** An estimate of a text's width in px: a Chinese character is one em, a Latin letter about .55, a space or middle dot less. Never smaller than the real one by much (it errs wide). */
export function textWidth(text: string, fontPx: number): number {
  let em = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x2e80 || code === 0x2026 || (code >= 0xff00 && code <= 0xffef)) em += 1;
    else if (char === ' ') em += 0.3;
    else if (char === '·' || char === '.' || char === ',' || char === ':') em += 0.45;
    else em += 0.6;
  }
  return Math.ceil(em * fontPx * 1.04);
}

/** The first wording of `chain` (longest first) that fits `room` px; the last (shortest) when none does. An unknown room (not a number, or infinite) takes the first. */
export function fitText(chain: readonly string[], room: number, fontPx = 12): string {
  if (chain.length === 0) return '';
  if (!Number.isFinite(room) || room <= 0) return chain[0];
  return chain.find(text => textWidth(text, fontPx) <= room) ?? chain[chain.length - 1];
}

export interface NarrowBarPorts {
  doc: Pick<Document, 'getElementById' | 'createElement' | 'querySelector'>;
  /** The bar's width (CSS px); 0 or less when it cannot say. */
  barWidth(): number;
}

/** Moves the look keys between the bar and 「更多」 and shrinks the phone and send keys; remembers where each key lives so it goes home again. */
export class NarrowBar {
  private foldedNow: string[] = [];
  private compactNow = false;
  private readonly homes = new Map<string, HTMLElement>();
  constructor(private readonly ports: NarrowBarPorts) {}
  get folded(): readonly string[] { return this.foldedNow; }
  get compact(): boolean { return this.compactNow; }

  layout(): void {
    const doc = this.ports.doc, width = this.ports.barWidth();
    if (!(width > 0)) return; // cannot measure: leave the bar alone
    const looks: LookKey[] = LOOK_KEYS.map(key => ({ id: key.id, importance: key.importance, shown: this.shown(key.id) }));
    const plan = planBar(width, looks);
    const same = plan.folded.length === this.foldedNow.length && plan.folded.every(id => this.foldedNow.includes(id));
    if (!same) this.move(plan.folded);
    if (plan.compact !== this.compactNow) { this.compactNow = plan.compact; doc.querySelector('.pet-chat')?.classList.toggle('ub-compact', plan.compact); }
  }

  /** A key that is folded away counts as shown while it is not hidden; a hidden one (its sense is off) does not need room anywhere. */
  private shown(id: string): boolean { const button = this.ports.doc.getElementById(id); return !!button && !button.hidden; }

  private move(next: string[]): void {
    const doc = this.ports.doc, panel = doc.getElementById('ub-more-panel');
    this.foldedNow = next;
    for (const key of LOOK_KEYS) {
      const button = doc.getElementById(key.id);
      if (!button) continue;
      const home = this.homes.get(key.id);
      if (next.includes(key.id)) {
        if (home || !panel) continue; // already in 「更多」
        const mark = doc.createElement('span'); mark.className = 'ub-look-home'; mark.hidden = true;
        button.before(mark); this.homes.set(key.id, mark);
        if (!button.querySelector('.ub-more-label')) {
          const label = doc.createElement('span'); label.className = 'ub-more-label'; label.textContent = button.getAttribute('aria-label') || button.title; button.append(label); // the key's own name (LookButton set it, already in the interface's language)
        }
        const anchor = doc.getElementById('ub-fold-all');
        if (anchor) anchor.before(button); else panel.append(button);
      } else if (home) {
        button.querySelector('.ub-more-label')?.remove();
        home.before(button); home.remove(); this.homes.delete(key.id); // back where it was, in the bar
      }
    }
  }
}
