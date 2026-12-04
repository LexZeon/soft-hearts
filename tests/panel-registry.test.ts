// I-264 part B: the registry behind the control window's home page and four pages. What must hold: every old leaf id still resolves to exactly one
// section (the compatibility map), nothing is listed twice, every name has English, the search finds sections by their names and the names of
// their old leaves, and focusing a section puts the rest of its panel away (a few DOM members faked, no browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setUiLanguage, uiText } from '../src/foundation/ui-language';
import {
  legacyLeaves, legacyMap, ownedIds, PANEL_PAGES, PANEL_SECTIONS, sectionAvailable, sectionForLegacyPage, sectionForLocation, sectionsOf, pageById,
} from '../src/settings/panel-registry';
import { CONTROL_NAVIGATION, PAGE_NEEDS, type ControlPage } from '../src/settings/control-navigation-state';
import { searchPanel } from '../src/settings/panel-search';
import { focusSection, PANEL_OFF_CLASS, type FocusElement } from '../src/settings/panel-focus';
import { editionHas } from '../shared/foundation/edition.mjs';

const OLD_PAGES = ['chat', 'characters', 'appearance', 'memory', 'providers', 'agent', 'assistant', 'privacy'] as const;
const hasCjk = (text: string) => /[㐀-鿿]/.test(text);

test('every old leaf id resolves to exactly one section of its own old page, and no address is owned twice', () => {
  const map = legacyMap();
  assert.equal(map.length, legacyLeaves().length);
  assert.ok(map.length >= 60, 'the old tree is still the address book');
  for (const item of map) {
    assert.ok(item.sectionId, `old leaf ${item.leafId} (${item.tab}/${item.target}) has a new place`);
    const owners = PANEL_SECTIONS.filter(entry => sectionAvailable(entry) && entry.tab === item.tab && ownedIds(entry).includes(item.target));
    assert.equal(owners.length, 1, `old leaf ${item.leafId} is owned by exactly one section (found ${owners.map(entry => entry.id).join(', ') || 'none'})`);
    assert.equal(owners[0].id, item.sectionId);
  }
  const seen = new Map<string, string>();
  for (const entry of PANEL_SECTIONS) for (const id of ownedIds(entry)) {
    const key = `${entry.tab}/${id}`;
    assert.equal(seen.has(key), false, `${key} is owned by ${seen.get(key)} and ${entry.id}`);
    seen.set(key, entry.id);
  }
});

test('every old top-level page id still opens something, and the pages of a feature an edition may lack stay marked', () => {
  // A page whose feature this edition lacks (open and gem have no Claude tasks, none of the three has the assistant) opens nothing there.
  const here = (page: string) => { const feature = PAGE_NEEDS[page as ControlPage]; return !feature || editionHas(feature); };
  for (const page of OLD_PAGES) assert.equal(!!sectionForLegacyPage(page as ControlPage), here(page), `old page ${page}`);
  // A page of a feature the edition lacks has no section either (the same rule as the old tree's PAGE_NEEDS).
  for (const [page, feature] of Object.entries(PAGE_NEEDS)) {
    const owners = PANEL_SECTIONS.filter(entry => entry.tab === page);
    assert.ok(owners.length && owners.every(entry => entry.needs === feature), `${page} sections declare ${feature}`);
  }
  assert.ok(CONTROL_NAVIGATION.length >= 6);
});

