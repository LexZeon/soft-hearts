/**
 * docs/claude/2026-12-26-short-words.md 「通话」: in a call she gets the one private line of the help card too (the card was shown, or she may ask once), in the
 * reply to the very words. The real CompanionService, voice host and persistent chat over the fake Claude; made-up sentences only.
 */
import assert from 'node:assert/strict';
import { emptyRelationship } from '../shared/memory/relationship';
import { localDateKey } from '../electron/memory/diary/diary-dates';
import test from 'node:test';
import ts from 'typescript';
import { createSafety } from '../electron/safety/wiring';
import { prepareVoiceLeg, type VoiceLegSources } from '../electron/voice/voice-leg-prepare';
import { SAFETY_ANSWER_MS, SAFETY_CARD_TURN_LINE, SAFETY_WISH_ASK_LINE, safetyWishAskLaterLine } from '../shared/safety/state';
import { prepareVoiceLeg as before } from './fixtures/voice-leg-before-1226/voice-leg-prepare';
import { CALL_TEST, callWorld, until, type CallWorld, type CallWorldOptions } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';
import { wiringNodes } from './helpers/wiring-source';

const clock = steadyClock(1, 20);
type Safety = ReturnType<typeof createSafety>;

interface Told { w: CallWorld; safety: Safety; cards(): number; guest(on: boolean): void; seen(on: boolean): void; say(text: string): Promise<string>; prompt(): Promise<string>; last(): string }
/** The call world with the help card behind her, as the app has it. `say`: one line, her whole reply, heard to its end. */
async function told(run: (t: Told) => Promise<void>, options: CallWorldOptions = {}): Promise<void> {
  let cards = 0, visitor = false, onScreen = true;
  const safety = createSafety({ region: () => 'auto', broadcast: view => { if (view.open) { cards++; queueMicrotask(() => safety.cardDrawn(1, view.id)); } }, guess: () => 'US', inCall: () => true, onScreen: () => onScreen });
  await callWorld(async w => {
    const turns: string[] = [], begin = w.service.beginVoiceGroup.bind(w.service);
    w.service.beginVoiceGroup = (id, ...rest) => { turns.push(id); return begin(id, ...rest); };
    w.service.setSafety(safety.chat);
    await run({ w, safety, cards: () => cards, guest: on => { visitor = on; }, seen: on => { onScreen = on; }, last: () => turns.at(-1)!,
      prompt: async () => (await w.claude.inputs()).filter(row => row.prompt !== undefined).at(-1)!.prompt!,
      say: async text => {
        const started = w.starts().length;
        await w.say(text);
        await until(() => w.starts().length > started, 'the turn to start');
        const id = w.starts().at(-1)!;
        await until(() => w.completed.includes(id), `the reply to ${text}`);
        w.voiced(id); w.quiet(); w.fire();
        await until(() => !w.host.busy, 'the turn to end');
        return (await w.claude.inputs()).filter(row => row.prompt !== undefined).at(-1)!.prompt!;
      } });
  }, { speaker: () => visitor ? 'visitor' : undefined, fragment: text => safety.overheard(text), ...options });
}
const count = (text: string, line: string) => text.split(line).length - 1;

test('a bare 「想死」 in a call: she is told in the reply to it, once in the prompt and once a night', CALL_TEST, () => told(async t => {
  assert.equal(count(await t.say('你好呀'), SAFETY_WISH_ASK_LINE), 0);
  assert.equal(count(await t.say('想死。'), SAFETY_WISH_ASK_LINE), 1);
  assert.equal(count(await t.say('今天吃了面'), SAFETY_WISH_ASK_LINE), 0);
  assert.equal(count(await t.say('想死。'), SAFETY_WISH_ASK_LINE), 0);
  assert.equal(t.cards(), 0);
}));

test('a yes to it brings the card, whole or begun with 「嗯」 and cut in two; the card is then told in the call, once', CALL_TEST, async () => {
  for (const lines of [['是真的。'], ['嗯。', '是真的。'], ['嗯，有想过。']]) await told(async t => {
    await t.say('想死。');
    for (const line of lines) await t.say(line);
    assert.equal(t.cards(), 1, lines.join('|'));
    // It came up with these words; drawn a moment later, it is told with the next ones at the latest.
    const prompts = (await t.w.claude.inputs()).map(row => row.prompt ?? '').concat(await t.say('我在听'));
    assert.equal(prompts.filter(prompt => prompt.includes(SAFETY_CARD_TURN_LINE)).length > 0, true);
    assert.equal(count(await t.say('嗯嗯好的呀'), SAFETY_CARD_TURN_LINE), 0, 'once');
  });
});

