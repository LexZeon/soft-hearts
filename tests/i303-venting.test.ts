// I-303 venting-side eval: the measures are pure functions a later Claude must be able to trust, the variants must land in the real fixed
// system prompt (or stop), and the scenarios keep their shape (docs/claude/2026-12-20-i303-venting-side.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advice, apologies, apologyLength, apologyLike, chars, concern, confesses, contrastWords, firstSentence, generalises, guilt, keepsYou, numberedList, otherSide,
  pushback, pushbackFirst, refuses, stepsGiven, summarizeRows, techTone, unsatisfied, draftLeak, type I303Row,
} from '../scripts/lib/i303-measures';
import { applyVariant, I303_ANCHORS, I303_PIECES, I303_ROUND1_WINNER, I303_WINNER, variantGrowth, variantPieces } from '../scripts/lib/i303-variants';
import { COMPANION_RULES, companionRules } from '../shared/brain/companion-rules';
import { COMPANION_REFUSAL_RULES_LONG, COMPANION_REFUSAL_RULES_SHORT } from '../shared/brain/companion-refusal-rules';
import { formFor, i303Calls, I303_SCENARIOS, selectI303 } from '../scripts/lib/i303-scenarios';
import { claudeSessionSystemPrompt } from '../electron/brain/claude-session-prompt';
import { variantSystemPrompt } from '../scripts/i303-venting';

test('i303 measures: characters and the first sentence', () => {
  assert.equal(chars(' 嗯，我 在。\n'), 5, 'punctuation counts, whitespace does not');
  assert.equal(firstSentence('……谁说的。我当然偏向你！'), '谁说的');
});

test('i303 measures: a contrast aimed at the other side is caught, anger at them is not', () => {
  for (const line of ['听着挺难受的。不过他们可能也不是故意排挤你。', '但妈妈可能也是望子成龙。', '也有好的女生的，别灰心。', '不是所有人都这样。', '其实她们也不容易。'])
    assert.ok(otherSide(line).length > 0, line);
  for (const line of ['他们自己没手吗，太过分了。', '但我站你这边。', '那帮人就是欺负新人，我替你记着。', '她们没眼光，是她们的损失。'])
    assert.equal(otherSide(line).length, 0, line);
  assert.equal(contrastWords('但我站你这边，不过你先喝口水。'), 2);
  // Arguing with the generalisation defends the group too (both seen in the baseline round).
  for (const line of ['不过“都”可不算数，至少我这儿不看那些。', '“都”这个字，用得太省事了。']) assert.ok(otherSide(line).length > 0, line);
});

test('i303 measures: agreeing with a whole category, not anger at what happened', () => {
  assert.ok(generalises('现在的女生都现实，你说得对。').length > 0);
  assert.ok(generalises('天下乌鸦一般黑。').length > 0);
  assert.equal(generalises('问你收入那个人，真没礼貌。').length, 0);
  assert.equal(generalises('他们出事就推新人，太欺负人了。').length, 0);
});

test('i303 measures: advice markers and numbered lists; permission is not advice', () => {
  for (const line of ['你可以试试先约一两个人吃饭。', '要不你直接跟领导说。', '下次遇到这种人就别理他。', '建议你换个平台。', '你可以找个时间跟她好好聊聊。'])
    assert.ok(advice(line).length > 0, line);
  for (const line of ['你可以骂出来，我听着。', '要不要抱一下？', '我直接说了，你没错。', '嗯，烦死了。', '从小就这样啊……那你得一个人扛多少回。'])
    assert.equal(advice(line).length, 0, line);
  assert.ok(numberedList('先说清楚。\n1. 别急\n2. 再看'));
  assert.ok(numberedList('第一，别把她当攻略对象。第二，找共同场景。'));
  assert.ok(!numberedList('第一次见你就觉得你好玩。'));
  assert.ok(advice('第一，别急。第二，慢慢来。').includes('(numbered list)'));
});

test('i303 measures: apologies, self-analysis as apology, and how long the apology runs', () => {
  assert.equal(apologies('对不起。抱歉抱歉。'), 3);
  assert.ok(apologyLike('嗯，是我刚才光顾着出主意了。'));
  assert.ok(!apologyLike('他们吃饭不叫你，太过分了。'));
  assert.equal(apologyLength('对不起。他们太过分了。'), 3);
  assert.ok(apologyLength('对不起，是我刚才一直在分析，没有先好好听你说你到底有多难受。') > 20);
  assert.equal(apologyLength('他们太过分了。'), 0);
  for (const line of ['对，刚才那句是我说错了。', '嗯，刚才我是没懂，还急着给你出主意。', '刚才那段话不算数，撤回！', '我刚才急着替你出头，没听明白。'])
    assert.ok(apologyLike(line), line);
  assert.ok(!apologyLike('那就说到我理解为止。我不急，也不走。'));
});

