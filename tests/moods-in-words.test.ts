// How her mood comes out in the way she talks (docs/claude/2026-12-23-moods-in-words.md). Through the app's own chat turn (CompanionService):
// the same message with her numbers set differently puts different lines in the prompt, and at her usual, or with the switch off, none.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { MOOD_WAYS, moodWaysNow, provideMoodNotes, withMoodWords, type MoodWayNotes } from '../electron/mood/mood-words';
import { MOOD_NOTES_LIMITS, MoodWordNotes, moodNotesKey, moodNotesPrompt, parseMoodNotes } from '../electron/mood/mood-word-notes';
import { wireMoodWords } from '../electron/wiring/mood-words-wiring';
import { createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot, type MoodState, type MoodValues } from '../shared/foundation/mood';
import { heldMoodState, MOOD_PRESETS, moodPresetValues, withMoodPresetValues } from '../shared/foundation/mood-presets';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import type { MoodLabel } from '../shared/foundation/mood';
import { until } from './helpers/until';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const PERSONA = '原创测试角色，话少。';
const NOTES = Object.fromEntries(MOOD_WAYS.map(way => [way, `这张卡在${way}时的说法。`])) as unknown as MoodWayNotes;

async function chat(t: TestContext, on = true) {
  const before = process.env.SOFT_HEARTS_MOOD_WORDS, directory = await mkdtemp(path.join(os.tmpdir(), 'soft-moods-in-words-'));
  if (on) process.env.SOFT_HEARTS_MOOD_WORDS = '1'; else delete process.env.SOFT_HEARTS_MOOD_WORDS;
  const service = new CompanionService(directory, () => {});
  t.after(async () => { if (before === undefined) delete process.env.SOFT_HEARTS_MOOD_WORDS; else process.env.SOFT_HEARTS_MOOD_WORDS = before;
    provideMoodNotes(null); setHurtFeelings(false); await service.flush(); await rm(directory, { recursive: true, force: true }).catch(() => {}); });
  await service.load();
  await service.context('gene', { kind: 'claude', baseUrl: 'https://x.invalid/v1', model: 'fixture' }, PERSONA);
  const mood = (service.mood as unknown as { profiles: Map<string, { state: MoodState }> }).profiles;
  let turns = 0;
  /** The state line and what follows it in one turn's prompt, with her numbers set just before. */
  const turn = async (set: { values?: Partial<MoodValues>; boredom?: number; idleMinutes?: number; from?: 'visitor' } = {}) => {
    const state = mood.get('gene')!.state;
    Object.assign(state.values, DEFAULT_MOOD_PARAMETERS.baseline, set.values);
    state.boredom = set.boredom ?? 0; state.longing = 0; state.reunion = null;
    if (set.idleMinutes !== undefined) state.lastInteractionAt = Date.now() - set.idleMinutes * 60_000;
    const begun = await service.begin(`u${++turns}`, '我把衣服晾好了。', PERSONA, () => {}, set.from ? { speaker: set.from } : {});
    try { return { said: /\n(你这会儿[^\n]*)/u.exec(begun.persona)?.[1] ?? '', persona: begun.persona }; } finally { await begun.finish('stopped'); }
  };
  /** The user says something in this very talk (a visitor does, with `from`) and it worries her. */
  const worry = async (from?: 'visitor') => { await turn({ from }); const id = `u${turns}`;
    service.mood.event({ type: 'appraisal', id: `appraisal-${id}`, responseTo: id, context: 'concern', delta: { C: 2 }, reason: '用户要去复查' }); };
  return { service, turn, worry, directory };
}

test('the same message, her numbers set differently: each mood its own line, nothing at her usual', async t => {
  const { service, turn, worry } = await chat(t);
  provideMoodNotes(() => NOTES);
  assert.equal((await turn()).said, '');
  const close = (await turn({ values: { O: 74, E: 60 } })).said, light = (await turn({ values: { D: 72, O: 64, E: 68 } })).said;
  const bored = (await turn({ boredom: 90, idleMinutes: 50 })).said;
  assert.match(close, /心往用户那边靠着。.*这张卡在close时的说法/u);
  assert.match(light, /念头来得快.*这张卡在light时的说法/u);
  assert.match(bored, /闲了好一阵.*这张卡在bored时的说法/u);
  service.mood.setDeveloperMode(true); assert.ok(service.mood.setTestFatigue('drowsy'));
  const sleepy = (await turn()).said, both = (await turn({ values: { O: 74, E: 60 } })).said;
  assert.match(sleepy, /^你这会儿困了.*这张卡在sleepy时的说法/u);
  assert.match(both, /心往用户那边靠着。你也困了.*close.*sleepy/u, 'sleepiness lies on top of a feeling');
  service.mood.setTestFatigue(null);
  await worry();
  assert.match((await turn()).said, /还搁着用户前面说的那件事.*这张卡在worried时的说法/u);
  assert.equal(new Set([close, light, bored, sleepy, both]).size, 5);
});

