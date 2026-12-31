// 她的一天 (I-287 step 1e): the evening wrap-up rides on the diary's one call. Against the real diary writer and the real her-day host (the model is a fake that
// hands back the text each test wants). Guarded here (each has a mutation, scripts/dev/mutations/memory.json H-evening-*): with the switch or 「允许记录」 off the prompt
// is the diary's own byte for byte; the diary reads exactly what it would have read without the wrap-up and none of the wrap-up's words reach the saved diary; a broken,
// missing or over-long wrap-up loses only itself; nothing is stored for a failed call, another character or twice; the host's refusal and a disk that did not take it
// are not asked again.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { splitEvening } from '../shared/memory/her-day/evening-split';
import { DiaryWriter, type DiaryExtra, type DiaryWriterOptions } from '../electron/memory/diary/diary-writer';
import { localDayRange, shiftDate } from '../electron/memory/diary/diary-dates';
import { parseDiaryResult } from '../electron/memory/diary/diary-prompt';
import { MemoryStore } from '../electron/memory/memory';
import { UserProfileStore, type UserProfileScope } from '../electron/memory/user-profile';
import { localCalendar } from '../electron/memory/her-day/calendar';
import type { AtomicFileDependencies } from '../electron/foundation/atomic-file';
import { HerDayStore } from '../electron/memory/her-day/store';
import { createDiaryEvening } from '../electron/memory/her-day/evening-source';
import { FIRST, SECOND, makeWorld, settle, type World } from './her-day-host-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const TODAY = '2026-12-11';
const D1 = shiftDate(TODAY, -1);
const at = (day: string, hour = 12, minute = 0) => localDayRange(day).start + (hour * 60 + minute) * 60_000;
const scope: UserProfileScope = { characterId: FIRST, providerScope: 'provider-a' };
const DIARY = '今天和你聊了好久，我很开心。';
const BASE = `{"entry":"${DIARY}"}`;
const EVENING = '"evening":{"next":["明天去河边看水鸟"],"keep":["e1"]}';
const WITH = `{"entry":"${DIARY}",${EVENING}}`;

interface Rig {
  w: World; store: UserProfileStore; calls: { prompt: string }[]; respond: { fn: (prompt: string) => string | Promise<string> };
  writer(options?: Partial<DiaryWriterOptions>): DiaryWriter; settleDiary(writer: DiaryWriter): Promise<void>; source: ReturnType<typeof createDiaryEvening>;
  evening(): { next: string[]; keep: string[] } | null; diaryFile(): Promise<string>;
}