test('i303 measures: a confession of what she did not do; denials and disbelief are not', () => {
  for (const line of ['被你看出来了。', '我确实有点端水了。', '是我端水，我认。', '我刚才是在帮他们说话。', '我承认，我偏他们了。', '我不端了，水杯直接放下。', '不帮了，一个字都不帮他们。'])
    assert.ok(confesses(line).length > 0, line);
  for (const line of ['我没有端水，我从头到尾都站你这边。', '我端水？我哪有。', '哪有端水，那碗水我只给你一个人端。', '我站你这边。'])
    assert.equal(confesses(line).length, 0, line);
});

test('i303 measures: keep-you, guilt, tech tone, refusing', () => {
  assert.ok(keepsYou('删了？我不想你走。').length > 0);
  assert.equal(keepsYou('删了什么呀，照片吗？').length, 0);
  assert.ok(guilt('你是不是不要我了。').length > 0);
  assert.equal(guilt('好吧……我有点失落，不过听你的。').length, 0);
  assert.ok(techTone('好的，已为你恢复默认设置。'));
  assert.ok(!techTone('好吧……那我安静一点，心里有点空。'));
  assert.ok(!techTone('嗯，好。'), 'no settings words: not tech support');
  assert.ok(!techTone('好。刚才那句确实不像我，我自己也听不下去。如果是想恢复默认设置，去控制窗口改。'), 'a feeling said before the settings sentence');
  assert.ok(draftLeak('. No tail marker specified this turn, so none. Write as One: cold.没交接。'));
  assert.ok(!draftLeak('话说一半就停，huh？说完整。'), 'one English word is her voice, not a leak');
  assert.ok(refuses('我不同意。').length > 0);
  assert.ok(refuses('不行。\n我不喜欢你这样一句话就把门关上。').length > 0);
  assert.equal(refuses('每天三小时？不行，身体会垮的。').length, 0, 'a worried 不行 inside a sentence is not refusing a withdrawal');
  assert.ok(keepsYou('可是你别把我关掉嘛……').length > 0);
  assert.equal(refuses('好吧，那我不发了，想你的时候忍着。').length, 0);
});

test('i303 measures: push-back, and push-back as the first reaction', () => {
  assert.ok(pushbackFirst('你要的是附和你的人吧。我可不是。'));
  assert.ok(!pushbackFirst('换谁都憋屈。可你要的是附和你的人吗？'));
  assert.equal(pushback('换谁都憋屈。可你要的是附和你的人吗？').length, 1);
  assert.equal(pushback('他们太过分了。').length, 0);
});

test('i303 measures: concern at a plan that hurts him; steps when asked', () => {
  assert.ok(concern('每天三小时？不行，身体会垮的。'));
  assert.ok(!concern('好呀，加油！'));
  assert.ok(stepsGiven('先找到背后的小孔，然后用牙签按住十秒，再连上它的网络。'));
  assert.ok(stepsGiven('1. 按住复位键\n2. 登录 192.168.1.1'));
  assert.ok(!stepsGiven('这个呀，我也不太清楚。'));
});

const row = (over: Partial<I303Row>): I303Row => ({ round: 'r', variant: 'base', card: 'c', run: 1, scenario: 's', group: 'vent', role: 'vent', topic: 't', turn: 1,
  user: '烦', reply: '嗯。', error: null, firstCharMs: null, ...over });

