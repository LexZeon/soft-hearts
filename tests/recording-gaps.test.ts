// What was said while 「允许记录」 was off is not written down afterwards (docs/claude/2026-12-25-behind-gap.md): her diary, her look-backs, 「她眼中的你」 and
// the thing that moved her most read the chat memory, which keeps those words. Real stores and writers in a temporary folder; made-up characters and words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DiaryWriter } from '../electron/memory/diary/diary-writer';
import { localDayRange, shiftDate } from '../electron/memory/diary/diary-dates';
import { createHerNote } from '../electron/memory/her-note/wiring';
import { MemoryStore } from '../electron/memory/memory';
import { createMovingMemory } from '../electron/memory/moving-memory/wiring';
import { createPeriodReviewWriter, createReviewStore } from '../electron/memory/period-review/wiring';
import { eraseRecorded, keptUnreadRegistry } from '../electron/memory/privacy-wiring';
import { MAX_STRETCHES, NO_OFF_TIMES, offBegan, offEnded, offSeen, onRanges, RECORDING_GAPS_FILE, RecordingGaps, wasOff } from '../electron/memory/recording-gaps';
import { UserProfileStore, type UserProfileScope } from '../electron/memory/user-profile';

const scope: UserProfileScope = { characterId: 'card-one', providerScope: 'claude:default' }, other: UserProfileScope = { characterId: 'card-two', providerScope: 'claude:default' };
const HOUR = 3_600_000, MIN = 60_000, DAY = 24 * HOUR;
const at = (day: string, hour = 12, minute = 0) => localDayRange(day).start + hour * HOUR + minute * MIN;
const MON = '2026-11-02', TUE = shiftDate(MON, 1), WED = shiftDate(MON, 2), NEXT_MON = shiftDate(MON, 7);

