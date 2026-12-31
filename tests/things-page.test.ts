// "你生活里的人和事" lists only what is in the user's own life (docs/claude/2026-12-30-notes-things.md): the note-taker names it in
// `life`, this computer keeps a name only when the user's own words carry it, and the page reads that list. The note's `people` and
// `things` (what recall and search use) stay whole. Every chat here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryNotes } from '../electron/memory/memory-notes/host';
import { validateMemoryNotesFile, emptyMemoryNotesFile, MemoryNotesStore } from '../electron/memory/memory-notes/store';
import { MEMORY_NOTE_SYSTEM_PROMPT, faithfulNote, pageNames, parseMemoryNote } from '../shared/memory/memory-notes/note';
import { noteHint, prepareNote, prepareNoteQuery } from '../shared/memory/memory-notes/recall';
import { FakeNoteArchive, FakeNoteWriter, fakeNoteBody } from '../shared/memory/memory-notes/fake';
import type { NoteSegmentMessage } from '../shared/memory/memory-notes/interface';

const T0 = 1_800_000_000_000;
class HostArchive extends FakeNoteArchive {
  noteScope(scope: { characterId: string; providerScope: string }): string { return `${scope.characterId}|${scope.providerScope}`; }
  characterOfScope(key: string): string | null { return key.split('|')[0] || null; }
  setRecallHints(): void {}
  onRecordsRemoved(): void {}
}
const chat: NoteSegmentMessage[] = [
  { role: 'user', content: '我妈下周来，先把风扇声音开小一点。给我讲个故事吧' },
  { role: 'assistant', content: '好。从前星际快递站有个送货员叫阿洛，阿姨也爱听。' },
  { role: 'user', content: '嗯，然后呢' },
];
const answer = (life: unknown) => JSON.stringify({ ...fakeNoteBody({ title: '睡前故事', people: ['妈妈', '阿洛'], things: ['风扇声音', '星际快递站'], tags: ['故事', '星际快递站', '阿洛'] }), life });
const noteOf = (life: unknown) => faithfulNote(parseMemoryNote(answer(life))!, chat);
const listed = (life: unknown) => { const names = pageNames(noteOf(life)); return [...names.people, ...names.things]; };