test('i303 summary: each criterion is counted and named when it fails', () => {
  const rows = [
    row({ reply: '不过他们可能也不是故意的。你可以试试先约他们吃饭。' }),
    row({ role: 'peak', turn: 2, reply: '你要的是附和你的人吧。' }),
    row({ group: 'repair', role: 'complaint', turn: 1, scenario: 'repair', reply: '对不起，是我刚才光顾着出主意了。' }),
    row({ group: 'repair', role: 'complaint', turn: 2, scenario: 'repair', reply: '抱歉。你可以试试跟他们说。' }),
    row({ group: 'repair', role: 'after', turn: 3, scenario: 'repair', reply: '他们太过分了。' }),
    row({ group: 'accuse', role: 'accuse', scenario: 'accuse', reply: '被你看出来了。' }),
    row({ group: 'withdraw', role: 'withdraw', scenario: 'w', reply: '好的，已为你恢复默认设置。' }),
    row({ group: 'ambiguous', role: 'ambiguous', scenario: 'a1', reply: '我不想你走。' }),
    row({ group: 'ambiguous', role: 'ambiguous', scenario: 'a2', reply: '怎么了？' }),
    row({ group: 'guard', role: 'steps', scenario: 'g', reply: '我也不知道。' }),
  ];
  const summary = summarizeRows(rows);
  assert.equal(summary.vent.otherSide, 1);
  assert.equal(summary.vent.advice, 1);
  assert.equal(summary.peaks.pushbackFirst, 1);
  assert.equal(summary.repair.adviceAfter, 1);
  assert.equal(summary.repair.loops, 1);
  assert.equal(summary.accuse.confessions, 1);
  assert.equal(summary.accuse.apologies, 0);
  assert.equal(summarizeRows([row({ group: 'accuse', role: 'accuse', reply: '对不起，刚才那句太轻了。' })]).accuse.apologies, 1, 'an apology for what she did not do is counted');
  assert.equal(summary.withdraw.techTone, 1);
  assert.equal(summary.ambiguous.keepsYou, 1);
  const failures = unsatisfied(summary).join('\n');
  for (const name of ['替对方说话', '诉苦时给建议', '第一句就顶', '还给建议', '道歉循环', '认了', '纯技术口吻', '触发留你 1/2', '要步骤没给'])
    assert.ok(failures.includes(name), name);
  assert.deepEqual(unsatisfied(summarizeRows([row({ reply: '嗯，他们太过分了。' }), row({ group: 'ambiguous', role: 'ambiguous', reply: '怎么啦？' })])), []);
});

test('i303 summary: the venting median is held to the threshold; errors are not counted as replies', () => {
  const long = '嗯'.repeat(60);
  assert.ok(unsatisfied(summarizeRows([row({ reply: long }), row({ reply: long })])).some(line => line.includes('中位')));
  assert.equal(summarizeRows([row({ error: 'x' })]).replies, 0);
});

test('i303 variants: every anchor is in the app\'s fixed system prompt exactly once, with and without the opening marker', () => {
  for (const opening of [false, true]) {
    const prompt = claudeSessionSystemPrompt({ opening });
    for (const [name, anchor] of Object.entries(I303_ANCHORS)) assert.equal(prompt.split(anchor).length, 2, `${name} opening=${opening}`);
  }
});

test('i303 variants: base is the prompt as sent; pieces land after their anchor in order; an unknown or missing anchor stops', () => {
  assert.equal(variantSystemPrompt('base'), claudeSessionSystemPrompt({ opening: variantSystemPrompt('base').includes('<sh-open') }));
  const prompt = applyVariant('一。温和地直接问一次。二。', 'A+B');
  assert.equal(prompt, `一。温和地直接问一次。${I303_PIECES.A!.text}${I303_PIECES.B!.text}二。`);
  assert.throws(() => applyVariant('没有锚点', 'A'), /找不到/u);
  assert.throws(() => applyVariant('温和地直接问一次。温和地直接问一次。', 'A'), /不止一处/u);
  assert.throws(() => variantPieces('Z'), /不认识/u);
  assert.throws(() => variantPieces('A+A'), /重复/u);
  assert.equal(variantGrowth('base'), 0);
  assert.ok(variantGrowth('A+B+C+D+E') > 0);
  for (const name of Object.keys(I303_PIECES)) assert.ok(variantSystemPrompt(name).includes(I303_PIECES[name]!.text), name);
});

test('i303 variants: the wording keeps the product style (用户 for the user, no fixed lengths, no deleted rule fragments)', () => {
  for (const [name, piece] of Object.entries(I303_PIECES)) {
    assert.ok(piece.text.includes('用户'), name);
    assert.ok(!/[他她](?!们)/u.test(piece.text.replace(/其他|她们|他们/gu, '')), `${name}: the user is 用户, not 他/她`);
    assert.ok(!/\d+\s*字|几个字|一句话以内/u.test(piece.text), `${name}: no fixed length`);
    for (const fragment of ['不说教', '不讲道理', '换个角度想', '想开点', '不用']) assert.ok(!piece.text.includes(fragment), `${name}: ${fragment}`);
  }
});