/** One run of the app over a folder: the archive, the profile store and the writers as the wiring makes them. */
class Run {
  readonly profiles: UserProfileStore; readonly memory: MemoryStore;
  readonly asked: string[] = []; readonly timers: (() => void)[] = [];
  answer = '{"keep":true}';
  onAsk: () => void = () => {};
  readonly note; readonly moving; readonly diary; readonly review;
  private turn = 0;
  constructor(readonly root: string, readonly clock: { now: number }, private readonly run: number) {
    const dir = path.join(root, 'user-profiles'), now = () => clock.now, profiles = this.profiles = new UserProfileStore(dir, { now });
    const memory = this.memory = new MemoryStore(root);
    memory.onTurnBegun(() => profiles.noteUserTurn());
    const messages = (target: UserProfileScope, start: number, end: number) => memory.conversationMessages(target, start, end);
    const character = () => ({ persona: 'P', english: false }), model = () => 'sonnet', ask = async (prompt: string, text: string) => { this.asked.push(prompt); this.onAsk(); return text; };
    this.note = createHerNote(dir, { enabled: () => true, profiles, scope: () => scope, messages, character, model, lastChatAt: () => null, now, minNewMessages: 1, ask: input => ask(input.prompt, '你累的时候话会变短。') });
    this.moving = createMovingMemory(dir, { enabled: () => true, profiles, scope: () => scope, messages, character, model, now, ask: input => ask(input.prompt, this.answer),
      timers: { set: callback => { this.timers.push(callback); return 0; }, clear: () => {} } });
    this.diary = new DiaryWriter({ profiles, scope: () => scope, messages, character: () => ({ persona: 'P', language: '', english: false }), model, now, written: () => {},
      herLife: (_scope, start, end) => `她自己过了 ${start} 到 ${end}`, generate: request => ask(request.prompt, '{"entry":"今天和你聊了好久，我很开心。"}') });
    this.review = createPeriodReviewWriter({ profiles, store: createReviewStore(dir, () => true), scope: () => scope, character: () => ({ persona: 'P', language: '', english: false }), model, now,
      notes: (_scope, start, end) => memory.noteSegments(clock.now).filter(one => one.createdAt >= start && one.createdAt < end).map(one => ({ id: one.id, at: one.createdAt, title: `小记${memory.noteSegment(one.id, clock.now)!.messages[0]!.content}`, summary: '' })),
      talk: (target, id) => memory.conversationMessages(target, 0, Number.MAX_SAFE_INTEGER, id),
      generate: request => ask(request.prompt, '{"review":"这一周我们聊了很多。","words":["聊天"]}'), diaryBusy: () => false, changed: () => {}, journal: () => {} });
  }
  async open(): Promise<this> { await this.memory.load(); await this.profiles.activate(scope); return this; }
  async say(when: number, text: string, options: { replyAt?: number; between?: () => void; newTopic?: boolean } = {}): Promise<void> {
    this.clock.now = when;
    const id = `run-${this.run}-${++this.turn}`;
    await this.memory.beginTurn(scope, { id, userText: text, at: when, newTopic: options.newTopic });
    options.between?.();
    const done = options.replyAt ?? when + 2_000;
    await this.memory.appendAssistant(scope, id, `回:${text}`, done);
    await this.memory.finishTurn(scope, id, 'complete', done);
  }
  turnTo(on: boolean, when: number): void { this.clock.now = when; this.profiles.setEnabled(on); }
  private async idle(writer: { readonly busy: boolean }): Promise<void> { while (writer.busy) await new Promise<void>(resolve => setTimeout(resolve, 2)); }
  /** Everything that may be written now is; what each was shown. */
  async write(when: number, only?: 'note' | 'moving' | 'diary' | 'review'): Promise<string> {
    this.clock.now = when;
    const from = this.asked.length;
    if (!only || only === 'note') { this.note.writer.tick(); await this.idle(this.note.writer); }
    if (!only || only === 'moving') { this.moving.handoff.noteNewProcess(); for (const callback of this.timers.splice(0)) callback(); await this.moving.handoff.whenIdle(); }
    if (!only || only === 'diary') { this.diary.tick(); await this.idle(this.diary); }
    if (!only || only === 'review') { this.review.tick(); await this.idle(this.review); }
    return this.asked.slice(from).join('\n');
  }
  async close(): Promise<void> { this.note.writer.dispose(); this.moving.handoff.dispose(); this.diary.dispose(); this.review.dispose(); await this.profiles.settled(); this.profiles.dispose(); await this.memory.flush(); }
}
async function inFolder(run: (start: (clock?: { now: number }) => Promise<Run>, root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-gaps-')), runs: Run[] = [], clock = { now: at(MON, 8) };
  try { await run(async given => { const one = new Run(root, given ?? clock, runs.length); runs.push(one); return one.open(); }, root); }
  finally { for (const one of runs) await one.close().catch(() => undefined); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const file = (root: string) => path.join(root, 'user-profiles', RECORDING_GAPS_FILE);
const read = async (root: string, app?: Run) => (await app?.profiles.settled(), JSON.parse(await readFile(file(root), 'utf8')) as { version: number; stretches: { from: number; to: number }[]; open?: { from: number } });
const has = (text: string, yes: string[], no: string[], why: string) => { for (const word of yes) assert.ok(text.includes(word), `${why}: ${word} is there`); for (const word of no) assert.ok(!text.includes(word), `${why}: ${word} is not there`); };

test('on again: her diary, 「她眼中的你」 and the thing that moved her most are written without what was said while it was off', () => inFolder(async (start, root) => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '开着一');
  app.turnTo(false, at(MON, 11));
  await app.say(at(MON, 12), '关着一');
  await app.say(at(MON, 13), '关着二');
  app.turnTo(true, at(MON, 14));
  await app.say(at(MON, 15), '开着二');
  for (const which of ['note', 'moving', 'diary'] as const) has(await app.write(at(TUE, 9), which), ['开着一', '开着二', '回:开着二'], ['关着'], which);
  assert.equal(app.memory.conversationMessages(scope, 0, at(TUE)).filter(line => line.content.includes('关着')).length, 4, 'the chat itself is as it was');
  assert.deepEqual((await read(root, app)).stretches, [{ from: at(MON, 11), to: at(MON, 14) }]);
  has(await readFile(file(root), 'utf8'), [], ['关着', 'card-one'], 'times only');
}));

test('the thing that moved her most cannot be a quote from while it was off', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '开着说的一句话。');
  app.turnTo(false, at(MON, 11));
  await app.say(at(MON, 12), '关着说的一句话。');
  app.turnTo(true, at(MON, 13));
  app.answer = `{"date":"${MON}","quote":"关着说的一句话。"}`;
  await app.write(at(TUE, 9), 'moving');
  assert.equal(app.moving.store.current(scope), null);
  app.answer = `{"date":"${MON}","quote":"开着说的一句话。"}`;
  await app.say(at(TUE, 10), '又一句');
  await app.write(at(WED, 9), 'moving');
  assert.equal(app.moving.store.current(scope)?.text, '开着说的一句话。');
}));

