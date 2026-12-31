// I-111 撒娇称呼: a name said fondly still finds its memories (notes and keywords), and a line that only calls or clings is not looked up by
// meaning. Made-up names and lines only (tests/helpers/fond-corpus.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SemanticRecall } from '../electron/memory/memory-semantic/recall';
import { VectorStore } from '../electron/memory/memory-semantic/vectors';
import { MemoryNotesCore } from '../electron/memory/memory-notes/core';
import { fondForms, onlyCalling, saidFondly } from '../shared/memory/fond-names';
import { KeywordIndex } from '../shared/memory/memory-keywords/keyword-index';
import { noteHint, notePeople, prepareNote, prepareNoteQuery } from '../shared/memory/memory-notes/recall';
import { ABOUT, CALLS, UNWANTED, WANT } from './helpers/fond-corpus';

const body = (people: string[], things: string[] = []) => ({ title: '一段聊天', summary: '', people, things, mood: '', plans: [], tags: ['聊天记录'] });
const byNote = (name: string, said: string) => !!noteHint(prepareNoteQuery(said)!, prepareNote(body([name])));
const byKeyword = (name: string, said: string) => {
  const index = new KeywordIndex();
  index.set('a', 'chat', 0, [{ term: name, kind: 'person', weight: 0.9, aliases: [] }]);
  return index.match([said], 0).length > 0;
};

for (const [label, finds] of [['notes', byNote], ['keywords', byKeyword]] as const) {
  test(`${label}: a fond form of a name finds it`, () => {
    const missed = WANT.filter(([name, said]) => !finds(name, said)).map(pair => pair.join(':'));
    // Not found, and known: "小圆" is an ordinary word first, and "X子" ("豆子" "橘子") is a thing, not a fond way to say a name.
    assert.deepEqual(missed, ['小橘:橘子酱今天好黏人', '豆豆:豆子去哪了', '圆圆:小圆最近瘦了']);
  });
  test(`${label}: an ordinary word of the same shape does not`, () => {
    // "毛毛雨" holds the name "毛毛" as written: that was found before fond forms too.
    assert.deepEqual(UNWANTED.filter(([name, said]) => finds(name, said)).map(pair => pair.join(':')), ['毛毛:外面下毛毛雨']);
  });
}

test('a fond form that is another person\'s own name means that one', () => {
  const notes = [body(['团子']), body(['团团'])];
  const people = notePeople(notes), query = prepareNoteQuery('团团今天好吗')!;
  assert.equal(noteHint(query, prepareNote(notes[0]), undefined, null, people), null);
  assert.ok(noteHint(query, prepareNote(notes[1]), undefined, null, people));
  const index = new KeywordIndex();
  index.set('a', 'chat', 0, [{ term: '团子', kind: 'person', weight: 0.9, aliases: [] }]);
  index.set('b', 'chat', 0, [{ term: '团团', kind: 'person', weight: 0.9, aliases: [] }]);
  assert.deepEqual(index.match(['团团今天好吗'], 0).map(found => found.noteId), ['b']);
});

test('only people are called fondly: a thing keeps to its own word', () => {
  assert.equal(noteHint(prepareNoteQuery('包包丢了')!, prepareNote(body([], ['包子']))), null);
});

test('kin, roles and surnames are not doubled', () => {
  assert.deepEqual(fondForms('妈妈'), []);
  assert.deepEqual(fondForms('李老师'), []);
  assert.ok(!fondForms('张伟').includes('张张'));
  assert.ok(fondForms('张伟').includes('伟伟'));
  assert.equal(saidFondly('小强', '这次的大小/强度都没改'), false, 'two words on either side of a mark are not one');
  assert.equal(saidFondly('团子', '团～团～'), true);
});

test('a way to speak of someone, a surname and a piece of another word are no fond name', () => {
  const wrong: [string, string][] = [['对象', '对对对就是这样'], ['亲人', '亲亲'], ['别人', '别别别'], ['太太', '太子来了'], ['教练', '练练手'],
    ['小王', '王子和公主'], ['小李', '买了点李子'], ['小孙', '我孙子'], ['小橘', '买了两斤橘子'], ['小房', '在看房子'], ['包包', '吃了个包子'], ['老张', '老老实实上班'],
    ['小芒果', '买了两斤芒果'], ['陌生人', '画了个小人'], ['林美', '小美人来啦'], ['红蔷薇', '送了一束蔷薇'],
    ['ann', 'thaaank you'], ['sam', 'sameee'], ['brian', 'my brain is fried'], ['angel', 'a new angle']];
  assert.deepEqual(wrong.filter(([name, said]) => saidFondly(name, said)), []);
  assert.equal(saidFondly('老张', '小张来了'), true);
  assert.equal(saidFondly('ann', 'annnn!'), true);
  assert.equal(onlyCalling('你的爱好呢'), false);
});