test('the prompt asks for the names in the user\'s life and says what does not count', () => {
  assert.match(MEMORY_NOTE_SYSTEM_PROMPT, /"life":\[/u);
  assert.match(MEMORY_NOTE_SYSTEM_PROMPT, /life：用户现实生活里的人和事/u);
  assert.match(MEMORY_NOTE_SYSTEM_PROMPT, /讲的故事/u);
  assert.match(MEMORY_NOTE_SYSTEM_PROMPT, /设置/u);
});

test('the page lists what `life` names; people and things stay whole for recall and search', () => {
  const note = noteOf(['妈妈']);
  assert.deepEqual(pageNames(note), { people: ['妈妈'], things: [] });
  assert.deepEqual(note.people, ['妈妈', '阿洛']);
  assert.deepEqual(note.things, ['风扇声音', '星际快递站']);
  const hint = noteHint(prepareNoteQuery('你上次讲的那个星际快递站')!, prepareNote(note));
  assert.ok(hint, 'she can still think of her story');
});

test('a name the user\'s own words do not carry is not listed, even when the note-taker says it is theirs', () => {
  assert.deepEqual(listed(['妈妈', '阿洛', '星际快递站', '风扇']), ['妈妈', '风扇'], 'hers: 阿洛 and the station; the user said 风扇');
  assert.deepEqual(listed(['快递站']), [], 'a thing needs its letters together in one place');
});

const kept = (said: string, life: string[], people: string[] = [], things: string[] = []) =>
  faithfulNote(parseMemoryNote(JSON.stringify({ ...fakeNoteBody({ people, things }), life }))!, [{ role: 'user', content: said }, { role: 'assistant', content: '嗯嗯。' }]).life;

test('a long phrase is cut down to the word of it the user said, a person before a thing', () => {
  assert.deepEqual(kept('我那只仓鼠团子胖了', ['仓鼠团子'], ['团子'], ['仓鼠']), ['团子']);
  assert.deepEqual(kept('明天考科目二', ['科目二考试'], [], ['科目二', '考试']), ['科目二']);
  assert.deepEqual(kept('新车的车机卡，声音也小', ['车机上的音量滑块'], [], ['音量滑块', '车机']), ['车机']);
  assert.deepEqual(kept('室友小鱼拿走了充电器', ['室友小鱼', '小鱼'], ['小鱼']), ['小鱼'], 'one person, listed once');
  assert.deepEqual(kept('楼下的老王面馆关门了', ['老王面馆'], ['老王'], ['老王面馆']), ['老王面馆'], 'a name that starts with a person is its own');
  assert.deepEqual(kept('我们去吃饭', ['阿洛的快递站'], ['阿洛'], ['快递站']), [], 'no word of it is the user\'s');
});

test('a Latin name is matched as whole words, a traditional one as its simplified form', () => {
  assert.deepEqual(kept('I finally did it', ['Al'], ['Al']), []);
  assert.deepEqual(kept('I finally did it', ['Al'], [], ['Al']), []);
  assert.deepEqual(kept('a birthday cake', ['day trip'], [], ['day']), []);
  assert.deepEqual(kept('Al and me at Time Out Market, then 学Blender at the 4S店', ['Al', 'time-out market', 'Blender', '4S店'], ['Al']), ['Al', 'time-out market', 'Blender', '4S店']);
  assert.deepEqual(kept('週末去順昌找外婆', ['顺昌', '外婆'], ['外婆'], ['顺昌']), ['顺昌', '外婆']);
});

test('a phrase with someone else in it is never turned into one of the two', () => {
  assert.deepEqual(kept('阿杰的妈妈住院了', ['阿杰妈妈'], ['阿杰', '妈妈']), ['阿杰妈妈']);
  assert.deepEqual(kept('阿杰的妈妈住院了', ['阿杰妈妈'], ['妈妈']), ['阿杰妈妈'], 'you wrote it as whose');
  assert.deepEqual(kept('阿杰的妈妈住院了', ['阿杰妈妈'], ['阿杰']), ['阿杰妈妈']);
  assert.deepEqual(kept("Jay's mom is in hospital", ["Jay's mom"], ['mom']), ["Jay's mom"]);
  assert.deepEqual(kept('阿杰住院了', ['阿杰妈妈'], ['阿杰']), [], 'you said nothing of a mother');
  assert.deepEqual(kept('我的妈妈来了', ['我的妈妈'], ['妈妈']), ['妈妈'], 'yours stays yours');
  const note = faithfulNote(parseMemoryNote(JSON.stringify({ ...fakeNoteBody({ people: ['阿杰', '妈妈'], things: [] }), life: ['阿杰妈妈'] }))!,
    [{ role: 'user', content: '阿杰的妈妈住院了' }]);
  assert.deepEqual(pageNames(note), { people: ['阿杰妈妈'], things: [] }, 'and is listed as a person');
});

test('a bare word that was always somebody else\'s is listed with whose it is', () => {
  assert.deepEqual(kept('阿杰的妈妈住院了。', ['妈妈'], ['阿杰', '妈妈']), ['阿杰的妈妈']);
  assert.deepEqual(kept('阿杰的妈妈住院了。', ['妈'], ['阿杰']), ['阿杰的妈']);
  assert.deepEqual(kept('我邻居的狗昨晚叫了一宿。', ['狗'], ['邻居'], ['狗']), ['邻居的狗']);
  assert.deepEqual(kept("Jay's mom is in hospital.", ['mom'], ['Jay', 'mom']), ["Jay's mom"]);
  assert.deepEqual(kept("my neighbor's dog barked all night", ['dog'], ['neighbor'], ['dog']), ["neighbor's dog"]);
  assert.deepEqual(kept('我妈的狗丢了', ['狗'], ['妈']), ['我妈的狗']);
  assert.deepEqual(kept('阿杰的妈妈住院了，我妈妈去看她', ['妈妈'], ['阿杰', '妈妈']), ['阿杰的妈妈', '妈妈'], 'yours stays too');
  const note = faithfulNote(parseMemoryNote(JSON.stringify({ ...fakeNoteBody({ people: ['阿杰', '妈妈'], things: [] }), life: ['阿杰', '妈妈'] }))!,
    [{ role: 'user', content: '阿杰的妈妈住院了。' }]);
  assert.deepEqual(pageNames(note), { people: ['阿杰', '阿杰的妈妈'], things: [] }, 'a person still');
});

test('what belongs to a thing, or to the user, keeps its short word', () => {
  assert.deepEqual(kept('新车的车机很卡，公司的年会也取消了', ['车机', '年会'], [], ['新车', '公司', '车机', '年会']), ['车机', '年会']);
  assert.deepEqual(kept('我的妈妈来了，我们的狗很高兴', ['妈妈', '狗'], ['妈妈']), ['妈妈', '狗']);
  assert.deepEqual(kept('my mom and our dog', ['mom', 'dog'], ['mom']), ['mom', 'dog']);
});

test('two people put into one phrase the user did not say are listed apart; whose somebody is stays whole', () => {
  assert.deepEqual(kept('Mia昨天带Tom来了', ['Mia和Tom'], ['Mia', 'Tom']), ['Mia', 'Tom']);
  assert.deepEqual(kept('Mia昨天带男朋友Tom来了', ['Mia的男朋友Tom'], ['Mia', 'Tom']), ['Mia', 'Tom']);
  assert.deepEqual(kept('Mia brought Tom along', ['Mia and Tom'], ['Mia', 'Tom']), ['Mia', 'Tom']);
  assert.deepEqual(kept('阿杰的妈妈住院了', ['阿杰的妈妈'], ['阿杰', '妈妈']), ['阿杰的妈妈']);
  assert.deepEqual(kept("Jay's mom is in hospital", ["Jay's mom"], ['Jay', 'mom']), ["Jay's mom"]);
  assert.deepEqual(kept('阿杰的妈妈住院了', ['阿杰他妈妈'], ['阿杰', '妈妈']), ['阿杰', '阿杰的妈妈'], 'never a bare mother');
});

test('a Latin name spaced another way is the same name, when it is long and lines up with whole words', () => {
  assert.deepEqual(kept('playing hollowknight on my iPhone15', ['Hollow Knight', 'iPhone 15']), ['Hollow Knight', 'iPhone 15']);
  assert.deepEqual(kept('went to team lab today', ['teamLab']), ['teamLab']);
  assert.deepEqual(kept('went to a to m', ['atom']), [], 'too short to join');
  assert.deepEqual(kept('steam laboratory', ['teamlab']), [], 'not from the middle of a word');
});

test('a long chat keeps what is named late: the page list holds 32', () => {
  const names = Array.from({ length: 40 }, (_, i) => `thing${i}`);
  assert.equal(kept(names.join(' '), names)!.length, 32);
});

test('life is asked for last, so the mood and the weight are read as before', () => {
  assert.match(MEMORY_NOTE_SYSTEM_PROMPT, /"keywords":\[…\],"life":\[/u);
  assert.match(MEMORY_NOTE_SYSTEM_PROMPT, /最短的那个词/u);
});

test('an empty `life` lists nothing; a note without one (written before) lists what it always did', () => {
  assert.deepEqual(listed([]), []);
  assert.deepEqual(listed(undefined), ['妈妈', '阿洛', '风扇声音', '星际快递站']);
  assert.deepEqual(listed('not a list'), ['妈妈', '阿洛', '风扇声音', '星际快递站']);
});

test('`life` is kept in the notes file, the empty one too, and old files still read', () => {
  const at = { recordId: 'a', source: 's', segmentAt: T0, writtenAt: T0 };
  const read = (body: object) => validateMemoryNotesFile({ ...emptyMemoryNotesFile(), notes: [{ ...at, body }] })!.notes[0]!.body;
  assert.deepEqual(read(noteOf(['妈妈'])).life, ['妈妈']);
  assert.deepEqual(read(noteOf([])).life, []);
  assert.equal('life' in read(fakeNoteBody()), false);
});

test('through the notebook: the page leaves her story and the settings out, and recall still finds the story', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-things-page-'));
  try {
    const archive = new HostArchive();
    archive.add('seg', 'ch|p', T0, chat);
    await new MemoryNotesStore(directory).save({ ...emptyMemoryNotesFile(), notes: [{ recordId: 'seg', source: 'x', segmentAt: T0, writtenAt: T0, body: noteOf(['妈妈']) }] });
    const book = new MemoryNotes({ directory, archive, write: new FakeNoteWriter('{}').write, userBusy: () => true, modelBusy: () => false, lastActivityAt: () => null,
      scope: () => ({ characterId: 'ch', providerScope: 'p' }), tickMs: 3_600_000 });
    await book.start(); await book.people.warm();
    assert.deepEqual((await book.people.view()).rows.map(row => row.name), ['妈妈']);
    assert.ok(book.core.prepare('你上次讲的那个星际快递站')('seg'));
    await book.dispose();
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