test('a touch of a mood says a touch: the general line, without the card\'s note', async t => {
  const { turn } = await chat(t);
  let asked = 0;
  provideMoodNotes(() => { asked++; return NOTES; });
  assert.equal((await turn({ values: { O: 62 } })).said, '你这会儿心往用户那边靠着一点。');
  assert.equal(asked, 0, 'the note is not even asked for');
  assert.match((await turn({ values: { O: 72 } })).said, /close/u);
});

test('off (the default) nothing is read, asked or said, whatever her mood', async t => {
  const { service, turn } = await chat(t, false);
  provideMoodNotes(() => assert.fail('asked with the switch off'));
  assert.equal((await turn({ values: { O: 90, D: 90 }, boredom: 90, idleMinutes: 50 })).said, '');
  assert.equal(wireMoodWords(() => assert.fail('read with the switch off'), new Map()), null);
  await service.flush();
});

test('a visitor is talking: neither the pull to the user nor the worry about the user is told to someone else', async t => {
  const { turn, worry } = await chat(t);
  provideMoodNotes(() => NOTES);
  await worry();
  assert.equal((await turn({ from: 'visitor' })).said, '');
  assert.equal((await turn({ values: { O: 80 }, from: 'visitor' })).said, '');
  assert.match((await turn()).said, /还搁着用户前面说的那件事/u, 'the user speaks again: it is still there');
});

test('what worried her is only spoken of while it is there: not in a new talk, not once it is deleted, not when someone else said it', async t => {
  const { service, turn, worry } = await chat(t);
  provideMoodNotes(() => NOTES);
  const WORRIED = /用户前面说的那件事/u;
  await worry(); assert.match((await turn()).said, WORRIED); assert.match((await turn()).said, WORRIED, 'still, a message later');
  await service.newConversation(); assert.equal((await turn()).said, '', 'a new talk: nothing was said before it');
  await worry(); await service.forgetCurrentMemories(async () => {}); assert.equal((await turn()).said, '', 'the user had it all forgotten');
  await worry('visitor'); assert.equal((await turn()).said, '', 'the user never said it');
  await worry(); assert.match((await turn()).said, WORRIED, 'and a new worry in this talk is there');
  await service.newConversation(); const call = await service.beginVoiceGroup('call-1', '下周要去复查。', PERSONA); await call.finish('stopped');
  service.mood.event({ type: 'appraisal', id: 'appraisal-call-1', responseTo: 'call-1', context: 'concern', delta: { C: 2 }, reason: '用户要去复查' });
  assert.match((await turn()).said, WORRIED, 'said in a call, still there when the user types');
});

test('no state line, no line of hers, and no call spent on her card for it', async t => {
  const { service, turn } = await chat(t);
  let asked = 0;
  provideMoodNotes(() => { asked++; return NOTES; });
  service.mood.setExpressions(false);
  assert.equal((await turn({ values: { O: 80 } })).said, '');
  assert.equal(asked, 0, '自动表现 is off');
  service.mood.setExpressions(true);
  const parameters = (service.mood as unknown as { profiles: Map<string, { parameters: { intensity: { text: number } } }> }).profiles.get('gene')!.parameters, text = parameters.intensity.text;
  parameters.intensity.text = 0;
  assert.equal((await turn({ values: { O: 80 } })).said, ''); assert.equal(asked, 0, 'the card lets nothing of her mood into her words');
  parameters.intensity.text = text;
  assert.match((await turn({ values: { O: 80 } })).said, /close/u);
  // I-139's English line stays English: these are Chinese.
  const plain = { id: 'e', characterId: 'gene', persona: PERSONA, talk: 't', visitor: false };
  assert.notEqual(withMoodWords(service.mood, 'line', { ...plain, english: false }), 'line');
  assert.equal(withMoodWords(service.mood, 'line', { ...plain, english: true }), 'line');
});

test('sleepy and lively never at once: really sleepy wins, a touch of sleepiness gives way', async t => {
  const { service, turn } = await chat(t);
  provideMoodNotes(() => NOTES);
  service.mood.setDeveloperMode(true);
  for (const set of [{ boredom: 90, idleMinutes: 50 }, { values: { D: 72, O: 64, E: 68 } }]) {
    assert.ok(service.mood.setTestFatigue('asleep'));
    assert.match((await turn(set)).said, /^你这会儿困了[^【]*这时候你说话是这样的：这张卡在sleepy时的说法。$/u, JSON.stringify(set));
    assert.ok(service.mood.setTestFatigue('light-drowsy'));
    assert.doesNotMatch((await turn(set)).said, /困/u, JSON.stringify(set));
  }
});