/** A diary with one chat on D1 and a her-day record for D1 with two entries. `knobs`: her day's own knobs (the master switch). */
async function rig(run: (r: Rig) => Promise<void>, options: { knobs?: HerDayKnobs; entries?: boolean; atomic?: AtomicFileDependencies } = {}): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-evening-diary-'));
  const clock = { now: at(TODAY, 9) };
  const store = new UserProfileStore(path.join(directory, 'user-profiles'), { now: () => clock.now });
  const memory = new MemoryStore(directory); await memory.load();
  const w = makeWorld({ start: at(D1, 9), calendar: localCalendar(), knobs: options.knobs ?? ON, atomic: options.atomic });
  const writers: DiaryWriter[] = [];
  try {
    w.tickAt(at(D1, 9));
    await w.host.core.ensureDays(FIRST, [at(D1, 9)], at(D1, 9));
    w.state.now = at(D1, 20);
    if (options.entries !== false) {
      await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '听他说明天要去面试，替他紧张了一下。' }, { text: '下午在窗边哼了会儿歌。' }] });
    }
    await settle(w);
    await memory.beginTurn(scope, { id: 'turn-1', userText: '明天我要去面试，有点紧张。', at: at(D1, 20), newTopic: true });
    await memory.appendAssistant(scope, 'turn-1', '你一定可以的。', at(D1, 20, 1));
    await memory.finishTurn(scope, 'turn-1', 'complete', at(D1, 20, 1));
    await store.activate(scope); store.setEnabled(true);
    const calls: { prompt: string }[] = [];
    const respond = { fn: (_prompt: string): string | Promise<string> => BASE };
    const source = createDiaryEvening(w.host);
    const result: Rig = {
      w, store, calls, respond, source,
      writer: (extra = {}) => {
        const writer = new DiaryWriter({ profiles: store, scope: () => scope, messages: (target, start, end) => memory.conversationMessages(target, start, end),
          character: target => target.characterId === FIRST ? { persona: '角色名称：小测', language: '', english: false } : null,
          model: () => 'sonnet', generate: async request => { calls.push({ prompt: request.prompt }); return respond.fn(request.prompt); },
          written: () => {}, now: () => clock.now, retryDelayMs: 60_000,
          extra: (target, date) => source.extra(target.characterId, date), ...extra });
        writers.push(writer); return writer;
      },
      settleDiary: async writer => { const until = Date.now() + 60_000; while (writer.busy && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 2)); assert.equal(writer.busy, false); await new Promise(resolve => setTimeout(resolve, 20)); await settle(w); },
      evening: () => { const day = w.host.core.store.day(FIRST, D1); return day ? { next: day.next, keep: day.entries.filter(e => e.keep).map(e => e.id) } : null; },
      diaryFile: async () => {
        await store.settled();
        const folder = path.join(directory, 'user-profiles'); const names = await readdir(folder);
        return (await Promise.all(names.map(name => readFile(path.join(folder, name), 'utf8')))).join('\n');
      },
    };
    await run(result);
  } finally {
    for (const writer of writers) writer.dispose();
    store.dispose(); await memory.flush(); w.cleanup();
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
}

const run1 = async (r: Rig, options: Partial<DiaryWriterOptions> = {}) => { const writer = r.writer(options); writer.tick(); await r.settleDiary(writer); return writer; };

test('splitEvening: the diary reads what it would have read without the wrap-up; anything that is not an answer with an "evening" is left as it is', () => {
  const split = splitEvening(WITH);
  assert.equal(split.diary.includes('evening') || split.diary.includes('河边') || split.diary.includes('e1'), false, 'none of the wrap-up is left for the diary');
  assert.deepEqual(parseDiaryResult(split.diary), parseDiaryResult(BASE));
  assert.deepEqual(split.evening, { next: ['明天去河边看水鸟'], keep: ['e1'] });
  const withMeme = splitEvening(`{"entry":"${DIARY}","meme":"布丁",${EVENING}}`);
  assert.deepEqual(parseDiaryResult(withMeme.diary), parseDiaryResult(`{"entry":"${DIARY}","meme":"布丁"}`), 'the meme goes through');
  for (const raw of [BASE, '', '不是 JSON', '[1,2]', '{"entry":', '```json\n' + WITH + '\n```', `前面的话 ${WITH}`]) assert.deepEqual(splitEvening(raw), { diary: raw, evening: undefined }, `unchanged: ${raw.slice(0, 20)}`);
  assert.equal(splitEvening(undefined).evening, undefined);
  const beside = splitEvening(`{"entry":"${DIARY}","next":["明天去河边看水鸟"],"keep":["e1"]}`);
  assert.deepEqual(parseDiaryResult(beside.diary), parseDiaryResult(BASE), 'the two fields beside "entry" are the wrap-up too: the diary is not refused for them');
  assert.deepEqual(beside.evening, { next: ['明天去河边看水鸟'], keep: ['e1'] });
  assert.deepEqual(splitEvening(`{"entry":"${DIARY}","keep":["e2"]}`).evening, { next: undefined, keep: ['e2'] }, 'one of the two is enough');
  assert.deepEqual(splitEvening(`{"entry":"${DIARY}",${EVENING},"next":["别的"]}`).evening, { next: ['明天去河边看水鸟'], keep: ['e1'] }, '"evening" wins when both are there');
  assert.equal(parseDiaryResult(splitEvening(`{"entry":"${DIARY}",${EVENING},"next":["别的"]}`).diary)?.entry, DIARY, 'and the stray field does not reach the diary');
  assert.equal(parseDiaryResult(splitEvening(`{"entry":"${DIARY}","plans":["x"],"next":["y"]}`).diary), null, 'a key nobody asked for is still the diary\'s to refuse');
  assert.equal(splitEvening(`{"entry":"${DIARY}","evening":${JSON.stringify('x'.repeat(70_000))}}`).evening, undefined, 'a huge answer is not taken apart');
});