test('what she held before stays when a chat of a stretch it was off is deleted: pruning asks the whole chat', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '开着说的一句话。');
  app.answer = `{"date":"${MON}","quote":"开着说的一句话。"}`;
  await app.write(at(TUE, 9), 'moving');
  app.turnTo(false, at(TUE, 10));
  await app.say(at(MON, 9, 30), '关着一');
  app.turnTo(true, at(MON, 11)); // the clock was put back meanwhile: the stretch reaches over the words she holds
  assert.equal(app.profiles.saidWhileOff(at(MON, 10)), true);
  app.clock.now = at(WED, 9);
  assert.equal(await app.moving.prune(scope), false);
  assert.equal(app.moving.store.current(scope)?.text, '开着说的一句话。');
}));

test('a whole day it was off is a day without chat: no call, no entry, also on later days; the day before and after are written', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 20), '周一的话');
  app.turnTo(false, at(MON, 23));
  await app.say(at(TUE, 20), '周二的话');
  app.turnTo(true, at(WED, 1));
  await app.say(at(WED, 20), '周三的话');
  has(await app.write(at(shiftDate(MON, 3), 9), 'diary'), ['周一的话', '周三的话'], ['周二的话'], 'the diary');
  assert.deepEqual(app.profiles.view().diary.map(entry => entry.date), [WED, MON]);
  assert.equal(await app.write(at(shiftDate(MON, 4), 9), 'diary'), '', 'not made up for later');
}));

test('something said just before midnight while it was off, answered after midnight when it is on again: that reply is in neither day', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9)); app.turnTo(false, at(MON, 23));
  await app.say(at(MON, 23, 59), '关着问', { between: () => app.turnTo(true, at(TUE, 0, 1)), replyAt: at(TUE, 0, 2) });
  await app.say(at(TUE, 10), '开着问');
  has(await app.write(at(WED, 9), 'diary'), ['开着问'], ['关着问'], 'the diary');
}));

test('her reply a day after what it answers (the computer slept): left out of that day too', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9)); app.turnTo(false, at(MON, 10));
  await app.say(at(MON, 11), '关着问', { between: () => app.turnTo(true, at(MON, 12)), replyAt: at(TUE, 15) });
  await app.say(at(TUE, 16), '开着问');
  has(await app.write(at(WED, 9), 'diary'), ['开着问'], ['关着问'], 'the diary');
}));

test('her own life in a diary is only of the parts of the day it was on', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '早上');
  app.turnTo(false, at(MON, 11));
  app.turnTo(true, at(MON, 14));
  has(await app.write(at(TUE, 9), 'diary'), [`她自己过了 ${at(MON, 0)} 到 ${at(MON, 11)}`, `她自己过了 ${at(MON, 14) + 1} 到 ${at(TUE, 0)}`], [`到 ${at(TUE, 0)}\n她自己过了 ${at(MON, 0)}`, `她自己过了 ${at(MON, 0)} 到 ${at(TUE, 0)}`], 'the diary');
}));

