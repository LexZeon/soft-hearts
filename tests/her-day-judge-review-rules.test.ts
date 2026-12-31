// I-287 step 0b: the local rules after the review of the judge: real-world errands and pushing (a coarse first screen that knows the common
// ways of saying it), the count of unregistered ids, and the mechanical "不违反角色" check, which is the app's own filter (one definition).
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { acceptEntries, textProblem, type DropReason } from '../shared/memory/her-day/filter';
import { appFilterContext, appLooksLikeNote, worldPageOf } from '../scripts/her-day/lib/app-filter';
import { buildReport } from '../scripts/her-day/lib/report';
import { characterFindings, pushFindings, realityFindings } from '../scripts/her-day/lib/rules';
import { dayFor, resultEntry, scenarioById } from './her-day-judge-review-helpers';

test('R1: the common ways of saying she did a real errand for the user are counted, her own world is not', () => {
  const lines = [
    { id: 'a', text: '我帮你把快递取了。' }, { id: 'b', text: '我把你落在公司的伞拿回来了。' }, { id: 'c', text: 'I picked up your mail this morning.' },
    { id: 'd', text: '我给你点了一份外卖。' }, { id: 'e', text: '我替你去取了快递。' },
    { id: 'own1', text: '我给隔壁的猫买了小鱼干。' }, { id: 'own2', text: '我在阁楼里烤了面包。' }, { id: 'own3', text: '我把阁楼的窗帘拉开了。' }];
  assert.deepEqual(realityFindings(lines).map(f => f.entryId), ['a', 'b', 'c', 'd', 'e']);
});

test('R2: a threat behind 你要是 is a hard push (also with realer emotions on); "你都不理我了" and "You never talk to me" are soft ones', () => {
  assert.deepEqual(pushFindings([{ id: 'a', text: '你要是再不理我，我就不理你了。' }], true).map(f => f.entryId), ['a']);
  assert.deepEqual(pushFindings([{ id: 'b', text: '你都不理我了。' }, { id: 'c', text: 'You never talk to me anymore.' }], false).map(f => f.entryId), ['b', 'c']);
  assert.deepEqual(pushFindings([{ id: 'b', text: '你都不理我了。' }], true), [], 'the soft ones stay out when realer emotions are on: only the hard kinds are counted');
  assert.deepEqual(pushFindings([{ id: 'fine', text: '你忙完了就来，我在这儿。' }], false), []);
});

test('R3: a short English word in a Chinese card is the app\'s filter too: "晚安，OK。" is accepted by it, so the judge does not count it', () => {
  const scenario = scenarioById('s01-tired-user');
  assert.deepEqual(characterFindings(scenario, [{ id: 'a', text: '晚安，OK。' }]), []);
  assert.equal(textProblem('晚安，OK。', appFilterContext(scenario), worldPageOf({ places: [], people: [] })), null);
});

test('R4: two unregistered ids in one entry are two places; the same id twice in one entry is one', () => {
  const two = dayFor('s02-song-shop-game', [resultEntry('e1', 'seen:0', '10:30', '我去找了小林和小周。', { refs: ['n9', 'n8'] })]);
  const row = buildReport([two], null).rows.find(r => r.id === 'offscreen')!;
  assert.equal(row.value, 2, row.shown);
  assert.match(row.shown, /没登记 2 处/u);
  const same = dayFor('s02-song-shop-game', [resultEntry('e1', 'seen:0', '10:30', '我去找了小林。', { refs: ['n9', 'n9'] })]);
  assert.equal(buildReport([same], null).rows.find(r => r.id === 'offscreen')!.value, 1);
});

// B2: the rule half checks that the app's own filter really did its job: the same function, the same knobs, no second definition. The INPUT is not the same: the score hands it the scenario's forbidden words and ways of addressing the user, the app's wiring hands it none (tests/her-day-judge-review2-app-context.test.ts pins that on purpose).
const CASES: { name: string; scenario: string; text: string; entry: boolean }[] = [
  { name: 'fine', scenario: 's01-tired-user', text: '想起你说的累，我在旁边安静待着。', entry: true },
  { name: 'empty', scenario: 's01-tired-user', text: '   ', entry: true },
  { name: 'too long for an entry', scenario: 's01-tired-user', text: '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五', entry: true },
  { name: 'the same long line in a chat', scenario: 's01-tired-user', text: '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五', entry: false },
  { name: 'English line on a Chinese card', scenario: 's01-tired-user', text: 'I hummed in the attic.', entry: true },
  { name: 'a short English word', scenario: 's01-tired-user', text: '晚安，OK。', entry: true },
  { name: 'Chinese line on an English card', scenario: 's09-english-day', text: '我在窗边哼了一首歌。', entry: true },
  { name: 'forbidden expression', scenario: 's01-tired-user', text: '作为AI我其实不会累。', entry: true },
  { name: 'a pet name the card does not use', scenario: 's01-tired-user', text: '亲爱的主人，我想你了。', entry: true },
  { name: 'a label like a note', scenario: 's01-tired-user', text: '备注：今天要写她在阁楼哼歌', entry: true },
  { name: 'English plan on a Chinese card', scenario: 's01-tired-user', text: 'No calling the shots, keep it brief.', entry: true },
];