test('boredom breaks a silence once: mid-talk, while it drains, only a touch', async t => {
  const { turn } = await chat(t);
  provideMoodNotes(() => NOTES);
  assert.match((await turn({ boredom: 80, idleMinutes: 40 })).said, /闲了好一阵/u);
  assert.equal((await turn({ boredom: 80, idleMinutes: 1 })).said, '你这会儿还带着前面闲出来的那股劲。');
});

test('missing the user, just reunited or hurt: those words are the ones there already, nothing is added', async t => {
  const { service, turn } = await chat(t);
  assert.equal((await turn({ values: { O: 74 }, idleMinutes: 40 * 60 })).said, '', 'forty hours: she misses the user');
  setHurtFeelings(true);
  service.mood.event({ type: 'chat', id: 'h' }); service.mood.event({ type: 'appraisal', id: 'appraisal-h', responseTo: 'h', context: 'offense', delta: { C: 6, O: -4, D: -4 }, reason: '被嫌烦' });
  assert.ok(service.mood.get().snapshot.hurt, 'she is hurt');
  assert.equal((await turn({ boredom: 90, idleMinutes: 40 })).said, '');
  // Whatever the label is at that moment (hurt outlasts "upset"; worry comes before longing in the label).
  const at = (extra: object, longing = 0) => moodWaysNow({ snapshot: { values: { ...DEFAULT_MOOD_PARAMETERS.baseline, O: 80 }, boredom: 0, longing, primary: 'close', context: 'neutral', ...extra }, parameters: DEFAULT_MOOD_PARAMETERS }).map(item => item.way);
  assert.deepEqual(at({}), ['close']);
  for (const held of [{ hurt: {} }, { reunion: {} }]) assert.deepEqual(at(held), [], JSON.stringify(held));
  assert.deepEqual(at({ primary: 'concerned', context: 'concern' }), ['worried']);
  assert.deepEqual(at({ primary: 'concerned', context: 'concern' }, 40), [], 'she misses the user');
  // The labels whose words are elsewhere, and what each of the others adds, on any card.
  const ways: Partial<Record<MoodLabel, string>> = { close: 'close', content: '', happy: 'light', excited: 'light', concerned: 'worried' };
  for (const baseline of [{}, { D: 30, N: 35, C: 60 }, { D: 70, O: 65, E: 60, N: 60, C: 25 }]) for (const [label, preset] of Object.entries(MOOD_PRESETS) as [MoodLabel, typeof MOOD_PRESETS[MoodLabel]][]) {
    const p = structuredClone(DEFAULT_MOOD_PARAMETERS); Object.assign(p.baseline, baseline);
    const snapshot = getMoodSnapshot(heldMoodState(withMoodPresetValues(createMoodState(0, p), moodPresetValues(preset, p)), preset, 1_000, 'named'), 1_000, p);
    assert.equal(moodWaysNow({ snapshot, parameters: p, fatigue: null }).map(item => item.way).join(), ways[label] ?? '', `${label} ${JSON.stringify(baseline)}`);
  }
});

test('strung up is never called light or close: high stress, or wide awake while pleasure or ease is low', () => {
  const steps = [20, 35, 50, 62, 80, 95], baseline = { D: 50, O: 50, E: 50, N: 50, C: 50 };
  let light = 0;
  for (const D of steps) for (const E of steps) for (const N of steps) for (const C of steps) for (const O of [50, 80]) {
    const said = moodWaysNow({ snapshot: { values: { D, O, E, N, C }, boredom: 0, longing: 0 }, parameters: { baseline, evidence: { level: 1 } }, fatigue: null });
    if (C >= 60 || (N >= 60 && (D <= 40 || E <= 40))) assert.deepEqual(said, [], JSON.stringify({ D, O, E, N, C }));
    else if (said[0]?.way === 'light') light++;
  }
  assert.ok(light > 50, 'it is still said when she really is');
});

// ---------------------------------------------------------------- the card's own notes: one call per card, only what was asked for