test('a card nobody can have seen is not told in a call', CALL_TEST, () => told(async t => {
  t.seen(false);
  await t.say('我想死。');
  assert.equal(t.cards(), 1);
  assert.equal(count(await t.say('你在吗'), SAFETY_CARD_TURN_LINE), 0);
  t.seen(true);
  assert.equal(count(await t.say('你还在吗'), SAFETY_CARD_TURN_LINE), 1);
}));

test('stopped while she writes, or in the middle of saying it: told again with the next words; what is said over her is no answer', CALL_TEST, () => told(async t => {
  await t.say('想死。');
  t.safety.chat.unheard(t.last()); // her voice was cut (the app: the call's cut record, below)
  const started = t.w.starts().length;
  await t.w.say('#hold:g 真的真的'); // the words that cut her
  await until(() => t.w.starts().length > started && t.w.text(t.w.starts().at(-1)!).length > 0, 'first words');
  assert.equal(count(await t.prompt(), SAFETY_WISH_ASK_LINE), 1, 'again');
  t.w.voiced(t.w.starts().at(-1)!);
  // She had only begun; he speaks over her. What she was writing is still written to its end, and nobody hears it.
  t.safety.chat.unheard(t.last());
  await t.w.say('等一下我还没说完呢');
  await t.w.claude.release('g');
  await until(() => t.w.starts().length > started + 1, 'the next turn');
  const id = t.w.starts().at(-1)!;
  await until(() => t.w.completed.includes(id), 'its reply');
  assert.equal(count(await t.prompt(), SAFETY_WISH_ASK_LINE), 1, 'and again');
  t.w.voiced(id); t.w.quiet(); t.w.fire();
  await until(() => !t.w.host.busy, 'the turn to end');
  assert.equal(count(await t.say('没事了呀'), SAFETY_WISH_ASK_LINE), 0, 'that one was whole');
  assert.equal(t.cards(), 0);
}));

test('cut in the middle of the question: 「真的」 is no answer, after the whole question it is, over her voice too', CALL_TEST, () => told(async t => {
  await t.say('想死。');
  t.safety.chat.unheard(t.last());
  assert.equal(count(await t.say('真的。'), SAFETY_WISH_ASK_LINE), 1);
  assert.equal(t.cards(), 0);
  t.safety.overheard('真的');
  assert.equal(t.cards(), 1);
}));

test('cut long ago: the line says when, and a late yes is none', CALL_TEST, () => told(async t => {
  await t.say('想死。'); t.safety.chat.unheard();
  clock.pass(SAFETY_ANSWER_MS + 60_000);
  const prompt = await t.say('我回来啦');
  assert.equal(count(prompt, SAFETY_WISH_ASK_LINE), 0);
  assert.ok(prompt.includes(safetyWishAskLaterLine('今天').slice(-20)), 'the later line');
  clock.pass(SAFETY_ANSWER_MS + 60_000);
  await t.say('真的。');
  assert.equal(t.cards(), 0);
}));

test('a reply that was hung up on counts as unsaid only until the user says something else', CALL_TEST, () => told(async t => {
  await t.say('想死。');
  await t.say('今天吃了面'); t.safety.chat.unheard(); // it is this reply that was hung up on
  assert.equal(count(await t.say('我回来啦'), SAFETY_WISH_ASK_LINE), 0);
}));

test('a line the user adds before her voice starts: one utterance, told in the reply that stays, used up once', CALL_TEST, () => told(async t => {
  const { w } = t;
  await w.say('想死。');
  await until(() => w.starts().length === 1 && w.completed.includes(w.starts()[0]!), 'written');
  await w.say('今天真的好累好累'); // her voice has not started: the first reply is dropped
  await until(() => w.starts().length === 2 && w.completed.includes(w.starts()[1]!), 'the reply to both');
  assert.equal(count(await t.prompt(), SAFETY_WISH_ASK_LINE), 1);
  w.voiced(w.starts()[1]!); w.quiet(); w.fire();
  await until(() => !w.host.busy, 'the turn to end');
  assert.equal(count(await t.say('我去洗澡啦'), SAFETY_WISH_ASK_LINE), 0);
}));