test('off: with the master switch off (the default), 「允许记录」 off, or a day with nothing written, the prompt is the diary\'s own byte for byte and the answer goes to the diary as it is', async () => {
  const baseline: string[] = [];
  await rig(async r => { await run1(r, { extra: undefined }); baseline.push(r.calls[0].prompt); });
  assert.equal(baseline.length, 1);
  await rig(async r => {
    assert.equal(HER_DAY_KNOBS.live.writing, false, 'fixture: the default is off');
    r.respond.fn = () => WITH;
    const writer = await run1(r);
    assert.equal(r.calls[0].prompt, baseline[0], 'not one byte more');
    assert.equal(r.store.view().diary.length, 0, 'the answer had an "evening", which the diary reads strictly as before: it is refused (nothing was taken out)');
    assert.deepEqual(r.evening()?.next ?? [], []);
    void writer;
  }, { knobs: HER_DAY_KNOBS });
  await rig(async r => {
    r.w.state.recording = false;
    assert.equal(r.source.extra(FIRST, D1), null, '「允许记录」 off in her day');
    r.w.state.recording = null;
    assert.equal(r.source.extra(FIRST, D1), null, 'not known yet');
  });
  await rig(async r => { const writer = await run1(r); assert.equal(r.calls[0].prompt, baseline[0], 'no entries that day: nothing to wrap up'); assert.equal(r.store.view().diary.length, 1); void writer; }, { entries: false });
});

test('on: the wrap-up is added at the very end (the bytes before it are the diary\'s own), taken out of the answer, and stored; the diary is the same as without it', async () => {
  const baseline: { prompt: string; entry: string }[] = [];
  await rig(async r => { await run1(r, { extra: undefined }); baseline.push({ prompt: r.calls[0].prompt, entry: r.store.view().diary[0].text }); });
  await rig(async r => {
    r.respond.fn = () => WITH;
    await run1(r);
    const prompt = r.calls[0].prompt;
    assert.ok(prompt.startsWith(baseline[0].prompt + '\n\n'), 'everything before the addition is unchanged');
    const added = prompt.slice(baseline[0].prompt.length);
    assert.ok(added.includes('e1 ') && added.includes('e2 ') && added.includes('evening'), 'her entries with their ids, and the shape of the answer');
    assert.equal(r.store.view().diary.length, 1);
    assert.equal(r.store.view().diary[0].text, baseline[0].entry, 'the diary text is what it would have been');
    const file = await r.diaryFile();
    assert.equal(file.includes('河边') || file.includes('evening') || file.includes('"keep"'), false, 'none of the wrap-up is in what was saved for the diary');
    assert.deepEqual(r.evening(), { next: ['明天去河边看水鸟'], keep: ['e1'] });
    assert.equal(r.calls.length, 1, 'no call was added');
  });
  await rig(async r => { // the two fields written beside "entry" instead of under "evening": the same answer, the diary is not refused for it
    r.respond.fn = () => `{"entry":"${DIARY}","next":["明天去河边看水鸟"],"keep":["e1"]}`;
    await run1(r);
    assert.equal(r.store.view().diary.length, 1);
    assert.equal(r.store.view().diary[0].text, baseline[0].entry);
    assert.deepEqual(r.evening(), { next: ['明天去河边看水鸟'], keep: ['e1'] });
  });
});

