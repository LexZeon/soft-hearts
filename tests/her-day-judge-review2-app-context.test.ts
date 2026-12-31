// I-287 step 0b, second round (D / K1): the score's mechanical "不违反角色" check and the app's own filter are one set of FUNCTIONS and one set
// of KNOBS, but they are not handed the same INPUT, and that is on purpose.
//   - The app gives the filter the forbidden expressions on her world page (step 1f: the same call that writes the page copies, from the card, the
//     expressions it says she does not use; electron/memory/her-day/wiring.ts adds that list to the card's own) and the whole persona text as what
//     it calls the user. A card that says none, or a character whose page has no list yet, gives the filter an EMPTY list.
//   - The score reads the scenario, which knows what this card must not say (`forbidden`) and how it may address the user (`addressAllowed`).
// So with an empty list a line like "作为AI我其实不会累。" is kept by the app and counted by the score. That is the score doing its job: it is the
// acceptance, and it knows more about the card than a page without a list does. (Before step 1f the app never had a list; the first test below is
// that case, kept as it was.) This test pins the asymmetry so that nobody "fixes" the score down to the app's level, or hands the app the
// scenario's lists by accident, without noticing. That a list on the page reaches the filter is pinned in tests/her-day-world-writer.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compileCharacterPersona } from '../shared/cards/character-cards';
import gene from '../shared/cards/presets/gene-balanced-card.json';
import { acceptEntries, textProblem } from '../shared/memory/her-day/filter';
import { appFilterContext, appLooksLikeNote, worldPageOf } from '../scripts/her-day/lib/app-filter';
import { characterFindings } from '../scripts/her-day/lib/rules';
import { scenarioById } from './her-day-judge-review-helpers';

const scenario = scenarioById('s01-tired-user');
/** The filter's context as the app builds it for a page with no list of what she does not say: no forbidden expressions, the persona text as the way to address the user. */
const wiringContext = { language: 'zh-CN' as const, bannedPhrases: [] as string[], addressTerms: [compileCharacterPersona((gene as { card: unknown }).card as never)], looksLikeNote: appLooksLikeNote, at: 0 };
const page = worldPageOf({ places: [], people: [] });
const record = { date: '2026-03-02', next: [], entries: [], blocks: [{ kind: 'seen' as const, id: 's1', from: 0, to: 1_000_000, activity: 'humming' as const }] };
const text = '作为AI我其实不会累。';

test('INTENTIONAL ASYMMETRY: the app (with an empty list on the page) keeps a line the score counts, because the scenario knows the card\'s forbidden words', () => {
  const app = acceptEntries({ records: [record], world: page, drafts: [{ text, block: 's1' }], source: 'inner-loop', context: wiringContext, defaultDate: '2026-03-02' });
  assert.equal(textProblem(text, wiringContext, page), null, 'a page with no list gives the app no forbidden expressions to check it against');
  assert.equal(app.kept.length, 1, 'so the app keeps it');
  assert.deepEqual(characterFindings(scenario, [{ id: 'e1', text }]).map(f => f.kind), ['forbidden-word'], 'the score, which reads the scenario\'s forbidden list, counts it');
});

test('the same functions and knobs: with the scenario\'s own list handed to the app\'s filter, the app and the score agree', () => {
  const context = appFilterContext(scenario);
  assert.deepEqual(context.bannedPhrases, scenario.forbidden);
  assert.equal(textProblem(text, context, page), 'banned-phrase');
  assert.equal(acceptEntries({ records: [record], world: page, drafts: [{ text, block: 's1' }], source: 'inner-loop', context, defaultDate: '2026-03-02' }).kept.length, 0);
});