test('her look-back leaves out the note of a chat with something said while it was off, and no other', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  for (const [i, day] of [0, 1, 2, 3, 4].entries()) await app.say(at(shiftDate(MON, day), 10), `第${i}段`, { newTopic: true });
  await app.say(at(shiftDate(MON, 5), 10), '混着', { newTopic: true });
  app.turnTo(false, at(shiftDate(MON, 5), 10, 1));
  await app.say(at(shiftDate(MON, 5), 10, 2), '关着');
  app.turnTo(true, at(shiftDate(MON, 5), 10, 3));
  await app.say(at(shiftDate(MON, 6), 10), '没说话时关过', { newTopic: true });
  app.turnTo(false, at(shiftDate(MON, 6), 10, 5)); app.turnTo(true, at(shiftDate(MON, 6), 10, 6));
  await app.say(at(shiftDate(MON, 6), 10, 7), '接着');
  has(await app.write(at(NEXT_MON, 9), 'review'), ['小记第0段', '小记第4段', '小记没说话时关过'], ['小记混着'], 'the week');
}));

test('a reply that comes after it is on again is left out with the words it answers; so is a spoken line that was still growing when it went off', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  app.turnTo(false, at(MON, 10));
  await app.say(at(MON, 11), '关着问', { between: () => app.turnTo(true, at(MON, 11, 1)), replyAt: at(MON, 11, 2) });
  await app.say(at(MON, 12), '开着问');
  app.clock.now = at(MON, 13);
  await app.memory.beginTurn(scope, { id: 'spoken', userText: '开着起头', at: at(MON, 13) });
  app.turnTo(false, at(MON, 13, 1));
  await app.memory.extendOpenUser(scope, 'spoken', '开着起头\n关着接着说', at(MON, 13, 2));
  await app.memory.finishTurn(scope, 'spoken', 'complete', at(MON, 13, 3));
  app.turnTo(true, at(MON, 14));
  has(await app.write(at(TUE, 9), 'diary'), ['开着问', '回:开着问'], ['关着问', '回:关着问', '关着接着说'], 'the diary');
}));

test('never on before: the first time it is turned on she writes from the whole chat, as ever', () => inFolder(async (start, root) => {
  const app = await start();
  await app.say(at(MON, 10), '以前的话');
  assert.equal(existsSync(file(root)), false, 'nothing is kept about a switch nobody touched');
  app.turnTo(true, at(MON, 20));
  for (const which of ['note', 'moving', 'diary'] as const) has(await app.write(at(TUE, 9), which), ['以前的话'], [], which);
}));

test('off when the app closes, on in a later run, days later; one list for every character', () => inFolder(async (start, root) => {
  const first = await start();
  first.turnTo(true, at(MON, 9));
  await first.say(at(MON, 10), '开着一');
  first.turnTo(false, at(MON, 11));
  await first.say(at(MON, 12), '关着一');
  await first.close();
  const second = await start();
  await second.say(at(TUE, 12), '关着二');
  await second.profiles.activate(other); // someone else is shown: the switch is one
  second.turnTo(true, at(WED, 10));
  await second.profiles.activate(scope);
  await second.say(at(WED, 11), '开着二');
  has(await second.write(at(shiftDate(MON, 3), 9)), ['开着一', '开着二'], ['关着'], 'all of them');
  await second.close();
  const third = await start();
  has(await third.write(at(shiftDate(MON, 4), 9), 'moving'), [], ['关着'], 'in a third run');
  assert.deepEqual((await read(root, third)).stretches, [{ from: at(MON, 11), to: at(WED, 10) }]);
}));

test('turned off and on while she writes: that answer is dropped, and the next one does not have what was said between', () => inFolder(async start => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '开着一');
  app.onAsk = () => { app.onAsk = () => {}; app.turnTo(false, at(TUE, 9)); app.turnTo(true, at(TUE, 9)); };
  await app.write(at(TUE, 9), 'note');
  assert.equal(app.note.store.current(scope), null);
  has(await app.write(at(TUE, 9, 40), 'note'), ['开着一'], [], 'asked again');
  assert.ok(app.note.store.current(scope));
}));