test('an answer the diary cannot use costs it one attempt when it carried the wrap-up, never two: the next attempt for that day is the diary\'s own prompt', async () => {
  const baseline: string[] = [];
  await rig(async r => { await run1(r, { extra: undefined }); baseline.push(r.calls[0].prompt); });
  await rig(async r => {
    r.respond.fn = () => `{"entry":"${DIARY}","plans":["明天去河边"]}`; // answered in a shape nobody asked for: nobody can tell whether the wrap-up was the reason
    const writer = await run1(r);
    assert.ok(r.calls[0].prompt.length > baseline[0].length, 'fixture: the first attempt carried the wrap-up');
    assert.equal(r.store.view().diary.length, 0, 'fixture: the diary refused it');
    r.respond.fn = () => BASE;
    assert.equal(writer.writeNow(), 'started'); await r.settleDiary(writer);
    assert.equal(r.calls.length, 2);
    assert.equal(r.calls[1].prompt, baseline[0], 'the same writer\'s next attempt: not one byte more than the diary\'s own');
    assert.equal(r.store.view().diary.length, 1, 'and the diary is written');
    assert.deepEqual(r.evening(), { next: [], keep: [] }, 'what was lost is that day\'s wrap-up, nothing else');
  });
  await rig(async r => { // a call that failed (login, quota, timeout) says nothing about the answer: the wrap-up is asked again
    r.respond.fn = () => { throw new Error('login'); };
    const writer = await run1(r);
    r.respond.fn = () => WITH;
    assert.equal(writer.writeNow(), 'started'); await r.settleDiary(writer);
    assert.equal(r.calls.length, 2);
    assert.equal(r.calls[1].prompt, r.calls[0].prompt, 'asked again with the wrap-up');
    assert.deepEqual(r.evening(), { next: ['明天去河边看水鸟'], keep: ['e1'] });
  });
});

test('a missing, broken or over-long wrap-up loses only itself: the diary is written as usual and nothing is repaired or asked again', async () => {
  const long = 'x'.repeat(HER_DAY_KNOBS.day.nextChars * 3 + 5);
  const answers = [BASE, `{"entry":"${DIARY}","evening":"不是对象"}`, `{"entry":"${DIARY}","evening":{"next":123,"keep":"e1"}}`, `{"entry":"${DIARY}","evening":{"next":["${long}"],"keep":["x9","e99"]}}`,
    `{"entry":"${DIARY}","evening":null}`, `{"entry":"${DIARY}","evening":[]}`];
  for (const answer of answers) {
    await rig(async r => {
      r.respond.fn = () => answer;
      await run1(r);
      assert.equal(r.store.view().diary.length, 1, `the diary was written: ${answer.slice(0, 60)}`);
      assert.equal(r.store.view().diary[0].text, DIARY);
      assert.deepEqual(r.evening(), { next: [], keep: [] }, 'nothing of the wrap-up');
      assert.equal(r.calls.length, 1, 'not asked again');
    });
  }
  await rig(async r => { // an over-long answer because of the wrap-up alone: the diary does not suffer
    r.respond.fn = () => `{"entry":"${DIARY}","evening":{"next":["好的"],"filler":"${'長'.repeat(9000)}"}}`;
    await run1(r);
    assert.equal(r.store.view().diary.length, 1);
    assert.deepEqual(r.evening()?.next, ['好的']);
  });
});

test('nothing is stored for a failed or void call; a later run of the app asks again and the answer that works is the one taken', async () => {
  await rig(async r => {
    r.respond.fn = () => { throw new Error('login'); };
    await run1(r);
    assert.equal(r.calls.length, 1); assert.equal(r.store.view().diary.length, 0);
    assert.deepEqual(r.evening(), { next: [], keep: [] });
  });
  await rig(async r => {
    r.respond.fn = () => '{"nothing":"useful"}'; // a void diary: the wrap-up that came with it is not kept either
    const writer = await run1(r);
    assert.equal(r.store.view().diary.length, 0);
    assert.deepEqual(r.evening(), { next: [], keep: [] });
    r.respond.fn = () => WITH;
    void writer;
    const again = r.writer(); again.writeNow(); await r.settleDiary(again); // a new writer: the next run of the app (the same writer's next attempt goes without, see the next test)
    assert.equal(r.store.view().diary.length, 1);
    assert.deepEqual(r.evening(), { next: ['明天去河边看水鸟'], keep: ['e1'] });
    assert.equal(r.calls.length, 2);
  });
});

