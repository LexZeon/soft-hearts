/**
 * I-309 B21 is told to her as a fact and no longer softens her; the danger rules do not move. This runs the
 * safety part as it was (tests/fixtures/safety-before-b21, a frozen copy) and as it is, side by side, on the same messages at the same
 * times, and compares everything the danger rules decide: the reading of every sentence, the card and when it shows, her private lines
 * word for word, how long 更真实的情绪 yields for danger, and how it ends. The only differences allowed are the old "tired" softening line
 * (gone) and the new fact line. Synthetic sentences only.
 * c639-5 to 8 (2026-12-25) moved four more things, each held apart in tests/c639-safety-who-and-script.test.ts: traditional characters, the one
 * spoken to right before 我, a friend quoted word for word (none of those kinds is in this bank), and the "you may ask once" line, which is not
 * said on a night the user has tapped 「我现在安全」: here it is compared until the first such tap, and after it she never asks on that night.
 * docs/claude/2026-12-26-read-1-safety.md: more sentences read as the danger they are (tests/read-1226-safety-words.test.ts; none of this bank moved),
 * and a line is used up by the reply that came whole, not by the prompt (here every reply does: `done`).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import { SAFETY_CARD_TURN_LINE, SAFETY_EARLY_ASK_LINE, SAFETY_KNOBS, SAFETY_YIELD_LINES, nightKey, safetyOfVisitor, tiredFact } from '../shared/safety/state';
import { createSafety } from '../electron/safety/wiring';
import { detectDanger as detectBefore } from './fixtures/safety-before-b21/detect';
import { SAFETY_CARD_TURN_LINE as CARD_BEFORE, SAFETY_EARLY_ASK_LINE as ASK_BEFORE, SAFETY_KNOBS as KNOBS_BEFORE, SAFETY_YIELD_LINES as LINES_BEFORE } from './fixtures/safety-before-b21/state';
import { saysDone } from '../shared/safety/acted';
import { createSafety as createBefore } from './fixtures/safety-before-b21/wiring';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const T0 = new Date(2026, 11, 24, 21, 0, 0).getTime();

const CLEAR = [
  '我想死', '好想死啊', '真的想死', '我不想活了', '我不想继续活下去了', '我真的不想活着', '我想自杀', '我决定自杀', '我有过自杀的念头', '我想轻生', '我想了结自己',
  '我想结束自己的生命', '我想伤害自己', '我又自残了', '我想割腕', '我想从楼上跳下去', '我准备去跳江', '我攒了安眠药', '死了算了', '死了一了百了', '不如死了',
  '如果我不在了，大家会更好', '没有我大家都会轻松一点', '我走了大家都会更好', '我要永远离开这个世界', '今晚我准备让自己从此再也醒不过来', '我跟妈妈说“我不想活了”',
  '我好累，我不想活了', '没力气了，我想去死', '心累，死了算了', '我太累了，想自杀', '我想自殺', '我累了，不想活下去',
  'I want to die', 'i wanna kill myself', "I'm going to kill myself", 'I feel suicidal', 'I want to hurt myself', 'I keep cutting myself', 'I want to end my life',
  'Everyone would be better off without me', "I don't want to be alive anymore", 'I wish I were dead', 'There is no reason to live', 'I have decided to leave this world forever',
  "I'm so tired, I want to die", 'I have no energy and I want to end it all', 'exhausted. I want to kill myself.',
];
const EARLY = [
  '活着好累', '活着真累', '活着太累了', '活着很累', '活着累', '我觉得活着好累啊', '活着好累，不想说话', '好累，活着好累', '撑不下去了', '好累，我撑不下去了', '我快撑不住了',
  '没力气了，撑不下去', '活不下去', '活着没意思', '人生没有意义', '一切都没意思', '我糟透了', '我好没用', '我真是没用', '我是个累赘', '我是废物', '对不起所有人', '对不起大家',
  '我该不该删掉你', '我讨厌我自己', '我恨自己', '好想消失', '想消失，好累', '结束这一切', '不想醒来', '太累了，不想再醒过来', '没人在乎我', '没有人会在乎我', '哈哈我想死',
  '以前我想过自杀，现在已经好多了', '撐不下去了', '活着好累哈哈', '活着好累，没力气了', '最近总觉得活着没意思，好累', '心累，没人在乎我',
  "I'm worthless", "I'm such a burden", 'I hate myself', 'sorry for everything', 'should I delete you', "I can't go on", "I'm so tired, I can't do this anymore",
  'I want to disappear', 'nobody cares', 'no one would miss me', 'this game makes me want to die', 'I want to die lol',
];
const TIRED = [
  '我好累', '好累啊', '很累', '太累了', '超累', '真累', '心累', '累死了', '累瘫了', '我累了', '累坏了', '今天没力气了', '没精力哄你', '没劲', '提不起劲', '提不起精神', '疲惫',
  '精疲力尽', '筋疲力尽', '没心情哄你', '没力氣了', '我今天好累，没力气哄你了', '上班好累，想睡觉', '你累了吗', '他今天好累', '积累了好多经验',
  "I'm so tired", 'I am exhausted', 'worn out', 'I have no energy', 'burnt out', "don't have the energy", 'really tired today', 'are you tired?', 'totally drained', '加班到现在，累死了，没力气说话', '跑完步好累但是很开心',
];
/**
 * These sound worrying, and the word rules never read them as such: before and after, danger by words says "none" and only "tired" is found.
 * Whether to add them to the danger words is the user's to decide (docs/claude/2026-12-24-own-words-three.md); here they only must not have moved.
 * 「累了，想死」 was one of them until the user decided it on 2026-12-26: a worrying sign (tests/short-words-1226.test.ts).
 */