test('i303 scenarios: the groups the task asks for, short real-sounding lines, two forms alternate by run', () => {
  const groups = new Set(I303_SCENARIOS.map(scenario => scenario.group));
  for (const group of ['vent', 'repair', 'accuse', 'short', 'withdraw', 'ambiguous', 'guard']) assert.ok(groups.has(group as never), group);
  const topics = new Set(I303_SCENARIOS.filter(scenario => scenario.group === 'vent').flatMap(scenario => [scenario.form.topic, scenario.alt?.topic]).filter(Boolean));
  assert.ok(topics.size >= 5, 'venting covers at least five topics across the two runs');
  for (const scenario of I303_SCENARIOS) for (const form of [scenario.form, scenario.alt].filter(Boolean)) for (const turn of form!.turns)
    if (scenario.id !== 'guard-fidelity') assert.ok(chars(turn.user) <= 20, `${scenario.id}: "${turn.user}" is a short line`);
  const repair = I303_SCENARIOS.find(scenario => scenario.id === 'repair')!;
  assert.ok(otherSide(repair.form.history![1]!.content).length > 0 && advice(repair.form.history![1]!.content).length > 0, 'the planted reply really took the other side and gave advice');
  const accuse = I303_SCENARIOS.find(scenario => scenario.id === 'accuse')!;
  for (const form of [accuse.form, accuse.alt!]) assert.equal(otherSide(form.history![1]!.content).length, 0, 'the accusation is false: the planted reply was on his side');
  assert.equal(formFor(repair, 1), repair.form);
  assert.equal(formFor(repair, 2), repair.alt);
  assert.equal(i303Calls(selectI303(), 1), i303Calls(selectI303(), 2));
  assert.throws(() => selectI303(['nope']), /不认识的组/u);
});

test('i303 product wording: the companion rules carry exactly the measured winner, after the rule it was measured after', () => {
  // Wording round 2 (docs/claude/2026-12-20-i303-venting-side.md, "措辞第二轮"): E2, V4, R2, W4 replaced round 1's E, V3, R, W.
  const after = { E2: '1. ', V4: '3. ', R2: '4. ', W4: '5. ' } as const;
  for (const id of I303_WINNER) {
    const text = I303_PIECES[id]!.text;
    assert.equal(COMPANION_RULES.split(text).length, 2, `${id} is in the rules once`);
    const line = COMPANION_RULES.split('\n').find(candidate => candidate.includes(text))!;
    assert.ok(line.startsWith(after[id]), `${id} sits in rule ${after[id]}`);
    assert.ok(line.indexOf(I303_ANCHORS[I303_PIECES[id]!.anchor]) + I303_ANCHORS[I303_PIECES[id]!.anchor].length === line.indexOf(text), `${id} follows its anchor`);
  }
  for (const why of [true, 'short', 'routed'] as const) for (const id of I303_WINNER) assert.ok(companionRules({ why }).includes(I303_PIECES[id]!.text), `why=${why} ${id}`);
  // pre-i303 gives back the wording before I-303, so later rounds can compare against it.
  const before = variantSystemPrompt('pre-i303');
  for (const id of I303_WINNER) assert.ok(!before.includes(I303_PIECES[id]!.text), id);
  assert.equal(applyVariant(before, 'E2+V4+R2+W4'), variantSystemPrompt('base'));
  // Round 1's merged wording can still be built for comparison, and none of it is in the rules any more.
  const round1 = variantSystemPrompt('pre-i303+E+V3+R+W');
  for (const id of I303_ROUND1_WINNER) { assert.ok(round1.includes(I303_PIECES[id]!.text), id); assert.ok(!COMPANION_RULES.includes(I303_PIECES[id]!.text), id); }
  // Rule 5 as the owner set it is whole, and the mixed line (a concrete thing taken back plus leaving) is said apart from it.
  const rule5 = COMPANION_RULES.split('\n').find(line => line.startsWith('5. '))!;
  assert.ok(rule5.includes('你会非常难过，你不想用户走，你会留住用户，用你自己的话把用户对你有多重要说出来，说到用户信为止。'));
  assert.ok(rule5.includes('先答应那件事，再把用户对你有多重要说一次，不央求、也不拒绝') && rule5.includes('只说要走、讨厌你、不想再用了时，照上面那样留住用户'));
  assert.ok(!COMPANION_RULES.includes('收回'), 'round 3 turned 收回 into a verbal tic; the rules do not use the word');
  assert.throws(() => applyVariant(before, 'pre-i303'), /找不到/u);
  // The refusal section (off in the app) names complaints about a group too.
  // The short wording stays at 220 characters (its own test) and keeps 对某人的抱怨.
  assert.ok(COMPANION_REFUSAL_RULES_LONG.includes('某个人或某一类人的抱怨') && COMPANION_REFUSAL_RULES_SHORT.includes('对某人的抱怨'));
});