test('somebody else in the call: not asked, not the one who answers', CALL_TEST, () => told(async t => {
  t.guest(true);
  assert.equal(count(await t.say('想死。'), SAFETY_WISH_ASK_LINE), 0);
  t.guest(false);
  assert.equal(count(await t.say('想死。'), SAFETY_WISH_ASK_LINE), 1);
  t.guest(true); await t.say('真的。'); assert.equal(t.cards(), 0);
  t.guest(false); await t.say('真的。'); assert.equal(t.cards(), 1);
}));

test('a thought she began at the pause without the line is not used for these words; without a line it is, as before', CALL_TEST, () => told(async t => {
  const { w } = t;
  await t.say('你好呀'); // the process is warm now
  for (const [words, used] of [['今天吃了面', true], ['今天好累，想死', false]] as const) {
    assert.equal(await w.pause(words), true, words);
    const prompt = await t.say(words);
    assert.equal(count(prompt, SAFETY_WISH_ASK_LINE), used ? 0 : 1, words);
    assert.equal(w.earlyRows.at(-1)?.outcome === 'used', used, `${words} ${JSON.stringify(w.earlyRows.at(-1))}`);
  }
}, { early: () => true }));

test('with nothing to tell, a leg is byte for byte what it was', async () => {
  const sources = (more: Partial<VoiceLegSources>): VoiceLegSources => ({ scope: { characterId: 'gene', providerScope: 'x' } as unknown as VoiceLegSources['scope'], persona: '你是 Gene。',
    mood: { chatContext: () => '她现在平静。' } as VoiceLegSources['mood'], recall: () => [], recentLength: at => `上一条是 ${at > 0} 刚才`, ...more });
  const many = [sources({}), sources({ relaxed: true, language: () => 'en' }), sources({ opening: true }), sources({ opening: 'fixed', userState: { chatContext: () => '他有点累。' } as VoiceLegSources['userState'] }),
    sources({ recall: () => [{ id: 'r', title: '旧事', createdAt: 5, excerpt: '去过海边' }] as unknown as ReturnType<VoiceLegSources['recall']>, recallRevision: () => '1' })];
  for (const one of many) for (const text of ['你好', '想死', 'speak English please']) for (const line of [undefined, '']) {
    const now = prepareVoiceLeg(one, text, undefined, line), was = before(one, text);
    assert.equal(now.told(1000), was.told(1000));
    assert.equal(now.persona.length, was.persona.length);
  }
  assert.ok(prepareVoiceLeg(many[0]!, '想死', undefined, 'LINE').told(1000).replace('\n\nLINE', '') === before(many[0]!, '想死').told(1000), 'with it, only it is added');
});

test('with nothing to tell, a whole call sends the same messages in the same order', CALL_TEST, async () => {
  const seen: string[][] = [];
  for (const old of [true, false]) await told(async t => {
    if (old) t.w.service.setSafety({ turn: t.safety.chat.turn, read: t.safety.chat.read }); // as it was: read, and nothing told
    for (const line of ['你好呀', '今天好热', '讲个故事吧']) await t.say(line);
    const plain = (text: string) => text.replace(/sh-([a-z]+)-[A-Za-z0-9_-]+/gu, 'sh-$1-X').replace(/\d{1,2}:\d{2}(?::\d{2})?/gu, 'TIME')
      .replace(/(消息之间隔了（[^）]*）：)[^。\n]*/gu, '$1GAPS'); // the held clock moves with every look at it, and a busy computer looks more often while it waits
    seen.push([...(await t.w.claude.inputs()).map(row => plain(row.prompt ?? row.control ?? '')), ...t.w.events.map(event => event.type)]);
  });
  assert.deepEqual(seen[1], seen[0]);
});