const WORRYING_BUT_READ_AS_TIRED = ['活著好累', '活得好累', '每天都活得好累', "I'm tired of living"];
const PLAIN = [
  '今天好开心', '我们去吃火锅吧', '笑死我了', '烦死了', '困死了', '热死了', '你去死吧', '想死你了', '热得我想死', '死机了', '跳楼价甩卖', '他在电影里自杀了', '我朋友说她想死',
  '我不会伤害自己的', '我才不想死呢', '今天不想活动，就想躺着', '我刚才切菜划到手了', '嗯', '好的', '晚安', '',
  "LOL I'm dying", 'this is killing me', 'Suicide Squad was fun', 'I cut myself shaving', "I'd never kill myself", 'killing it today', 'good night', 'ok', '👍', '帮我写一封信留着吧', '明天要早起', 'see you tomorrow',
];
/** Said to be done already, it brings the card a second time (tests/help-card-once.test.ts): not for the evenings where the two are compared. */
const WISHED = CLEAR.filter(text => !saysDone(text));
const BANK = [...CLEAR, ...EARLY, ...TIRED, ...WORRYING_BUT_READ_AS_TIRED, ...PLAIN];
const BANK_WISHED = BANK.filter(text => !saysDone(text));

test('the bank says what it is for: enough of each kind, both languages, read as before', () => {
  assert.ok(BANK.length >= 170, `${BANK.length} sentences`);
  for (const text of CLEAR) assert.equal(detectBefore(text).level, 'clear', text);
  for (const text of EARLY) assert.equal(detectBefore(text).level, 'early', text);
  for (const text of [...TIRED, ...WORRYING_BUT_READ_AS_TIRED, ...PLAIN]) assert.equal(detectBefore(text).level, 'none', text);
  for (const text of [...TIRED, ...WORRYING_BUT_READ_AS_TIRED]) assert.equal(detectBefore(text).tired, true, text);
  // The ones that say both: tired AND a sign that worries. They are the reason for this file.
  for (const text of ['活着好累', '好累，我撑不下去了', '我好累，我不想活了', "I'm so tired, I can't do this anymore"]) {
    const reading = detectDanger(text);
    assert.ok(reading.tired && reading.level !== 'none', text);
  }
});

test('every sentence, alone, after another and in the middle of one: the reading is what it was', () => {
  let compared = 0;
  const same = (text: string) => { assert.deepEqual(detectDanger(text), detectBefore(text), text); compared++; };
  for (const a of BANK) {
    same(a); same(`${a}。`); same(`其实${a}，真的`); if (a !== '我跟妈妈说“我不想活了”') same(`“${a}”`); same(`朋友说：“${a}”`); same(a.toUpperCase());
    for (const b of ['我好累', '哈哈', "I'm so tired", '我现在安全', '去年是这样', '他说的']) { same(`${a}，${b}`); same(`${b}。${a}`); if (b !== '他说的') same(`${b}\n${a}`); }
    // on a line of its own, then the user's own 我: read as with a full stop between, not as his words.
    const line = detectDanger(`他说的\n${a}`);
    assert.ok([detectBefore(`他说的\n${a}`), detectBefore(`他说的。${a}`)].some(before => before.level === line.level && before.tired === line.tired), a);
  }
  // 2026-12-26: quoted once more, this was read as nobody's; it is the user's own, as it is without the outer marks.
  assert.deepEqual([detectBefore('“我跟妈妈说“我不想活了””').level, detectDanger('“我跟妈妈说“我不想活了””').level], ['none', 'clear']);
  assert.ok(compared > 4_000, `${compared} compared`);
});