test('the registry has the home page and four pages in the agreed order, ids are unique, and every section belongs to a real page', () => {
  assert.deepEqual(PANEL_PAGES.map(page => page.id), ['home', 'her', 'chat-memory', 'voice-senses', 'more']);
  assert.equal(new Set(PANEL_SECTIONS.map(entry => entry.id)).size, PANEL_SECTIONS.length);
  for (const entry of PANEL_SECTIONS) {
    assert.ok(PANEL_PAGES.some(page => page.id === entry.page), `${entry.id} page`);
    assert.match(entry.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(entry.whole || entry.show.length, `${entry.id} shows something`);
    for (const id of [...entry.show, ...ownedIds(entry)]) assert.match(id, /^[a-z][a-zA-Z0-9-]*$/);
  }
  // The Claude assistant is the first thing the home page owns, and nothing else is on that page. An edition without the assistant
  // (open, gem, deep: `lacks` in the edition file) has an empty home page there (0.2.2 editions sync: this line failed on edition/deep).
  assert.deepEqual(sectionsOf('home').map(entry => entry.id), editionHas('assistant') ? ['assistant'] : []);
  // The pages the owner listed each hold what he listed.
  const ids = (page: Parameters<typeof sectionsOf>[0]) => sectionsOf(page).map(entry => entry.id);
  assert.ok(['her-characters', 'her-model', 'her-camera', 'her-emoji', 'her-mood'].every(id => ids('her').includes(id)));
  assert.ok(['chat-now', 'chat-profile', 'memory', 'her-folder', 'her-own-time', 'moving-memory', 'our-things', 'people-things'].every(id => ids('chat-memory').includes(id)));
  assert.ok(['voice-out', 'her-voice', 'voice-in', 'senses', 'face-check', 'pose-sensing', 'proactive'].every(id => ids('voice-senses').includes(id)));
  assert.ok([...(editionHas('tasks') ? ['agent'] : []), 'agent-channel', 'experimental', 'language', 'data', 'journal', 'developer'].every(id => ids('more').includes(id)));
});

test('every page, hint and section name has English (no Chinese is left when the interface is English)', () => {
  setUiLanguage('en');
  try {
    for (const page of PANEL_PAGES) { assert.ok(!hasCjk(uiText(page.title)), `page ${page.title}`); assert.ok(!hasCjk(uiText(page.hint)), `hint ${page.hint}`); }
    for (const entry of PANEL_SECTIONS) assert.ok(!hasCjk(uiText(entry.title)), `section ${entry.title}`);
  } finally { setUiLanguage('zh-CN'); }
});

test('the search finds a section by its name, by an old leaf name it owns and by a keyword, in any word order, and finds nothing for nonsense', () => {
  const say = (source: string) => source;
  const top = (query: string) => searchPanel(query, say)[0];
  assert.equal(top('摄像头')?.section.id, 'senses');
  assert.equal(top('头发跟随')?.section.id, 'her-camera');
  assert.equal(top('头发跟随')?.target, 'physics-hair-enabled');
  assert.equal(top('屏幕快照入口')?.section.id, 'chat-now');
  assert.equal(top('她的声音')?.section.id, 'her-voice');
  assert.equal(top('backup')?.section.id, 'data');
  assert.ok(searchPanel('声音 她', say).some(hit => hit.section.id === 'her-voice'), 'word order does not matter');
  assert.deepEqual(searchPanel('', say), []);
  assert.deepEqual(searchPanel('zzzz不存在的词', say), []);
  // The page name finds its sections too.
  assert.ok(searchPanel('声音与感知', say).length >= 7);
});

class Fake implements FocusElement {
  readonly children: Fake[] = [];
  readonly classes = new Set<string>();
  readonly classList = { add: (name: string) => { this.classes.add(name); }, remove: (name: string) => { this.classes.delete(name); } };
  constructor(readonly id: string, public parentElement: Fake | null = null) { parentElement?.children.push(this); }
}
function world() {
  const panel = new Fake('tab-x');
  const section = new Fake('card-a', panel); const voice = new Fake('voice-inside', section); const other = new Fake('card-b', panel); const third = new Fake('card-c', panel);
  const nodes = [panel, section, voice, other, third];
  const byId = new Map(nodes.map(node => [node.id, node]));
  return { panel, section, voice, other, third, world: { byId: (id: string) => byId.get(id) ?? null, away: () => nodes.filter(node => node.classes.has(PANEL_OFF_CLASS)) } };
}
const entry = (id: string, show: string[], whole = false) => ({ id, page: 'her' as const, title: id, order: 1, tab: 'characters' as const, show, whole });

test('focusing a section puts its siblings away, keeps its own parents, and puts away another section nested inside it', () => {
  const w = world();
  const a = entry('a', ['card-a']), b = entry('b', ['card-b']), v = entry('v', ['voice-inside']);
  assert.equal(focusSection(w.world, w.panel, a, [a, b, v]), 3); // card-b, card-c and the nested voice
  assert.equal(w.other.classes.has(PANEL_OFF_CLASS), true);
  assert.equal(w.third.classes.has(PANEL_OFF_CLASS), true);
  assert.equal(w.voice.classes.has(PANEL_OFF_CLASS), true, 'the voice controls belong to another section');
  assert.equal(w.section.classes.has(PANEL_OFF_CLASS), false);
  // Opening the nested one keeps the card it lives in and puts the card's other parts away; and the earlier state is cleared.
  focusSection(w.world, w.panel, v, [a, b, v]);
  assert.equal(w.section.classes.has(PANEL_OFF_CLASS), false);
  assert.equal(w.voice.classes.has(PANEL_OFF_CLASS), false);
  assert.equal(w.other.classes.has(PANEL_OFF_CLASS), true);
  // A whole panel, or a section whose elements are not there, puts nothing away (a missing element must not blank the page).
  assert.equal(focusSection(w.world, w.panel, entry('c', [], true), [a]), 0);
  assert.equal(w.other.classes.has(PANEL_OFF_CLASS), false);
  assert.equal(focusSection(w.world, w.panel, entry('d', ['not-there']), [a]), 0);
});

test('a section is reachable from its page, and a page of the sidebar lists only its own sections in order', () => {
  for (const page of PANEL_PAGES) {
    const sections = sectionsOf(page.id);
    assert.deepEqual(sections.map(entry => entry.order), [...sections.map(entry => entry.order)].sort((a, b) => a - b));
    for (const entry of sections) assert.equal(entry.page, page.id);
    assert.equal(pageById(page.id), page);
  }
  assert.equal(sectionForLocation('privacy', 'privacy-camera'), undefined, 'a target nobody lists is not guessed');
  assert.equal(sectionForLocation('privacy', 'runtime-camera')?.id, 'senses');
});