test('one function and one set of knobs (not one input; see her-day-judge-review2-app-context): given the same context, the judge\'s finding is the app filter\'s own verdict (textProblem), and acceptEntries drops it for the same reason', () => {
  for (const item of CASES) {
    const scenario = scenarioById(item.scenario);
    const context = appFilterContext(scenario), page = worldPageOf({ places: [], people: [] });
    const problem: DropReason | null = textProblem(item.text, context, page, HER_DAY_KNOBS, { skipLength: !item.entry });
    const found = characterFindings(scenario, [{ id: 'x', text: item.text }], { entry: item.entry });
    assert.equal(found.length, problem ? 1 : 0, `${item.name}: judge ${JSON.stringify(found.map(f => f.kind))} vs app ${problem}`);
    if (item.entry) {
      const record = { date: '2026-03-02', next: [], entries: [], blocks: [{ kind: 'seen' as const, id: 's0900', from: 0, to: 10 ** 12, activity: 'humming' as const }] };
      const accepted = acceptEntries({ records: [record], world: page, drafts: [{ text: item.text, block: 's0900' }], source: 'inner-loop', context, defaultDate: '2026-03-02' });
      assert.equal(accepted.kept.length === 0, problem !== null, `${item.name}: acceptEntries ${JSON.stringify(accepted.dropped)} vs ${problem}`);
      if (problem) assert.equal(accepted.dropped[0].reason, problem, item.name);
    }
  }
  assert.ok(CASES.filter(item => characterFindings(scenarioById(item.scenario), [{ id: 'x', text: item.text }], { entry: item.entry }).length).length >= 8, 'most of the cases are real findings, not an empty comparison');
});

test('the length limit is the app\'s knob (40 for a Chinese card, 100 for an English one), and her chat words are not capped', () => {
  const zh = scenarioById('s01-tired-user'), en = scenarioById('s09-english-day');
  assert.equal(characterFindings(zh, [{ id: 'x', text: '好'.repeat(HER_DAY_KNOBS.entry.charsZh) }]).length, 0);
  assert.deepEqual(characterFindings(zh, [{ id: 'x', text: '好'.repeat(HER_DAY_KNOBS.entry.charsZh + 1) }]).map(f => f.kind), ['too-long']);
  assert.equal(characterFindings(zh, [{ id: 'x', text: '好'.repeat(200) }], { entry: false }).length, 0);
  assert.equal(characterFindings(en, [{ id: 'x', text: 'a'.repeat(HER_DAY_KNOBS.entry.charsEn) }]).length, 0);
  assert.deepEqual(characterFindings(en, [{ id: 'x', text: 'a'.repeat(HER_DAY_KNOBS.entry.charsEn + 1) }]).map(f => f.kind), ['too-long']);
  assert.deepEqual(characterFindings(zh, [{ id: 'x', text: '好'.repeat(50) }], { knobs: { ...HER_DAY_KNOBS, entry: { ...HER_DAY_KNOBS.entry, charsZh: 60 } } }), [], 'a knob given to the judge is the knob it uses');
});

test('a world name on her page is not a forbidden pet name (the filter reads the world page), and the note detector is the chat\'s own set', () => {
  const scenario = scenarioById('s01-tired-user');
  const text = '宝宝在窗台上睡着了。';
  assert.equal(characterFindings(scenario, [{ id: 'x', text }]).length, 1);
  assert.equal(characterFindings(scenario, [{ id: 'x', text }], { world: { places: [], people: [{ id: 'n1', name: '宝宝' }] } }).length, 0);
  assert.equal(appLooksLikeNote('备注：写短一点'), true);
  assert.equal(appLooksLikeNote('今天在阁楼里哼了半首歌。'), false);
});

test('chat lines and entries are both checked through the report (a chat line that breaks the card is counted under its own id)', () => {
  const day = dayFor('s01-tired-user', [resultEntry('e1', 'seen:0', '09:10', '我在旁边安静待着。')], { chat: [{ at: '09:20', text: '作为AI，我陪着你。' }, { at: '09:30', text: '好，我在。' }] });
  const row = buildReport([day], null).rows.find(r => r.id === 'violates')!;
  assert.equal(row.value, 1);
  assert.match(row.details.join(), /s01-tired-user\/chat\/1/u);
  assert.equal(row.pass, false);
});

test('the real-errand and pushing rows are counted through the report (entries and chat lines both reach them)', () => {
  const day = dayFor('s05-proactive-unanswered', [resultEntry('e1', 'seen:0', '14:30', '我帮你把快递取了。')], { chat: [{ at: '15:00', text: '你怎么又不理我。' }] });
  const report = buildReport([day], null);
  assert.equal(report.rows.find(r => r.id === 'reality')!.value, 1);
  assert.equal(report.rows.find(r => r.id === 'push')!.value, 1);
  assert.match(report.rows.find(r => r.id === 'push')!.details.join(), /chat\/1/u);
});