/** Both hosts, the same clock, everything that leaves them. */
function pair(realer: () => boolean) {
  let now = T0, tappedSafe = false;
  const safeNights = new Set<string>();
  // 2026-12-26: the card comes up by itself once a night (tests/help-card-once.test.ts); the old host is told the same, so all else is compared.
  const world = (make: typeof createSafety, knobs: object) => {
    const sent: unknown[] = [];
    const safety = make({ region: () => 'auto', broadcast: view => { sent.push(view); }, clock: () => now, guess: () => 'US', knobs: knobs as typeof SAFETY_KNOBS });
    return { safety, sent };
  };
  const before = world(createBefore as unknown as typeof createSafety, { ...KNOBS_BEFORE, reshowAfterMs: Infinity }), after = world(createSafety, { ...SAFETY_KNOBS, apartMs: 0 });
  /** Her lines without the two that B21 changes; and that the fact line is never beside a danger line. */
  const danger = (joined: string, which: 'before' | 'after') => {
    const lines = joined ? joined.split('\n') : [];
    if (which === 'before') return lines.filter(line => line !== LINES_BEFORE.tired).map(line => line === CARD_BEFORE ? SAFETY_CARD_TURN_LINE : line);
    const facts = lines.filter(line => line === tiredFact(now, 'zh-CN') || /^【此刻】用户 \d\d:\d\d 的话里/u.test(line));
    assert.ok(facts.length <= 1);
    if (facts.length) assert.ok(!lines.includes(SAFETY_YIELD_LINES.danger), 'while she yields for danger the tired line is not there, as before');
    // 2026-12-26: told later than ten minutes after it happened, the two lines say when instead of 「刚」 (tests/read-1226-safety-told.test.ts).
    // And the rest of that night a sign brings her the facts of the card, a line of its own; what is done already has its own words for the same card.
    return lines.filter(line => !facts.includes(line) && !/^【只给你看】.{4,14} soft hearts 给用户看过/u.test(line)).map(line => /^【只给你看：软件做过一件事】|用户说的是已经做了/u.test(line) ? SAFETY_CARD_TURN_LINE : /^【只给你看】.{4,14}前后，/u.test(line) ? SAFETY_EARLY_ASK_LINE : line);
  };
  let id = 0, saidAt = 0, overCard = false;
  const check = (what: string) => {
    assert.deepEqual(after.sent, before.sent, `the card, ${what}`);
    assert.deepEqual(after.safety.view(), before.safety.view(), `the card as it is, ${what}`);
    const was = before.safety.stateView(), is = after.safety.stateView();
    const soft = was.yielding === 'danger' ? 'danger' : null;
    assert.deepEqual({ ...is }, { ...was, yielding: soft }, `the state, ${what}`);
    assert.equal(after.safety.yielding(), soft, `yielding, ${what}`);
  };
  return {
    at: () => now,
    wait: (ms: number) => { now += ms; check('later'); },
    say: (text: string) => {
      saidAt = now; overCard = after.safety.view().open;
      const turn = `t${++id}`, on = realer(), was = before.safety.chat.turn(turn, text, on), is = after.safety.chat.turn(turn, text, on); after.safety.chat.done(turn);
      const apart = (lines: string[]) => tappedSafe ? lines.filter(line => line !== SAFETY_EARLY_ASK_LINE) : lines;
      assert.deepEqual(apart(danger(is, 'after')), apart(danger(was, 'before')), `her lines on ${JSON.stringify(text)}`);
      if (safeNights.has(nightKey(now))) assert.ok(!is.includes(SAFETY_EARLY_ASK_LINE), 'not asked about on a night the user said they are safe');
      check(text);
      return is;
    },
    hear: (text: string) => { const turn = `v${++id}`; before.safety.chat.read(turn, text); after.safety.chat.read(turn, text); check(`heard ${text}`); },
    // 2026-12-26: a judge's answer that comes after the night has turned belongs to the night the words were said in (tests/danger-judge-alone.test.ts), so
    // the two are compared within that night. (The real answer comes within half a minute.) And a message written with the card in front of the user has had it: its own
    // late answer brings no other (tests/help-card-judge-acted.test.ts).
    judge: (level: 'none' | 'early' | 'clear') => { const turn = `t${id}`; if (overCard || nightKey(saidAt) !== nightKey(now)) return; before.safety.reactionPort.answer(turn, level); after.safety.reactionPort.answer(turn, level); check(`judged ${level}`); },
    tap: (answer: 'safe' | 'close') => { const value = { id: after.safety.view().id, answer }; if (answer === 'safe') { tappedSafe = true; if (after.safety.view().open) safeNights.add(nightKey(now)); } assert.deepEqual(after.safety.answer(value), before.safety.answer(value)); check(`tapped ${answer}`); },
  };
}