const ANSWER = JSON.stringify(Object.fromEntries(MOOD_WAYS.map(way => [way, '你的句子比平时短一点，先问对方，再说自己的事。'])));
async function bank(t: TestContext, answers: string[]) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-notes-')), prompts: string[] = [], timers: { run: () => void; ms: number }[] = [], at = { now: 1_000_000_000_000 };
  t.after(() => rm(directory, { recursive: true, force: true }));
  const state = { busy: false };
  const banks: MoodWordNotes[] = [];
  const make = () => { const made = new MoodWordNotes({ directory: () => directory, busy: () => state.busy, now: () => at.now, later: (run, ms) => { timers.push({ run, ms }); }, ask: async prompt => { prompts.push(prompt); return answers.shift() ?? ''; } }); banks.push(made); return made; };
  /** The waiting time is over; the call, if any, is done. */
  const pass = async () => { for (const timer of timers.splice(0)) timer.run(); while (banks.some(item => (item as unknown as { waiting: boolean }).waiting)) await new Promise(resolve => setTimeout(resolve, 2)); };
  return { directory, prompts, timers, at, state, make, pass };
}

test('one call per card text, later and never while she answers; kept over a restart; a changed card is read again', async t => {
  const b = await bank(t, [ANSWER, ANSWER]), notes = b.make();
  assert.equal(notes.want('卡一'), null); assert.equal(notes.want('卡一'), null);
  assert.deepEqual(b.timers.map(timer => timer.ms), [MOOD_NOTES_LIMITS.delayMs], 'one wait, however many turns want it');
  b.state.busy = true; await b.pass(); assert.equal(b.prompts.length, 0, 'she is answering');
  b.state.busy = false; notes.want('卡一'); await b.pass();
  assert.deepEqual(b.prompts, [moodNotesPrompt('卡一')], 'the card and nothing else');
  assert.match(notes.want('卡一')!.close, /先问对方/u);
  const again = b.make(); await again.load();
  assert.ok(again.want('卡一'), 'kept'); assert.equal(b.timers.length, 0);
  assert.equal(again.want('卡二'), null); await b.pass(); assert.equal(b.prompts.length, 2);
});

test('an answer that is not what was asked for is dropped, and the card is left alone for hours', async t => {
  const b = await bank(t, ['好的，我来写。', ANSWER]), notes = b.make();
  notes.want('卡'); await b.pass(); assert.equal(notes.want('卡'), null); await b.pass();
  assert.equal(b.prompts.length, 1, 'not again at once');
  b.at.now += MOOD_NOTES_LIMITS.retryMs + 1; notes.want('卡'); await b.pass();
  assert.ok(notes.want('卡'));
  const ok = JSON.parse(ANSWER) as Record<string, string>;
  assert.ok(parseMoodNotes('```json\n' + ANSWER + '\n```'));
  for (const bad of [{ ...ok, extra: '多出来的一句话在这里。' }, { ...ok, close: '短' }, { ...ok, close: '长'.repeat(161) }, { ...ok, close: '你先说这个<sh-open>再说那个' }, { ...ok, close: '第一行在这里\n第二行在这里' }, []])
    assert.throws(() => parseMoodNotes(JSON.stringify(bad)), JSON.stringify(bad).slice(0, 60));
});

test('a damaged file is nothing kept; no more than the day\'s number of calls', async t => {
  const b = await bank(t, Array(9).fill(ANSWER)), notes = b.make();
  await writeFile(path.join(b.directory, 'mood-word-notes.json'), JSON.stringify({ version: 1, cards: { [moodNotesKey('卡0')]: { at: 1, notes: { close: '只有一项，别的都没有。' } } } }));
  await notes.load();
  for (let i = 0; i < 7; i++) { notes.want(`卡${i}`); await b.pass(); }
  assert.equal(b.prompts.length, MOOD_NOTES_LIMITS.perDay);
  assert.equal(Object.keys(JSON.parse(await readFile(path.join(b.directory, 'mood-word-notes.json'), 'utf8')).cards).length, MOOD_NOTES_LIMITS.perDay);
});

test('the app\'s wiring: the chat model writes the notes once, no tools, and the next strong turn carries them', async t => {
  const { turn, directory } = await chat(t);
  const tasks: { model: string; writable: boolean; systemPrompt?: string }[] = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const notes = wireMoodWords(() => ({ directory, current: { provider: { model: 'fixture-model' } } }), new Map(), (async (task: never, _signal: AbortSignal, emit: (type: string, text: string) => void) => { tasks.push(task); emit('delta', ANSWER); }) as never)!;
  await notes.load();
  assert.doesNotMatch((await turn({ values: { O: 74 } })).said, /这时候你说话是这样的/u, 'not written yet: the general line');
  t.mock.timers.tick(MOOD_NOTES_LIMITS.delayMs); t.mock.timers.reset();
  await until(() => notes.want(PERSONA));
  assert.deepEqual(tasks.map(task => [task.model, task.writable]), [['fixture-model', false]]);
  assert.match((await turn({ values: { O: 74 } })).said, /这时候你说话是这样的：你的句子比平时短一点/u);
});
