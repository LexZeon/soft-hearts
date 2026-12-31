/**
 * DeepSeek c634 / c640-16, group alarms (docs/claude/2026-12-25-audit-c642-643-alarms.md), and the user's yes of 12-24: before she speaks first she
 * looks at who sits there (the face check that is already on). Someone else: nothing of the user's is said; the user's reminder still rings, without
 * its words, and is said again with them when the user is back. Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MomentHost, type MomentHostPorts } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { StageAlarms } from '../electron/initiative/moments/stage-alarms';
import { innerLoopPrompt, type InnerLoopContextSources } from '../electron/initiative/inner-loop/context';
import { OpeningHost } from '../electron/brain/opening-host';
import { DayReadStore } from '../electron/memory/day-read';
import { SpecialDayHost } from '../electron/memory/special-day/host';
import { HerLifeHost, type HerLifeTickInput } from '../electron/stage/her-life/host';
import { MoodHost } from '../electron/mood/mood';
import { SaidWordsHost } from '../electron/initiative/said-words/host';
import { SaidWordsStore } from '../electron/initiative/said-words/store';
import { wireSaidWords } from '../electron/wiring/said-words-wiring';
import { MemoryStore } from '../electron/memory/memory';
import { SpeechBeatFilter } from '../shared/behaviors/speech-beats/choose';
import { parseSaidMark, pieceRange } from '../shared/initiative/said-words/parse';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';
import type { PresenceView } from '../shared/senses';
import { until } from './helpers/until';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-c634-')); temps.push(dir); return dir; };
const MIN = 60_000, NOW = new Date(2026, 11, 24, 14, 0).getTime();

function moments(over: Partial<MomentHostPorts> = {}) {
  const dir = temp(), w = { now: NOW, visitor: false, lines: [] as string[], cues: 0 };
  const reminders = new ReminderStore(() => path.join(dir, 'reminders.json'));
  let host!: MomentHost;
  host = new MomentHost({ characterId: () => 'gene', localMinute: () => 14 * 60, enabled: () => true, typing: () => false, call: () => false, asleep: () => false,
    visible: () => true, presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => null, nightKey: () => '', restUsed: () => true,
    state: new MomentStateStore(() => null), reminders, clock: () => w.now, visitor: () => w.visitor,
    askSpeech: () => { const id = `cue${++w.cues}`, claim = host.claims({ id, kind: 'speech' }); if (claim) { claim.put('inner'); w.lines.push(host.promptLine('gene')); host.done(id, true); } return true; },
    ...over });
  return { host, reminders, w, dir };
}

test('someone else is there: the user\'s reminder rings without its words, once; the user gets the words when back', async () => {
  const { host, reminders, w } = moments();
  await reminders.load();
  const item = reminders.add('gene', { dueAt: NOW + MIN, what: '去医院复查', guessed: false }, NOW)!;
  w.visitor = true; w.now = NOW + 2 * MIN;
  host.tick();
  assert.equal(w.lines.length, 1, 'it rings');
  assert.doesNotMatch(w.lines[0]!, /医院|复查/u);
  assert.match(w.lines[0]!, /提醒/u);
  assert.equal(reminders.stateOf(item.id), 'due', 'the user has not heard it yet');
  for (let i = 0; i < 5; i++) { w.now += MIN; host.tick(); }
  assert.equal(w.lines.length, 1, 'not again and again while the visitor sits there');
  w.visitor = false; w.now += MIN;
  host.tick();
  assert.equal(w.lines.length, 2);
  assert.match(w.lines[1]!, /去医院复查/u);
  assert.equal(reminders.stateOf(item.id), 'fired');
  await reminders.flush();
});

test('someone else is there: nothing of her own is raised (her own alarm waits for the user)', async () => {
  const dir = temp();
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: () => NOW + 2 * MIN });
  store.addHer('gene', { at: NOW + MIN, on: null, talk: null, note: '问问面试' }, NOW);
  const { host, w } = moments({ alarms });
  w.visitor = true; w.now = NOW + 2 * MIN;
  host.tick();
  assert.deepEqual(w.lines, []);
  w.visitor = false;
  host.tick();
  assert.match(w.lines[0]!, /问问面试/u);
  await store.flush();
});

test('someone else is there: no speech of her own starts; what she wanted to say waits for the user', () => {
  let visitor = true, now = NOW;
  const offered: string[] = [], released: string[] = [], put: string[] = [];
  const view = { presence: 'present', interrupt: 'yes', source: 'input' } as unknown as PresenceView;
  const opening = new OpeningHost({ loop: { claims: () => false, asleep: () => false, silence: () => {}, quietNow: () => ({ quiet: false }), restReminderDue: () => false,
    canTake: () => true, offerOpportunity: (cue: MoodCue) => { offered.push(cue.id); return true; } } as never, innerOn: () => true, developerMode: () => false, clock: () => now,
    releaseSpeech: cue => { released.push(cue.id); }, random: () => 0, visitor: () => visitor, presence: { view: () => view } });
  const snapshot = { primary: 'calm' } as never, character = { characterId: 'gene', snapshot, parameters: DEFAULT_MOOD_PARAMETERS };
  const speech = (id: string) => ({ id, kind: 'speech', at: now, until: now + 3000 }) as MoodCue;
  const claimants = { memorial: () => true, vision: () => true };
  assert.equal(opening.claim(speech('a'), claimants, character), 'held');
  opening.tick();
  assert.deepEqual(offered, [], 'nothing is brought up to the visitor');
  assert.equal(opening.claim({ ...speech('p'), source: { sessionId: 's' } } as never, { ambient: () => true }, character), 'quiet', 'nor at a pause of what they listen to');
  // The user's own reminder still goes through; any other moment waits.
  assert.equal(opening.claim(speech('m'), { moment: () => ({ budget: false, put: o => put.push(o) }) }, character), 'quiet');
  assert.equal(opening.claim(speech('r'), { moment: () => ({ budget: false, ring: true, put: o => put.push(o) }) }, character), 'inner');
  assert.deepEqual(put, ['held', 'inner']);
  visitor = false; now += MIN;
  opening.tick();
  assert.equal(offered.length, 2, 'the held one comes up once the user is back');
});

test('the line that rings for a visitor is thought of with nothing of the user\'s', () => {
  const sources = (visitor: boolean): InnerLoopContextSources => ({ now: () => NOW, localMinute: () => 14 * 60, persona: () => '人设', language: () => '叫用户阿树', mood: () => '心情里有阿树的事',
    parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => null, recentChat: () => '聊过体检报告', kept: () => '留着的原话', userState: () => '他今天很累',
    profileEnabled: () => true, profilePoints: () => '画像生日', diaryPoints: () => '日记要点', duePlan: () => '面试计划', audioReading: () => true, ambientText: () => '转写内容',
    look: () => '看到他在看病历', noticed: () => '他刚开了银行页面', recentEvent: () => '他说分手了', expression: () => ({ topic: 'plan', slip: null, openings: [] }),
    moment: () => '有一条提醒到点了。', visitor: () => visitor });
  const claim = { id: 'c', kind: 'speech' as const, at: NOW, characterId: 'gene' };
  const awake = { asleep: false, drowsy: false, night: false, quiet: false };
  const mine = innerLoopPrompt(sources(false), claim, true, awake, null, false, 'moment', '她的一天字段');
  assert.match(mine, /聊过体检报告/u);
  const theirs = innerLoopPrompt(sources(true), claim, true, awake, null, false, 'moment', '她的一天字段');
  assert.match(theirs, /有一条提醒到点了/u);
  assert.doesNotMatch(theirs, /阿树|体检|留着的原话|今天很累|画像生日|日记要点|面试|转写|病历|银行|分手|她的一天/u);
});

test('c634-5: two rows with one id are two rows: each is fired on its own', async () => {
  const file = path.join(temp(), 'reminders.json');
  const row = (characterId: string) => ({ id: 'dup1', characterId, dueAt: NOW, what: '事', guessed: false, createdAt: NOW - MIN, state: 'due', tries: 0, nextTryAt: NOW, by: 'her' });
  writeFileSync(file, JSON.stringify({ version: 1, items: [row('sora'), row('mumi')] }));
  const store = new AlarmStore(() => file);
  await store.load();
  const mumi = store.dueHer('mumi', NOW).item!;
  assert.equal(store.fired(mumi.id, NOW), true);
  assert.equal(store.dueHer('mumi', NOW).item, null, 'not said again');
  assert.ok(store.dueHer('sora', NOW).item, 'the other one is still to be said');
  await store.flush();
});

test('c634-6: a hug while her alarms were off does not wake one when they are switched on', async () => {
  let on = true;
  const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => on, clock: () => NOW });
  const notes: { kind: string }[] = [];
  const { host, w } = moments({ alarms, closeMoments: () => notes });
  store.addHer('gene', { at: null, on: 'hug', talk: null, note: '被抱了' }, NOW);
  host.tick();
  on = false; host.tick();
  notes.push({ kind: 'hug' }); host.tick();
  on = true; host.tick(); host.tick();
  assert.deepEqual(w.lines, []);
  notes.push({ kind: 'hug' }); host.tick();
  assert.equal(w.lines.length, 1, 'a hug with the switch on still wakes it');
});

test('c634-7: a stage alarm whose line is shown is done, also when the app closes while she reads it; the reading is not stopped', async () => {
  const file = path.join(temp(), 'reminders.json');
  const store = new AlarmStore(() => file);
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', stage: () => ['gene', 'mumi'], on: () => true, clock: () => NOW });
  const item = store.addHer('mumi', { at: NOW, on: null, talk: null, note: '汤' }, NOW - MIN)!;
  let signal: AbortSignal | null = null;
  const stage = new StageAlarms(alarms, async (_owner, _facts, stop, _clear, shown) => { signal = stop; shown?.(); return new Promise<'said'>(() => {}); });
  stage.tick(NOW, () => null);
  await until(() => signal !== null);
  assert.equal(store.stateOf(item.id), 'fired');
  stage.tick(NOW + 1000, () => null);
  assert.equal(signal!.aborted, false, 'her voice goes on');
  await store.flush();
});

test('c634-12: an older held turn given back does not stay counted as a line she said', async () => {
  const clock = { t: 10 * 3_600_000 };
  const host = new MoodHost(temp(), () => {}, () => clock.t);
  try {
    await host.load();
    host.activate('c1', DEFAULT_MOOD_PARAMETERS);
    assert.equal(host.promiseAttention(), true);
    const first = host.get().snapshot.cue!;
    clock.t += 91 * MIN; host.get();
    assert.equal(host.promiseAttention(), true);
    const second = host.get().snapshot.cue!;
    host.releaseSpeech({ id: first.id, at: first.at });
    assert.equal(host.unansweredSpeech(second.at), 0);
  } finally { await host.flush().catch(() => {}); }
});

test('c634-13: with the said-words switch off its file is neither read nor renamed', async () => {
  const file = path.join(temp(), 'said-words.json');
  writeFileSync(file, '{"version":1,"charac');
  let on = false;
  const host = wireSaidWords({ file: () => file, on: () => on, recording: () => true, english: () => false,
    memory: { noteScope: () => 'x', userWords: () => null, onTurnsRemoved: () => {} } });
  await host.store.load(); await host.store.flush();
  assert.equal(existsSync(file), true);
  assert.equal(host.store.ready, false);
  on = true; await host.store.load();
  assert.equal(host.store.ready, true, 'switched on, it is read');
  await host.store.flush();
});

test('c634-14: a row of one character that points into another\'s chat shows nothing', async () => {
  const dir = temp(), memory = new MemoryStore(dir);
  await memory.load();
  const momo = { characterId: 'momo', providerScope: 'claude' }, words = '只跟momo说的秘密';
  await memory.beginTurn(momo, { id: 'tm', userText: words, at: NOW });
  const file = path.join(dir, 'said-words.json');
  writeFileSync(file, JSON.stringify({ version: 1, characters: { gene: [{ id: 'abc', scope: memory.noteScope(momo), turn: 'tm', from: 0, to: words.length, of: words.length, at: NOW, kept: NOW }] } }));
  const host = wireSaidWords({ file: () => file, on: () => true, recording: () => true, english: () => false, memory });
  await host.store.load();
  assert.deepEqual(host.list('gene').items, []);
  await host.store.flush(); await memory.flush();
});

test('c634-21: a time no clock can show is not a row', async () => {
  const file = path.join(temp(), 'said-words.json');
  writeFileSync(file, JSON.stringify({ version: 1, characters: { gene: [{ id: 'abc', scope: 'a'.repeat(64), turn: 't', from: 0, to: 2, of: 2, at: 9_000_000_000_000_000, kept: NOW }] } }));
  const store = new SaidWordsStore(() => file);
  await store.load();
  assert.deepEqual(store.list('gene'), []);
  await store.flush();
  assert.ok(SaidWordsHost);
});

const filtered = (text: string) => { const filter = new SpeechBeatFilter(); const a = filter.push(text), b = filter.end(); return { shown: a.text + b.text, marks: filter.summary().alarms }; };

test('c634-15: a long copied passage is kept whole and none of it shows', () => {
  const passage = '我想和你说的话'.repeat(130);
  const out = filtered(`我在听。⟪said|keep|only=${passage}⟫好。`);
  assert.equal(out.shown, '我在听。好。');
  assert.equal(out.marks!.length, 1);
});

test('c634-20: a full-width bar in the copied words stays the user\'s bar', () => {
  const out = filtered('好。⟪said|keep|only=A｜B⟫');
  const mark = parseSaidMark(out.marks![0], NOW);
  assert.ok(mark?.kind === 'keep' && mark.only && pieceRange('请把 A｜B 记住', mark.only));
});

test('c634-18: just after midnight last evening is not called today', () => {
  const at = new Date(2026, 11, 24, 23, 50).getTime();
  const store = new DayReadStore({ clock: () => at, random: () => 0 });
  store.noteSaid('happy', at);
  assert.match(store.innerLoopContext(at + MIN), /今天/u);
  const later = store.innerLoopContext(at + 20 * MIN);
  assert.doesNotMatch(later, /今天/u);
  assert.match(later, /昨晚/u);
});

test('c634-19: the special day\'s turn reads the clock once: the day and the line are one day', async () => {
  const dir = temp();
  let t = new Date(2026, 10, 10, 23, 59, 59, 999).getTime() - 2;
  const host = new SpecialDayHost({ file: () => path.join(dir, 'special-day.json'), characterId: () => 'c1', folderOn: () => false, recordingTexts: () => ['我的生日是11月10日'],
    journal: () => {}, now: () => t++ });
  await host.load();
  const turn = host.beginHint('晚安');
  if (turn) { assert.equal(turn.day, '2026-11-10'); assert.equal(host.hintDone(turn, '生日快乐'), true); }
  await host.idle();
});

test('c640-16: the computer\'s clock put back an hour does not stop her own things', () => {
  let now = NOW;
  const host = new HerLifeHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, clock: () => now, random: () => 0.5 });
  const tick = (over: Partial<HerLifeTickInput> = {}) => host.tick('gene', { now, expressions: true, canExpress: true, phase: 'idle', lastInteractionAt: NOW, fatigue: 'awake',
    parameters: DEFAULT_MOOD_PARAMETERS, mood: 'calm', localMinute: 14 * 60, ...over });
  host.interact('gene', NOW);
  tick();
  now -= 60 * MIN;
  for (let i = 0; i < 40; i++) { tick(); now += MIN; }
  assert.notEqual(host.view('gene')!.activity, 'company', 'the user is away: she takes up something of her own');
  assert.ok(host.view('gene')!.since <= now);
});

test('c634-7: what the app wires on stage passes "her line is shown" on to the alarm', async () => {
  let got: (() => void) | undefined, told = false;
  const company = { ids: () => ['mumi'], speak: async (_o: string, _f: string, _s: AbortSignal, _c: () => boolean, shown?: () => void) => { got = shown; shown?.(); return 'said' as const; } };
  await StageAlarms.company(() => company)('mumi', '汤', new AbortController().signal, () => true, () => { told = true; });
  assert.ok(got && told);
  assert.equal(await StageAlarms.company(() => null)('mumi', '汤', new AbortController().signal, () => true), 'not-shown');
  assert.match(readFileSync(new URL('../electron/wiring/initiative-moments-wiring.ts', import.meta.url), 'utf8'), /StageAlarms\.company\(\(\) => stageCompany\)/u);
});

test('someone else is there: a touch is not kept to be brought to the user later', () => {
  const released: string[] = [], offered: string[] = [];
  const opening = new OpeningHost({ loop: { claims: () => false, asleep: () => false, silence: () => {}, quietNow: () => ({ quiet: false }), restReminderDue: () => false,
    canTake: () => true, offerOpportunity: (cue: MoodCue) => { offered.push(cue.id); return true; } } as never, innerOn: () => true, developerMode: () => false, clock: () => NOW,
    releaseSpeech: cue => { released.push(cue.id); }, visitor: () => true, presence: { view: () => ({ presence: 'present', interrupt: 'yes' }) as unknown as PresenceView } });
  const character = { characterId: 'gene', snapshot: { primary: 'calm' } as never, parameters: DEFAULT_MOOD_PARAMETERS };
  assert.equal(opening.claim({ id: 't', kind: 'speech', at: NOW, until: NOW + 3000 } as MoodCue, { touch: () => true }, character), 'quiet');
  assert.deepEqual(released, ['t']);
  assert.equal(opening.held.peek(NOW), null);
});

test('who is there is wired into both doors she speaks through', () => {
  const read = (name: string) => readFileSync(new URL(`../electron/wiring/${name}`, import.meta.url), 'utf8');
  assert.match(read('initiative-inner-loop-wiring.ts'), /\n\s*visitor: visitorThere,/u);
  assert.match(read('initiative-inner-loop-wiring.ts'), /\n  const visitorThere = \(\) => !!voiceSpeakerFor\(faceCheck\);/u);
  assert.match(read('initiative-moments-wiring.ts'), /\n\s*visitor: \(\) => !!voiceSpeakerFor\(faceCheck\),/u);
});

test('someone else sits down while a moment of hers is already waiting: it is not said to them', async () => {
  const dir = temp(), w = { typing: true };
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: () => NOW });
  const m = moments({ alarms, typing: () => w.typing });
  store.addHer('gene', { at: NOW + MIN, on: null, talk: null, note: '问问面试' }, NOW);
  m.w.now = NOW + 2 * MIN; m.host.tick(); // waiting: the user is typing
  assert.equal(m.host.view()?.kind, 'her-alarm');
  w.typing = false; m.w.visitor = true; m.w.now += MIN; m.host.tick();
  assert.deepEqual(m.w.lines, []);
  await store.flush();
});