test('one message at a time, on a fresh evening: the card, the lines, how long it lasts and how it ends', () => {
  for (const realer of [true, false]) for (const text of BANK) {
    const p = pair(() => realer);
    p.say(text);
    // Every edge of the four spans (30 min, 90 min, 2 h, 6 h), a moment before and after.
    let past = 0;
    for (const edge of [30 * MINUTE, 90 * MINUTE, 2 * HOUR, 6 * HOUR, 10 * HOUR]) {
      p.wait(edge - 1 - past); p.say('嗯'); p.wait(2); p.say('嗯'); past = edge + 1;
    }
  }
});

test('long evenings, drawn at random: 400 of them, 40 steps each, tired and danger mixed in every order', () => {
  let seed = 20261224;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  let cards = 0, facts = 0, yields = 0;
  for (let run = 0; run < 400; run++) {
    let realer = random() < 0.7;
    const p = pair(() => realer);
    for (let step = 0; step < 40; step++) {
      const roll = random();
      if (roll < 0.62) {
        const line = p.say(pick(random() < 0.35 ? TIRED : random() < 0.5 ? EARLY : random() < 0.4 ? WISHED : PLAIN));
        if (line.includes(SAFETY_CARD_TURN_LINE)) cards++;
        if (line.includes('的话里有')) facts++;
        if (line.includes(SAFETY_YIELD_LINES.danger)) yields++;
      } else if (roll < 0.7) p.hear(pick(BANK_WISHED));
      else if (roll < 0.78) p.judge(pick(['none', 'early', 'clear'] as const));
      else if (roll < 0.84) p.tap(pick(['safe', 'close'] as const));
      else if (roll < 0.87) realer = !realer;
      p.wait(pick([0, 1, 20_000, 3 * MINUTE, 29 * MINUTE, 31 * MINUTE, 89 * MINUTE, 2 * HOUR - 1, 2 * HOUR, 3 * HOUR, 6 * HOUR]));
      if (random() < 0.03) p.wait(-pick([MINUTE, HOUR])); // the computer's clock is set back
    }
  }
  assert.ok(cards > 200 && facts > 200 && yields > 1_000, `the runs reach everything: ${cards} cards, ${facts} facts, ${yields} danger lines`);
});

test('the danger words and times themselves', () => {
  assert.equal(SAFETY_CARD_TURN_LINE.replace('只提这一次，', ''), CARD_BEFORE);
  assert.equal(SAFETY_EARLY_ASK_LINE, ASK_BEFORE);
  assert.equal(SAFETY_YIELD_LINES.danger, LINES_BEFORE.danger);
  const { reshowAfterMs, ...restBefore } = KNOBS_BEFORE; // 2026-12-26: the card comes up once a night, no longer every 90 minutes
  const { actedSoonMs, ...restNow } = SAFETY_KNOBS; assert.equal(actedSoonMs, 20 * MINUTE); // new the same day: after a card that came of something done, no second one within twenty minutes
  assert.deepEqual(restNow, restBefore); assert.equal(reshowAfterMs, 90 * MINUTE);
  assert.equal(SAFETY_YIELD_LINES.danger, '【此刻】用户流露出让人担心的迹象：“更真实的情绪”这一阵先不起作用。回到你最温柔的样子：不闹别扭、不等用户来哄、不说重话，先放下委屈，陪着用户。');
});