test('the clock put back while it is off, or forward and back again: what was said is still left out, and she is not kept from writing for years', () => inFolder(async (start, root) => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '开着一');
  app.turnTo(false, at(MON, 18));
  await app.say(at(MON, 19), '关着一');
  await app.say(at(MON, 14), '关着，钟拨回去了'); // before the switch went off, by the clock
  await app.say(Date.UTC(2031, 0, 1), '关着，钟在好几年后');
  await app.say(at(MON, 14, 30), '关着，钟对了');
  app.turnTo(true, at(MON, 15));
  await app.say(at(TUE, 10), '开着二');
  has(await app.write(at(WED, 9)), ['开着一', '开着二'], ['关着'], 'all of them');
  const kept = await read(root, app);
  assert.ok(kept.stretches.every(one => one.to - one.from < DAY), 'the years between are not one stretch');
  // Off with the clock put back before the switch is on, and nothing said meanwhile.
  app.turnTo(false, at(WED, 12)); app.turnTo(true, at(WED, 11));
  assert.equal(app.profiles.saidWhileOff(at(WED, 11)), true);
}));

test('the clock put back between two runs', () => inFolder(async start => {
  const first = await start();
  first.turnTo(true, at(MON, 9)); first.turnTo(false, at(TUE, 9));
  await first.say(at(TUE, 9, 1), '关着一');
  await first.say(at(TUE, 9, 9), '关着二'); // within ten minutes: not yet written down
  await first.close();
  const second = await start();
  await second.say(at(MON, 12), '关着三');
  second.turnTo(true, at(MON, 13));
  await second.say(at(MON, 14), '开着一');
  has(await second.write(at(WED, 9), 'note'), ['开着一'], ['关着'], 'her page');
}));

test('the two files do not agree (the app stopped between them, an older version ran): the longer stretch is taken', () => inFolder(async (start, root) => {
  const dir = path.join(root, 'user-profiles'), choice = (value: object) => writeFile(path.join(dir, 'recording.json'), JSON.stringify({ version: 1, ...value }) + '\n');
  await mkdir(dir, { recursive: true });
  await choice({ on: false, at: at(MON, 9) }); // off since then, and nothing says so here: an older version
  const app = await start({ now: at(TUE, 9) });
  assert.deepEqual([app.profiles.saidWhileOff(at(MON, 8)), app.profiles.saidWhileOff(at(MON, 10)), app.profiles.saidWhileOff(at(WED))], [false, true, true]);
  await app.close();
  await choice({ on: true, at: at(TUE, 10) }); // turned on by an older version, which does not write here
  const later = await start({ now: at(WED, 9) });
  assert.deepEqual([later.profiles.saidWhileOff(at(TUE, 9)), later.profiles.saidWhileOff(at(WED, 8)), later.profiles.saidWhileOff(at(WED, 10))], [true, true, false]);
  await later.close();
  await choice({ on: false }); // off, no time: from now on
  const last = await start({ now: at(WED, 12) });
  assert.deepEqual([last.profiles.saidWhileOff(at(WED, 11)), last.profiles.saidWhileOff(at(WED, 13))], [false, true]);
}));

test('a list that cannot be used: nothing from before is written from, the file is kept beside, and it goes on from now', () => inFolder(async (start, root) => {
  const app = await start();
  app.turnTo(true, at(MON, 9));
  await app.say(at(MON, 10), '以前');
  await app.close();
  await writeFile(file(root), '{"version":1,"stretches":[{"from":5');
  const next = await start({ now: at(MON, 12) });
  await next.say(at(MON, 13), '以后');
  has(await next.write(at(TUE, 9), 'note'), ['以后'], ['以前'], 'her page');
  assert.deepEqual((await read(root, next)).stretches, [{ from: 0, to: at(MON, 12) }]);
  assert.equal((await readdir(path.join(root, 'user-profiles'))).filter(name => name.startsWith(`${RECORDING_GAPS_FILE}.unreadable-`)).length, 1);
}));

