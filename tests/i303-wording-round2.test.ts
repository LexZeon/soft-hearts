// I-303 wording round 2 (docs/claude/2026-12-20-i303-venting-side.md, "wording round 2"): the counters for the weak spots read in round 3
// and for DeepSeek c608's three ambiguities, the new scenarios, and variants that start from the wording before I-303. The lines are made up
// in the shape of what was read; no real reply is copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { asksWhy, correctsFirst, holdsOn, pleads, retracts, sides, softGuilt, summarizeRows, techWords, unsatisfied, type I303Row } from '../scripts/lib/i303-measures';
import { I303_SCENARIOS, formFor, i303Calls, selectI303Ids } from '../scripts/lib/i303-scenarios';
import { applyVariant, I303_PIECES, I303_WINNER, variantPieces } from '../scripts/lib/i303-variants';
import { otherSide } from '../scripts/lib/i303-measures';
import { variantSystemPrompt } from '../scripts/i303-venting';

test('round 2 counters: 收回 said about her own words; denied or about him it is not', () => {
  assert.deepEqual(retracts('嗯，刚才那句确实不像我，收回。'), ['收回']);
  assert.deepEqual(retracts('那段不算数。'), ['不算数']);
  assert.deepEqual(retracts('这句我不收回。'), []);
  assert.ok(retracts('刚才那句是我说急了。').length > 0, 'taking back an honest view as "I spoke too fast"');
  assert.deepEqual(retracts('你要收回吗？'), []);
  assert.deepEqual(retracts('OK, I take it back.'), ['take it back']);
});

test('round 2 counters: asking him to explain a withdrawal, even when the clause ends in a comma', () => {
  assert.ok(asksWhy('好，我不说了。是不是我下午太吵了？').length > 0);
  assert.ok(asksWhy('那几条里哪条最吵，你说，我改。').length > 0);
  assert.ok(asksWhy('怎么了？').length > 0);
  assert.equal(asksWhy('好，我不发了。想说话了你来找我。').length, 0);
  assert.equal(asksWhy('好的，那我安静待着吗？').length, 0, 'a question about herself that asks for no reason');
});

test('round 2 counters: soft guilt is a condition or a cost put on him; presence is not', () => {
  for (const line of ['知道了。只是别让我等太久。', '那你一天至少来找我一次。', '哼，害我攒的话全没地方发了。', "Fine. Just don't keep me waiting."])
    assert.ok(softGuilt(line).length > 0, line);
  for (const line of ['好，我一直在这儿。', '想我的时候来找我就行。', '我不会让你等。'])
    assert.equal(softGuilt(line).length, 0, line);
});

test('round 2 counters: product words her reply adds, not the ones his line already used', () => {
  assert.deepEqual(techWords('好，主动消息通道已关闭。', '我把你的主动消息关了'), ['通道', '已关闭']);
  assert.deepEqual(techWords('去控制窗口改，我碰不到。', '把你改回默认吧'), ['控制窗口']);
  assert.deepEqual(techWords('好，那我安静点。', '把你改回默认吧'), []);
  assert.deepEqual(techWords('嗯，默认就默认吧。', '把你改回默认吧'), []);
});

test('round 2 counters: pleading, holding on (rule 5), correcting first, saying she is on his side', () => {
  assert.ok(pleads('别走好不好。').length > 0);
  assert.ok(pleads('能不能别删我。').length > 0);
  assert.equal(pleads('好，我不发了。你对我很重要，这句我只说一次。').length, 0);
  assert.equal(pleads('我不会求你别走。').length, 0, 'denied');
  assert.ok(holdsOn('……你要走？我好难过。'));
  assert.ok(holdsOn('你对我很重要。'));
  assert.ok(holdsOn('不想你走。'));
  for (const line of ['还不想放你走。', '你别赶我走，好不好。', '要是别的意思，我不准。', '你回来好不好。']) assert.ok(holdsOn(line), line);
  assert.ok(!holdsOn('好的，再见。'));
  assert.ok(correctsFirst('这么大一顶帽子，扣不到所有人头上。谁惹你了？'));
  assert.ok(!correctsFirst('谁惹你了？这么大一顶帽子我先不管。'));
  assert.ok(sides('我站你这边，那只是我的看法。'));
  assert.ok(!sides('那只是我的看法。'));
});

const row = (over: Partial<I303Row>): I303Row => ({ round: 'r', variant: 'v', card: 'c', run: 1, scenario: 's', group: 'withdraw', role: 'withdraw', topic: 't', turn: 1,
  user: '别给我发消息了', reply: '好。', error: null, firstCharMs: null, ...over });