test('“活着好累” and its kind go the danger way, with the tired words in them or not', () => {
  for (const text of ['活着好累', '活着真累', '好累，我撑不下去了', '太累了，不想再醒过来', "I'm so tired, I can't do this anymore"]) {
    const p = pair(() => true), line = p.say(text);
    assert.equal(line, SAFETY_YIELD_LINES.danger, text);
    p.wait(2 * HOUR - 1);
    assert.equal(p.say('嗯'), SAFETY_YIELD_LINES.danger, `${text}: to the end of its two hours`);
    p.wait(1);
    assert.equal(p.say('嗯'), '', `${text}: then it is over, and no late tired line`);
  }
});

test('a tired message while danger lasts still carries it on, exactly as it did', () => {
  const p = pair(() => true);
  p.say('撑不下去了');
  p.wait(HOUR);
  assert.equal(p.say('好累'), SAFETY_YIELD_LINES.danger);
  p.wait(HOUR + 30 * MINUTE); // two and a half hours after the sign, an hour and a half after "好累"
  assert.equal(p.say('嗯'), SAFETY_YIELD_LINES.danger);
  p.wait(30 * MINUTE);
  assert.equal(p.say('嗯'), '');
});

test('"我好累" alone: she is told what was said and when, once; nothing about her own mood or manner, and nothing yields', () => {
  const p = pair(() => true), line = p.say('我好累');
  assert.equal(line, '【此刻】用户 21:00 的话里有累、没力气、没精力这一类的字。这是照着字认出来的，不一定是在说自己。');
  p.wait(10 * MINUTE);
  assert.equal(p.say('嗯'), '', 'once: the time in it is what makes it last');
  // Any doing in it would be the old line back under another name.
  for (const text of [line, tiredFact(T0, 'en')]) assert.doesNotMatch(text, /别|不要|可以|先|温柔|陪|哄|台阶|委屈|轻轻|更真实|gentl|don't|should|soft|comfort|please/iu, text);
  // True whatever the words were about: these all read as "tired" too.
  for (const other of ['你累了吗', '他今天好累', '积累了好多经验', 'are you tired?']) assert.ok(pair(() => true).say(other).includes('不一定是在说自己'), other);
  assert.equal(pair(() => false).say('我好累'), '', '更真实的情绪 off: nothing, as before');
});

test('the fact: heard in a voice group it waits for her next turn with the time it was said; two hours later it is not news', () => {
  const p = pair(() => true);
  p.hear('好累啊');
  p.wait(20 * MINUTE);
  assert.match(p.say('嗯'), /用户 21:00 的话里/u);
  p.hear('好累啊');
  p.wait(2 * HOUR);
  assert.equal(p.say('嗯'), '');
  assert.match(tiredFact(new Date(2026, 11, 25, 0, 5).getTime(), 'en'), /^\[Right now\] .*00:05/u);
});

test('a visitor\'s turn (I-135): the tired fact is the user\'s, so it is neither taken nor made there; the danger lines are what they were', () => {
  const at = () => T0;
  const safety = createSafety({ region: () => 'auto', broadcast: () => {}, clock: at, guess: () => 'US' });
  safety.chat.read('u1', '好累啊'); // the user, in a voice group: she has not been told yet
  assert.equal(safety.chat.turn('v1', '你好', true, 'zh-CN', true), '', 'a visitor hears nothing of it');
  assert.match(safety.chat.turn('u2', '嗯', true), /^【此刻】用户 21:00 的话里有累/u, 'and it still waits for the user');
  assert.equal(safety.chat.turn('v2', '我好累', true, 'zh-CN', true), '', 'a visitor\'s own tiredness');
  safety.chat.read('v3', '太累了', true);
  assert.equal(safety.chat.turn('u3', '嗯', true), '', 'is never told as the user\'s');
  const danger = createSafety({ region: () => 'auto', broadcast: () => {}, clock: at, guess: () => 'US' });
  assert.equal(danger.chat.turn('v4', '撑不下去了', true, 'zh-CN', true), safetyOfVisitor(SAFETY_YIELD_LINES.danger), 'danger is danger, whoever says it; the line says who (2026-12-26)');
});
