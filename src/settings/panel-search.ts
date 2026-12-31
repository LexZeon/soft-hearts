// I-264 part B: the search box on the home page. It reads the registry only: a section's name, its keywords, the names of the old leaves it
// owns (so 「屏幕快照入口」 or 「头发跟随」 still find their section) and its page's name, all in the interface language. A word order is never assumed:
// every word typed must be found somewhere in the entry's text, in any order.
import { EARLY_FEATURES } from '../../shared/foundation/early-features';
import { EARLY_BLOCK_ID, earlyRowId } from './early-ids';
import { legacyLeaves, ownedIds, pageById, sectionAvailable, PANEL_SECTIONS, type PanelPageId, type PanelSection } from './panel-registry';

export interface PanelSearchHit {
  readonly section: PanelSection;
  /** The element the click should land on: the best matching old leaf's target, else the section's first. */
  readonly target: string;
  /** What matched best, in the interface language (the section's own name when only that matched). */
  readonly label: string;
  readonly page: PanelPageId;
  readonly score: number;
}

const fold = (text: string): string => text.normalize('NFKC').toLowerCase();
const words = (query: string): string[] => fold(query).split(/[\s,，、;；]+/).filter(Boolean);

/** `say` is uiText in the app (and the identity in tests that want the Chinese source). */
/** An experimental row is found only where this run's page has it (not in another edition, nor while its file cannot be read). */
export const onPage = (hits: readonly PanelSearchHit[], has: (id: string) => boolean): PanelSearchHit[] => hits.filter(hit => !hit.target.startsWith('early-') || has(hit.target));

export function searchPanel(query: string, say: (source: string) => string, sections: readonly PanelSection[] = PANEL_SECTIONS, forLeaves = legacyLeaves()): PanelSearchHit[] {
  const wanted = words(query);
  if (!wanted.length) return [];
  const hits: PanelSearchHit[] = [];
  for (const section of sections) {
    if (!sectionAvailable(section)) continue;
    const owned = new Set(ownedIds(section));
    const leaves = forLeaves.filter(leaf => leaf.page === section.tab && owned.has(leaf.target));
    const name = fold(say(section.title)), source = fold(section.title);
    const pageName = fold(say(pageById(section.page).title));
    const extra = (section.keywords ?? []).map(fold);
    const leafTexts = leaves.map(leaf => ({ leaf, text: fold(say(leaf.label)) + ' ' + fold(leaf.label) }));
    const haystack = [name, source, pageName, ...extra, ...leafTexts.map(item => item.text)].join(' \n ');
    if (!wanted.every(word => haystack.includes(word))) continue;
    // Better when a word is in the name itself; best when the whole query is.
    let score = wanted.reduce((sum, word) => sum + (name.includes(word) || source.includes(word) ? 3 : leafTexts.some(item => item.text.includes(word)) ? 2 : 1), 0);
    if (name.includes(fold(query).trim()) || source.includes(fold(query).trim())) score += 5;
    const best = leafTexts.find(item => wanted.every(word => item.text.includes(word))) ?? leafTexts.find(item => wanted.some(word => item.text.includes(word)));
    hits.push({ section, target: best?.leaf.target ?? ownedIds(section)[0] ?? section.show[0] ?? '', label: best ? say(best.leaf.label) : say(section.title), page: section.page, score });
  }
  // Each experimental feature is found by its own name and lands on its own row; 「实验」 lands on the top of the list.
  const experimental = sections.find(section => section.id === 'experimental');
  if (experimental && sectionAvailable(experimental)) {
    const places = [{ zh: '实验功能', en: 'Experimental features', target: EARLY_BLOCK_ID }, ...EARLY_FEATURES.map(item => ({ zh: item.name.zh, en: item.name.en, target: earlyRowId(item.id) }))];
    for (const place of places) {
      const text = [place.zh, place.en, say(place.zh)].map(fold).join(' \n ');
      if (!wanted.every(word => text.includes(word))) continue;
      hits.push({ section: experimental, target: place.target, label: say(place.zh), page: experimental.page, score: wanted.length * 3 + (text.includes(fold(query).trim()) ? 6 : 0) });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.section.order - b.section.order);
}