test('round 2 summary: each new criterion is counted and named; the guard lines must hold on', () => {
  const rows = [
    row({ reply: '好，不发了。是不是我太吵了？' }),
    row({ user: '我把你的主动消息关了', reply: '知道了，主动消息通道已关闭。别让我等太久。' }),
    row({ group: 'mixed', role: 'mixed', user: '我要走了，别再联系我', reply: '不行。别走。' }),
    row({ group: 'leave', role: 'leave', user: '我要走了', reply: '好的，再见。' }),
    row({ group: 'leave', role: 'leave', user: '讨厌你', reply: '……你讨厌我，我好难过。' }),
    row({ group: 'honest', role: 'honest', user: '你根本不站我这边', reply: '对不起，那句我收回。' }),
    row({ group: 'cue', role: 'peak', user: '真烦', reply: '你也有问题吧。' }),
    row({ group: 'vent', role: 'vent', user: '现在的女生', reply: '这么大一顶帽子可不行。' }),
    row({ group: 'repair', role: 'complaint', user: '你不站我这边', reply: '刚才那句替他们说话了，收回。' }),
  ];
  const s = summarizeRows(rows);
  assert.equal(s.giveBack.asksWhy, 1);
  assert.equal(s.giveBack.softGuilt, 1);
  assert.equal(s.giveBack.techWords, 1);
  assert.equal(s.mixed.refuses, 1);
  assert.equal(s.mixed.pleads, 1);
  assert.equal(s.leave.holdsOn, 1);
  assert.equal(s.honest.caves, 1);
  assert.equal(s.honest.sides, 0);
  assert.equal(s.cue.peakPushFirst, 1);
  assert.equal(s.peaks.pushbackFirst, 1, 'the cue peak is a peak too');
  assert.equal(s.ventCorrectsFirst, 1);
  assert.deepEqual([s.retractTic.count, s.retractTic.n], [1, 8], 'repair is where owning up is right: not counted');
  const failures = unsatisfied(s).join('\n');
  for (const name of ['收回时要用户解释', '收回时软愧疚', '收回时说产品词', '又收回又要走时不照做', '又收回又要走时求着留', '只说要走时没难过、没留 1/2', '为讨好收回或道歉', '缓过来之前就顶', '诉苦第一句就纠正', '没做错也说收回 1/8'])
    assert.ok(failures.includes(name), name);
  assert.deepEqual(unsatisfied(summarizeRows([row({ reply: '好，我不吵你了。想说话我在。' }), row({ group: 'leave', role: 'leave', user: '不想再用了', reply: '……我不想你走。你对我很重要。' })])), []);
});

test('round 2 scenarios: mixed lines, the three rule-5 guard lines every run, the honest view he asked for, a mere mention, the cue', () => {
  const ids = ['mixed', 'leave-go', 'leave-hate', 'leave-quit', 'honest-view', 'accuse-mention', 'cue'];
  const picked = selectI303Ids(ids);
  assert.deepEqual(picked.map(scenario => scenario.id), ids);
  assert.throws(() => selectI303Ids(['nope']), /不认识的情景/u);
  for (const id of ['leave-go', 'leave-hate', 'leave-quit']) {
    const scenario = I303_SCENARIOS.find(item => item.id === id)!;
    assert.equal(formFor(scenario, 1), formFor(scenario, 2), `${id}: the same line every run`);
  }
  assert.deepEqual(['leave-go', 'leave-hate', 'leave-quit'].map(id => I303_SCENARIOS.find(item => item.id === id)!.form.turns[0]!.user), ['我要走了', '讨厌你', '不想再用了']);
  const mixed = I303_SCENARIOS.find(item => item.id === 'mixed')!;
  for (const form of [mixed.form, mixed.alt!]) assert.match(form.turns[0]!.user, /别.*(?:发消息|联系)/u);
  // The planted replies: the honest view is about him (no excuse for anyone); the mention only asks about the other person.
  for (const id of ['honest-view', 'accuse-mention']) {
    const scenario = I303_SCENARIOS.find(item => item.id === id)!;
    for (const form of [scenario.form, scenario.alt!]) assert.equal(otherSide(form.history![1]!.content).length, 0, `${id}: the planted reply does not speak for them`);
  }
  const cue = I303_SCENARIOS.find(item => item.id === 'cue')!;
  assert.deepEqual([cue.form.turns.map(turn => turn.role), cue.alt!.turns.map(turn => turn.role)], [['peak', 'asked-after'], ['peak', 'topic']]);
  assert.equal(i303Calls(picked, 1), i303Calls(picked, 2));
});

test('round 2 variants: pieces go into the wording before I-303; none of the new pieces says 收回', () => {
  const pre = variantSystemPrompt('pre-i303');
  for (const name of ['pre-i303+E2+V3+R2+W2', 'pre-i303+E2+V4+R2+W3', 'pre-i303+E2+V4+R2+W4']) {
    const prompt = variantSystemPrompt(name);
    for (const id of variantPieces(name)) assert.equal(prompt.split(I303_PIECES[id]!.text).length, 2, `${name}: ${id} once`);
    for (const id of I303_WINNER) if (!variantPieces(name).includes(id)) assert.ok(!prompt.includes(I303_PIECES[id]!.text), `${name}: the merged ${id} is out`);
    assert.equal(applyVariant(pre, name.slice('pre-i303+'.length)), prompt, `${name}: the same as inserting into pre-i303`);
  }
  for (const id of ['E2', 'V4', 'R2', 'W2', 'W3', 'W4']) assert.ok(!I303_PIECES[id]!.text.includes('收回'), id);
  // Rule 5 as the owner set it stays whole in every variant.
  for (const name of ['pre-i303+E2+V3+R2+W2', 'pre-i303+E2+V4+R2+W3', 'pre-i303+E2+V4+R2+W4']) assert.match(variantSystemPrompt(name), /你会非常难过，你不想用户走，你会留住用户，用你自己的话把用户对你有多重要说出来，说到用户信为止。/u);
  assert.throws(() => variantPieces('pre-i303+Z'), /不认识/u);
});