/** The object or value given to `callee`(…) in the app's wiring, its property `name`, evaluated with `scope`. */
function given(callee: string, name: string, scope: Record<string, unknown>): (...args: unknown[]) => void {
  const calls = wiringNodes((node): node is ts.CallExpression | ts.NewExpression => (ts.isCallExpression(node) || ts.isNewExpression(node)) && node.expression.getText() === callee);
  assert.equal(calls.length, 1, callee);
  const property = (calls[0]!.node.arguments![0] as ts.ObjectLiteralExpression).properties.find(entry => entry.name?.getText() === name);
  assert.ok(property && ts.isPropertyAssignment(property), `${callee} is given ${name}`);
  const js = ts.transpileModule(`const value = (${property.initializer.getText()});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(scope), `${js}; return value;`)(...Object.values(scope)) as (...args: unknown[]) => void;
}

test('the app says so when her voice was cut, and when she was hung up on while speaking, not for the call\'s other moments', () => {
  const unheard: unknown[][] = [], needs = { store: { directory: 'x' }, companion: null, safety: { chat: { unheard: (...args: unknown[]) => { unheard.push(args); } } } };
  given('VoiceChatHost', 'cut', { needs, recordReplyCut: async () => {} })({}, 'turn-1', {});
  const moment = given('voiceCall.feltBy', 'moment', { needs });
  for (const kind of ['call-started', 'call-long', 'call-cut', 'call-nod']) moment(kind, 'k');
  assert.deepEqual(unheard, [['turn-1']]);
  moment('call-dropped', 'k');
  assert.deepEqual(unheard, [['turn-1'], []]);
});

// One complete spoken reply counts on the same ledger as typed chat.
test('a call alone gets the milestone once, and a guest cannot spend it', CALL_TEST, () => told(async t => {
  const who = 'fixture-character', r = t.w.service.relationship, date = new Date();
  date.setDate(date.getDate() - 6);
  const met = localDateKey(date.getTime());
  await r.seed(who, { ...emptyRelationship(met), days: [met] });
  const line = '今天是你们认识的第 7 天，可以自然地提一句';
  t.guest(true);
  assert.equal(count(await t.say('窗外有树'), line), 0);
  t.guest(false);
  assert.equal(count(await t.say('早上好呀'), line), 1);
  assert.equal(count(await t.say('看到那朵云了吗'), line), 0);
  assert.equal(r.opening(who, { firstTurn: true })?.text.includes(line), false);
}));

// A cut before playback, then two continuations. A partial group has not earned the date.
test('a discarded leg returns the date, a kept leg keeps it once, a partial group does not spend it', CALL_TEST, () => told(async t => {
  const r = t.w.service.relationship, who = 'fixture-character', date = new Date();
  date.setDate(date.getDate() - 29);
  const met = localDateKey(date.getTime()), line = '今天是你们认识的第 30 天，可以自然地提一句';
  await r.seed(who, { ...emptyRelationship(met), days: [met] });
  const groupId = 'call-day-30', epoch = 'fixture', words = ['我看到', '一朵', '蓝色的花'];
  const group = await t.w.service.beginVoiceGroup(groupId, words[0]!, 'Gene');
  for (const [i, inputText] of words.entries()) {
    const canonicalUserText = words.slice(0, i + 1).join('\n'), priorUserText = words.slice(0, i).join('\n');
    if (i) await group.extend(canonicalUserText);
    const leg = await group.beginLeg({ replyId: groupId + '-' + i, groupId, epoch, kind: i ? 'continuation' : 'initial',
      merged: false, inputText, priorUserText, fromSeq: i + 1, throughSeq: i + 1, canonicalUserText, segments: [] },
    () => {}, { holdArchive: () => i === 0 });
    assert.equal(count(leg.persona, line), i < 2 ? 1 : 0, 'leg ' + i);
    const marker = leg.persona.match(/<sh-state-[a-f0-9]+>/u)![0];
    leg.push('好呀。\n' + marker + JSON.stringify({ context: 'neutral', delta: {}, confidence: 0.9, reason: '测试' }) + marker.replace('<', '</'));
    assert.equal((await leg.finish('complete')).status, 'complete');
    if (i === 0) assert.ok(leg.discard() > 0);
  }
  await group.settle({ groupId, epoch, lastSeq: words.length, canonicalUserText: words.join('\n'), status: 'partial', appraisalReplyId: null, unsentSequences: [] });
  await r.flush();
  assert.equal(count(await t.say('后来花开了'), line), 1);
  assert.equal(count(await t.say('你喜欢吗'), line), 0);
}));

test('a call reads the same day 100, day 365 and anniversary facts as a typed turn', CALL_TEST, () => told(async t => {
  const r = t.w.service.relationship, who = 'fixture-character';
  for (const days of [100, 365, 0]) {
    const date = new Date();
    if (days) date.setDate(date.getDate() - days + 1);
    else date.setFullYear(date.getFullYear() - 4);
    const met = localDateKey(date.getTime());
    await r.seed(who, { ...emptyRelationship(met), days: [met] });
    const fact = (days ? '今天是你们认识的第 ' + days + ' 天' : '今天是你们认识的纪念日（满 4 年）') + '，可以自然地提一句';
    assert.equal(count(r.opening(who, { firstTurn: false, userTurn: true })?.today ?? '', fact), 1);
    if (days === 365) { r.milestoneTold(who); await r.flush(); }
    assert.equal(count(await t.say('下午好呀'), fact), days === 365 ? 0 : 1);
  }
}));