test('a line that only calls or clings is told apart from one that is about something', () => {
  assert.deepEqual(CALLS.filter(line => !onlyCalling(line)), []);
  assert.deepEqual(ABOUT.filter(line => onlyCalling(line)), []);
  assert.deepEqual(['😭', '🤗🤗', '❤️', '晚安🥰', '🍜', '🍜🍜', '想你🌧️'].map(line => onlyCalling(line)), [true, true, true, true, false, false, false], 'a face calls, a thing is about something');
});

test('her own names, plain or fond, do not make a call about something', () => {
  assert.equal(onlyCalling('菲菲好可爱呀'), false);
  assert.equal(onlyCalling('菲菲好可爱呀', ['菲菲']), true);
  assert.equal(onlyCalling('小菲～抱抱', ['菲菲']), true);
  assert.equal(onlyCalling('菲菲，我明天考试', ['菲菲']), false);
});

// Recall by meaning itself: every text is given the same vector, so anything that is looked up is found.
test('recall by meaning stays out of a line that only calls, and is as before for any other', async () => {
  const asked: string[] = [];
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-fond-'));
  try {
    const segments = [{ id: 'a', scope: 'now', ended: true, source: '1', lastAt: 1 }];
    const archive = { noteSegments: () => segments, noteSegment: () => ({ info: segments[0], messages: [{ role: 'user', content: '抱抱我嘛，想你了，你今天好可爱' }] }) };
    const recall = new SemanticRecall({ store: new VectorStore(directory, 'test'), archive: archive as never, active: () => true, busy: () => false,
      embed: async texts => { asked.push(...texts); return texts.map(() => Float32Array.of(1, 0)); },
      current: () => ({ characterId: 'girl', scope: 'now' }), herNames: () => ['菲菲'], random: () => 0 });
    await recall.tick();
    for (const call of ['宝贝～', '菲菲好可爱呀', 'love you～']) {
      asked.length = 0;
      await recall.prefetch(call);
      assert.equal(recall.scores(call).size, 0, call);
      assert.deepEqual(asked, [], `${call}: not even computed`);
    }
    await recall.prefetch('我明天要考试了');
    assert.deepEqual([...recall.scores('我明天要考试了').keys()], ['a']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('a doubled word at its first half and a set phrase are no fond name; calling twice still is', () => {
  const wrong: [string, string][] = [['小安', '安安静静地坐着'], ['小欢', '欢欢喜喜过年'], ['小强', '强强联合'], ['小欣', '欣欣向荣'], ['小津', '吃得津津有味']];
  assert.deepEqual(wrong.filter(([name, said]) => saidFondly(name, said)), []);
  // A name with an ordinary doubled word right behind it is how one talks about somebody.
  for (const said of ['团团乖乖睡', '团团天天掉毛', '团团刚刚吃完', '团团偷偷跑出去了', '团团哈哈大笑']) assert.equal(saidFondly('团子', said), true, said);
  assert.equal(saidFondly('团子', '团团团团'), true);
  assert.equal(saidFondly('小强', '强强，吃饭了'), true);
});

// A vector made before her name was known (renamed, or another character) must not answer for a line that now only calls her.
test('a four-character reduplication the dictionary does not hold is still no name', () => {
  const wrong: [string, string][] = [['小三', '三三两两地走'], ['小家', '家家户户都亮着灯'], ['小满', '盘子装得满满当当'], ['小稀', '稀稀拉拉几个人'], ['小兴', '兴兴头头地去了'], ['小唯', '唯唯诺诺的'],
    ['小风', '风风雨雨这些年'], ['小年', '年年岁岁'], ['小层', '层层叠叠的云'], ['小星', '星星点点的灯'], ['小坑', '路上坑坑洼洼'], ['小湿', '衣服湿湿漉漉'], ['小咋', '咋咋呼呼的'], ['小冷', '冷冷热热的']];
  assert.deepEqual(wrong.filter(([name, said]) => saidFondly(name, said)), []);
  assert.equal(saidFondly('团子', '团团慢慢悠悠地走过来'), true, 'the name in front of such a word is still the name');
});

test('recall by meaning: a kept query does not get past the only-calling rule', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-fond-'));
  try {
    const segments = [{ id: 'a', scope: 'now', ended: true, source: '1', lastAt: 1 }];
    const archive = { noteSegments: () => segments, noteSegment: () => ({ info: segments[0], messages: [{ role: 'user', content: '昨天去看了海' }] }) };
    let names: string[] = [];
    const recall = new SemanticRecall({ store: new VectorStore(directory, 'test'), archive: archive as never, active: () => true, busy: () => false,
      embed: async texts => texts.map(() => Float32Array.of(1, 0)), current: () => ({ characterId: 'girl', scope: 'now' }), herNames: () => names, random: () => 0 });
    await recall.tick();
    await recall.prefetch('菲菲好可爱呀');
    assert.equal(recall.scores('菲菲好可爱呀').size, 1, 'with no name known it is an ordinary line');
    names = ['菲菲'];
    assert.equal(recall.scores('菲菲好可爱呀').size, 0);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

// The notebook is one file for every character: whose names and whose common tags count is the asked record's own.
test('another character\'s person name does not claim this character\'s fond name', () => {
  const segments = [{ id: 'mine', scope: 'one', ended: true, source: 's', lastAt: 1000 }, { id: 'theirs', scope: 'two', ended: true, source: 's', lastAt: 1000 }];
  const notes = [['theirs', ['团团']], ['mine', ['团子']]].map(([recordId, people]) => ({ recordId: recordId as string, source: 's', segmentAt: 1000, writtenAt: 1000, body: body(people as string[]) }));
  const core = new MemoryNotesCore({
    archive: { noteSegments: () => segments, noteSegment: (id: string) => ({ info: segments.find(item => item.id === id)!, messages: [] }), setRecallHints() {}, onRecordsRemoved() {} } as never,
    write: async () => '', save: async () => {}, userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null, currentScope: () => 'one',
  });
  core.load({ version: 1, notes, deleted: [], parked: [], failed: [], calls: { day: '', count: 0 } } as never);
  assert.ok(core.prepare('团团今天又胖了')('mine'));
});

// What tells them apart is whether the two doubled characters are one reduplicated word, not which words may follow a name.
test('a fond name beside a doubled word is the name; the doubled half of a reduplicated word is not', () => {
  const said: [string, string][] = [
    ['团子', '团团开开心心地跑过来'], ['团子', '团团高高兴兴地来了'], ['团子', '团团蹦蹦跳跳的'], ['团子', '团团安安静静地趴着'], ['团子', '团团舒舒服服躺着'],
    ['团子', '团团看看这个'], ['团子', '团团尝尝这块蛋糕'], ['团子', '团团摇摇尾巴'], ['团子', '团团汪汪叫'], ['团子', '团团天天掉毛'],
    ['团子', '看看团团'], ['团子', '抱抱团团'], ['团子', '摸摸团团的头'], ['团子', '乖乖团团过来'], ['团子', '开开心心团团'], ['团子', '！！团团'],
    ['小安', '安安看看窗外'], ['小安', '安安开开心心的'], ['小花', '花花开开心心地玩'], ['小花', '抱抱花花'], ['豆芽', '豆豆蹦蹦跳跳'],
  ];
  for (const [name, line] of said) assert.equal(saidFondly(name, line), true, `${name} <- ${line}`);
  const not: [string, string][] = [
    ['小安', '我只想安安静静待着'], ['小安', '安安稳稳睡一觉'], ['小安', '平平安安就好'], ['小静', '安安静静看书'], ['小心', '开开心心过周末'],
    ['阿开', '开开心心出门'], ['团子', '团团圆圆过个年'], ['小乐', '乐乐呵呵的老人'], ['小花', '花花绿绿的裙子'], ['小红', '红红火火过日子'],
    ['小红', '红红绿绿的灯'], ['小干', '干干净净的房间'], ['小蹦', '蹦蹦跳跳上楼'], ['小摸', '偷偷摸摸的样子'], ['小马', '马马虎虎还行'],
    ['小来', '人来人往来来往往'], ['小打', '打打闹闹一下午'], ['小笑', '说说笑笑走回家'], ['小严', '关得严严实实'], ['小朦', '朦朦胧胧看不清'],
    ['团子', '陀螺团团转'], ['小团', '一团团的云'],
  ];
  for (const [name, line] of not) assert.equal(saidFondly(name, line), false, `${name} <- ${line}`);
});