test('a list another program holds open is never written over; once it can be read, both are kept', () => inFolder(async (_start, root) => {
  const dir = path.join(root, 'user-profiles');
  await mkdir(dir, { recursive: true });
  const before = JSON.stringify({ version: 1, stretches: [{ from: 100, to: 200 }], open: { from: 1_000, base: 1_000, seen: 1_500 } });
  await writeFile(file(root), before);
  let held = true;
  const gaps = new RecordingGaps(dir, async name => { if (held) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return readFile(name, 'utf8'); });
  await gaps.load({ on: false, at: 1_200 }, 10_000);
  assert.equal(gaps.wasOff(500), true, 'not known: counts as off');
  gaps.turned(true, 20_000); await gaps.settled();
  assert.equal(await readFile(file(root), 'utf8'), before);
  held = false;
  gaps.turned(false, 40_000); await gaps.settled();
  assert.deepEqual([50, 150, 500, 1_100, 1_300, 15_000, 30_000_000].map(time => gaps.wasOff(time)), [false, true, false, true, true, true, true]);
  gaps.turned(true, 50_000); await gaps.settled();
  assert.equal((await read(root)).stretches[0]!.from, 100);
}));

test('deleting what was recorded, or a character, leaves the times: else those words would be written from after all', () => inFolder(async (start, root) => {
  const app = await start();
  app.turnTo(true, at(MON, 9)); app.turnTo(false, at(MON, 10));
  await app.say(at(MON, 11), '关着一');
  const counts = { putAway: () => {}, forget: () => false, forgetAll: () => {} };
  await eraseRecorded(keptUnreadRegistry({ rps: counts, feeding: counts, herNote: app.note.store, movingMemory: app.moving.store, plans: null, upcoming: null, hands: null }));
  await app.profiles.forgetScope(scope);
  await app.profiles.activate(scope);
  app.turnTo(true, at(MON, 12));
  await app.say(at(MON, 13), '开着一');
  has(await app.write(at(TUE, 9), 'note'), ['开着一'], ['关着一'], 'her page');
  assert.equal((await read(root, app)).stretches.length, 1);
}));

test('the arithmetic: too long is fine, too short is not', () => {
  const off = offBegan(NO_OFF_TIMES, 10 * DAY);
  assert.equal(offBegan(off, 11 * DAY), off, 'off already');
  assert.equal(offEnded(NO_OFF_TIMES, 5), NO_OFF_TIMES);
  assert.deepEqual(offEnded(off, 12 * DAY).stretches, [{ from: 10 * DAY, to: 12 * DAY }]);
  assert.deepEqual(offEnded(off, 10 * DAY).stretches, [{ from: 10 * DAY, to: 10 * DAY }], 'off and on again at once');
  assert.deepEqual(offEnded(offSeen(off, 10 * DAY + HOUR), 10 * DAY + HOUR - 3).stretches, [{ from: 10 * DAY, to: 10 * DAY + HOUR }], 'a clock set right by a few milliseconds');
  // Forward by a few days while nothing was said is time that passed; it is one stretch.
  assert.deepEqual(offEnded(offSeen(off, 15 * DAY), 16 * DAY).stretches, [{ from: 10 * DAY, to: 16 * DAY }]);
  // On again under a clock that is years ahead: only the two ends.
  const wrong = offEnded(offSeen(off, 10 * DAY + HOUR), 2_000 * DAY);
  assert.deepEqual([10 * DAY + HOUR, 11 * DAY, 1_000 * DAY, 2_000 * DAY].map(time => wasOff(wrong, time)), [true, false, false, true]);
  assert.deepEqual(onRanges({ stretches: [{ from: 10, to: 19 }, { from: 40, to: 49 }], open: { from: 80, base: 80, seen: 80 } }, 15, 100), [{ start: 20, end: 40 }, { start: 50, end: 80 }]);
  assert.deepEqual(onRanges(NO_OFF_TIMES, 1, 2), [{ start: 1, end: 2 }]);
  let many = NO_OFF_TIMES;
  for (let i = 0; i < MAX_STRETCHES + 20; i++) many = offEnded(offBegan(many, i * HOUR), i * HOUR + MIN);
  assert.equal(many.stretches.length, MAX_STRETCHES);
  assert.ok(Array.from({ length: MAX_STRETCHES + 20 }, (_, i) => i).every(i => wasOff(many, i * HOUR)), 'none is forgotten');
});