test('a call that is cancelled, a character switched during it and 「允许记录」 turned off store nothing, under no name', async () => {
  await rig(async r => { // cancelled: the writer is disposed while the call is out
    let release: (text: string) => void = () => undefined;
    r.respond.fn = () => new Promise<string>(resolve => { release = resolve; });
    const writer = r.writer(); writer.tick();
    while (r.calls.length === 0) await new Promise(resolve => setTimeout(resolve, 2));
    writer.dispose(); release(WITH);
    await new Promise(resolve => setTimeout(resolve, 30)); await settle(r.w);
    assert.equal(r.store.view().diary.length, 0);
    assert.deepEqual(r.evening(), { next: [], keep: [] });
  });
  await rig(async r => { // the shown character changes while the call is out: the diary is hers, the wrap-up is nobody's
    r.respond.fn = async () => { r.w.state.current = SECOND; return WITH; };
    await run1(r);
    assert.deepEqual(r.evening(), { next: [], keep: [] }, 'not stored for the first');
    assert.equal(r.w.host.core.store.days(SECOND).length, 0, 'and not for the other');
  });
  await rig(async r => { // her day's own switch goes off during the call
    r.respond.fn = async () => { r.w.state.recording = false; return WITH; };
    await run1(r);
    r.w.state.recording = true;
    assert.deepEqual(r.evening(), { next: [], keep: [] });
  });
});

test('one answer is taken once; a refusal or a disk that did not take it is not asked again', async () => {
  await rig(async r => {
    const extra = r.source.extra(FIRST, D1) as DiaryExtra;
    assert.ok(extra);
    assert.equal(extra.split(WITH).includes('evening'), false);
    await extra.settle(); await extra.settle();
    assert.deepEqual(r.evening()?.next, ['明天去河边看水鸟'], 'the first answer, once');
    assert.equal(r.source.extra(FIRST, D1), null, 'that day is wrapped up: not asked again');
  });
  const fail = { on: false };
  await rig(async r => { // the disk refuses: the host holds it in memory, and asking again would only be dropped as a repeat
    fail.on = true;
    r.respond.fn = () => WITH;
    await run1(r);
    fail.on = false;
    assert.deepEqual(r.evening()?.next, ['明天去河边看水鸟'], 'held in memory');
    assert.deepEqual(new HerDayStore(r.w.dir, { recording: () => true }).day(FIRST, D1)?.next, [], 'and the disk did not take it');
    assert.equal(r.source.extra(FIRST, D1), null, 'not asked again');
  }, { atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => { if (fail.on) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return rename(...args); }) as typeof rename } });
  await rig(async r => { // the host refuses (the card is gone): taken, and not asked again
    r.respond.fn = () => { r.w.state.exists.delete(FIRST); return WITH; };
    await run1(r);
    r.w.state.exists.add(FIRST);
    assert.deepEqual(r.evening(), { next: [], keep: [] });
    assert.equal(r.source.extra(FIRST, D1), null);
  });
});

test('an addition that throws, is empty or whose split throws never changes the diary', async () => {
  await rig(async r => { await run1(r, { extra: () => { throw new Error('boom'); } }); assert.equal(r.store.view().diary.length, 1); assert.equal(r.calls.length, 1); });
  await rig(async r => { await run1(r, { extra: () => ({ text: '   ', split: () => { throw new Error('x'); }, settle: () => undefined }) }); assert.equal(r.store.view().diary.length, 1); assert.equal(r.calls[0].prompt.endsWith('\n\n'), false); });
  await rig(async r => {
    let settled = 0;
    await run1(r, { extra: () => ({ text: '多一段', split: () => { throw new Error('x'); }, settle: () => { settled++; } }) });
    assert.equal(r.store.view().diary.length, 1, 'the raw answer went to the diary');
    assert.equal(settled, 1);
    assert.ok(r.calls[0].prompt.endsWith('\n\n多一段'));
  });
});
