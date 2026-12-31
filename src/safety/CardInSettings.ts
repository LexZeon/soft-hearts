// The help card where the user can always look at it: 隐私与设置, under 「所在地区（求助信息用）」, folded behind 「看看这张卡」. The card itself comes up once a
// night (shared/safety/state.ts), so whoever closed it needs a place to find it again. Drawn here, in this window, with the numbers built into the app: the
// host is not asked, nothing is counted as shown, and she hears nothing of it. Record: docs/claude/2026-12-26-help-card-once.md.
import type { CrisisRegion } from '../../shared/safety/crisis-lines';
import { uiText } from '../foundation/ui-language';

/** `render`: src/safety/SafetyCard.ts renderSafetyCard; the region is the one chosen in `select` now. */
export function mountCardInSettings(select: HTMLSelectElement, region: () => CrisisRegion, render: (doc: Document, region: CrisisRegion, answer: null) => HTMLElement): void {
  const doc = select.ownerDocument, look = doc.createElement('details'), open = doc.createElement('summary');
  look.className = 'safety-card-look';
  look.dataset.safetyCardLook = '';
  open.textContent = uiText('看看这张卡');
  look.append(open);
  const draw = () => {
    look.querySelector('.safety-card')?.remove();
    if (!look.open) return;
    const card = render(doc, region(), null);
    card.classList.add('in-settings');
    look.append(card);
  };
  look.addEventListener('toggle', draw);
  select.addEventListener('change', draw);
  (select.closest('.settings-section') ?? select.parentElement)?.append(look);
}
