// What her mood file holds always reads back (docs/claude/2026-12-25-readings-moodfile.md). The reading side was stricter than the writing side: after
// 31 lines of hers nobody had answered the next start refused the whole file, every character began again, and nothing was saved from then on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { UNREADABLE_SIDECAR_SAVE_REFUSED, UnreadableSidecar } from '../electron/foundation/unreadable-sidecar';
import {
  advanceMood, applyMoodEvent, applyMoodLift, createMoodState, DEFAULT_MOOD_PARAMETERS, MOOD_CHANNELS, MOOD_CONTEXTS, raiseBlushCue, releaseUnspokenSpeech, restoreMoodState,
  serializeMoodState, type MoodEvent, type MoodParameters, type MoodState,
} from '../shared/foundation/mood';
import { moveMoodTimes } from '../shared/foundation/mood-clock';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 1, 9);

async function folder(run: (directory: string, file: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-saved-'));
  try { await run(directory, path.join(directory, 'mood-state.json')); } finally { await rm(directory, { recursive: true, force: true }); }
}
/** A start of the app on this folder at this hour. */
async function open(directory: string, clock: { now: number; since?: number }): Promise<MoodHost> {
  const host = new MoodHost(directory, () => {}, () => clock.now, { fatigueClock: { monotonicMs: () => clock.since ?? clock.now - T0 + DAY, wallMs: () => clock.now, localMinute: () => 9 * 60 } });
  await assert.doesNotReject(host.load(), 'the file is read');
  return host;
}
/** A mood she could have been left in, as the file has it. */
function lived(): Record<string, unknown> {
  let state = applyMoodEvent(createMoodState(T0), { type: 'chat', id: 'c1', topic: 'music', context: 'support', delta: { D: 4, O: 9 }, reason: '一起听歌' }, T0 + MINUTE);
  state = applyMoodEvent(state, { type: 'rua', id: 'r1', effectiveMs: 5_000 }, T0 + 2 * MINUTE);
  return JSON.parse(JSON.stringify(serializeMoodState(state)));
}
const row = (characterId: string, state: unknown = lived(), parameters: unknown = DEFAULT_MOOD_PARAMETERS) => ({ characterId, parameters, state });
const fileOf = (...profiles: unknown[]) => JSON.stringify({ version: 1, profiles });
const asideOf = async (directory: string) => (await readdir(directory)).filter(name => name.startsWith('mood-state.json.unreadable-'));
/** The one copy kept beside the file is the file as it was. */
async function keptAs(directory: string, before: string): Promise<void> {
  const kept = await asideOf(directory);
  assert.equal(kept.length, 1, 'one copy is kept');
  assert.equal(await readFile(path.join(directory, kept[0]!), 'utf8'), before);
}

test('thirty-one lines of hers nobody answered: the next start has everyone\'s mood, the count included, and goes on saving', async () => {
  await folder(async directory => {
    const clock = { now: T0 }, host = await open(directory, clock);
    host.activate('b'); host.event({ type: 'chat', id: 'hello', delta: { O: 12 } });
    host.activate('a');
    for (let i = 0; i < 4 * DAY / 5_000 && host.unansweredSpeech() <= 32; i++) { clock.now += 5_000; host.tick(true); } // she may show things; nobody chats, pats or feeds her
    const count = host.unansweredSpeech();
    assert.ok(count > 30, `she spoke ${count} times and nobody answered`);
    await host.flush();
    host.activate('b'); const other = host.get().snapshot.values; // before the next start, in the same moment
    const next = await open(directory, clock);
    next.activate('a');
    assert.equal(next.unansweredSpeech(), count);
    next.activate('b');
    assert.deepEqual(next.get().snapshot.values, other, 'the other one is as she was');
    assert.equal(next.get().storageError, undefined);
    await next.flush();
    assert.deepEqual(await asideOf(directory), [], 'nothing was lost, so nothing is set aside');
  });
});

/** Seeded, so a failure names a run that can be run again. */
function random(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A card anybody may have set: every number somewhere in its range, its ends more often than not. */
function card(roll: () => number): MoodParameters {
  const p = structuredClone(DEFAULT_MOOD_PARAMETERS), end = (low: number, high: number) => { const r = roll(); return r < 0.3 ? low : r < 0.6 ? high : low + (high - low) * roll(); };
  for (const c of MOOD_CHANNELS) { p.baseline[c] = end(5, 95); p.sensitivity[c] = end(0, 4); }
  p.freshness.retention = end(0, 1); p.freshness.floor = end(0, 1);
  p.boredom.perMinute = end(0, 20); p.longing.perHour = end(0, 60); p.longing.graceMs = end(0, 48 * HOUR);
  p.frequency.speechPerHour = Math.round(end(1, 30)); p.frequency.speechIntervalMs = end(30_000, HOUR); p.frequency.motionIntervalMs = end(10_000, HOUR);
  return p;
}

for (const hurt of [false, true]) test(`thousands of random days: after every step the file reads back as it was written (${hurt ? 'with' : 'without'} hurt feelings)`, () => {
  setHurtFeelings(hurt);
  try {
    let most = 0, busiest = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const roll = random(seed), pick = <T>(list: readonly T[]) => list[Math.floor(roll() * list.length)]!;
      let p = seed % 2 ? DEFAULT_MOOD_PARAMETERS : card(roll), now = T0, state = createMoodState(now, p), cue: { id: string; at: number } | null = null;
      for (let step = 0; step < 900; step++) {
        const id = `s${seed}-${step}`, r = roll(), quiet = step % 300 > 140; // stretches in which only she speaks
        now += Math.floor(quiet ? roll() * 3 * MINUTE + 5_000 : r < 0.03 ? roll() * 40 * DAY : r < 0.1 ? roll() * DAY : r < 0.5 ? roll() * 20 * MINUTE : roll() * 5_000);
        const send = (event: MoodEvent) => { state = applyMoodEvent(state, event, now, p); };
        const what = quiet ? 'attention' : pick(['rua', 'food', 'chat', 'appraisal', 'phase', 'attention', 'attention', 'lift', 'blush', 'clock', 'shut', 'card', 'release']);
        const delta = () => Object.fromEntries(MOOD_CHANNELS.map(c => [c, Math.round(roll() * 40 - 20)]));
        if (what === 'rua') send({ type: 'rua', id, effectiveMs: roll() * 5_000 });
        else if (what === 'food') send({ type: 'food', id });
        else if (what === 'chat') send({ type: 'chat', id, delta: delta(), context: pick(MOOD_CONTEXTS), topic: `t${Math.floor(roll() * 60)}`.padEnd(80, 'x'), reason: '因'.repeat(200) });
        else if (what === 'appraisal') { send({ type: 'chat', id: `${id}m` }); send({ type: 'appraisal', id, responseTo: `${id}m`, delta: delta(), context: pick(MOOD_CONTEXTS), reason: '说了重话' }); }
        else if (what === 'phase') send({ type: 'phase', id, phase: pick(['idle', 'rua', 'cheek', 'food-wait']) });
        else if (what === 'attention') {
          if (state.phase !== 'idle') send({ type: 'phase', id: `${id}p`, phase: 'idle' });
          send({ type: 'attention', id, kind: 'speech', touch: pick(['free', 'free', 'capped']), ...(roll() < 0.2 ? { answer: { gapMs: 0, perHour: 30 } } : {}) });
          if (state.cue?.id === id) cue = { id, at: now };
        } else if (what === 'lift') state = applyMoodLift(state, { id, delta: delta(), reason: '有人来过', longingEase: roll() * 40, boredomEase: roll() * 40, relief: roll(), hurt: true, context: pick(MOOD_CONTEXTS) }, now, p);
        else if (what === 'blush') state = raiseBlushCue(state, id, roll(), now, p, roll()) ?? state;
        else if (what === 'clock') { const by = Math.floor((roll() - 0.5) * 60 * DAY); if (now + by > 0) { now += by; state = structuredClone(state); moveMoodTimes(state, by); cue = null; } }
        else if (what === 'shut') state = advanceMood(restoreMoodState(JSON.parse(JSON.stringify(serializeMoodState(state))), now, p), now += Math.floor(roll() * 3 * DAY), { online: false }, p);
        else if (what === 'card' && seed % 2 === 0) { p = card(roll); state = advanceMood(state, now, { online: true }, p); } // as MoodHost does at once
        else if (what === 'release' && cue) state = releaseUnspokenSpeech(state, cue);

        const written = JSON.stringify(serializeMoodState(state));
        let back: MoodState;
        try { back = restoreMoodState(JSON.parse(written), state.updatedAt, p); } catch (error) { return assert.fail(`${id} (${what}) was written and is refused: ${(error as Error).message}`); }
        // A start begins without boredom and without a touch she is answering (mood-touch-answer.ts touchCueAt); all else is what was written.
        // To nine decimals: baseline + (value - baseline) is not always the value itself, in the running app as here.
        const plain = (text: string) => JSON.parse(text, (key, value) => key === 'touchCueAt' ? undefined : typeof value === 'number' ? Math.round(value * 1e9) / 1e9 : value);
        assert.deepEqual(plain(JSON.stringify(serializeMoodState(back))), { ...plain(written), boredom: 0, onlineIdleMs: 0 }, `${id} (${what})`);
        most = Math.max(most, state.unansweredSpeech); busiest = Math.max(busiest, state.speechTimes.length);
      }
    }
    assert.ok(most > 30, `the runs reach past the old limit (${most} unanswered)`);
    assert.equal(busiest, 30, 'and fill the hour of her speech');
  } finally { setHurtFeelings(false); }
});

test('days in the app itself, several characters, closed and opened again: each is as she was left', async () => {
  await folder(async (directory, file) => {
    const roll = random(77), clock = { now: T0, since: DAY }, names = ['one', 'two', 'three'];
    let host = await open(directory, clock);
    for (let day = 0; day < 40; day++) {
      for (let i = 0; i < 12; i++) {
        host.activate(names[Math.floor(roll() * 3)]!);
        const gap = Math.floor(roll() * 3 * HOUR); clock.now += gap; clock.since += gap;
        if (roll() < 0.1) clock.now -= Math.floor(roll() * 2 * DAY); // the computer's clock put back
        const id = `d${day}-${i}`;
        if (roll() < 0.2) host.event({ type: 'chat', id, delta: { O: 5, C: -3 } }); else if (roll() < 0.6) host.promiseAttention();
        host.tick(true);
      }
      await host.flush();
      const written = JSON.parse(await readFile(file, 'utf8')).profiles as { characterId: string; state: MoodState }[];
      host = await open(directory, clock);
      await host.flush();
      const again = JSON.parse(await readFile(file, 'utf8')).profiles as typeof written;
      assert.equal(again.length, written.length, `day ${day}`);
      for (const [index, { characterId, state }] of written.entries()) {
        assert.deepEqual({ id: again[index]!.characterId, at: again[index]!.state.lastInteractionAt, said: again[index]!.state.unansweredSpeech, ids: again[index]!.state.recentEventIds },
          { id: characterId, at: state.lastInteractionAt, said: state.unansweredSpeech, ids: state.recentEventIds }, `day ${day}, ${characterId}`);
      }
    }
    assert.deepEqual(await asideOf(directory), []);
  });
});

/** Files of older versions, and numbers past their range: each keeps her mood. */
const without = (...keys: string[]) => { const state = lived(); for (const key of keys) delete state[key]; return state; };
const FILES: Readonly<Record<string, unknown>> = {
  'before blushes': without('lastBlushAt'), 'before longing was eased': without('longingEase'), 'before touch answers': without('touchAnswers', 'lastTouchAnswerAt'),
  'no list of messages': without('recentChatIds', 'appraisedChatIds'), 'no count of her own lines': without('unansweredSpeech', 'speechTimes'),
  '500 unanswered lines': { ...lived(), unansweredSpeech: 500 }, 'an unanswered count below nothing': { ...lived(), unansweredSpeech: -2 },
  '31 lines this hour': { ...lived(), speechTimes: Array(31).fill(T0) }, '40 touch answers': { ...lived(), touchAnswers: Array(40).fill(T0) },
  'longing eased by 144': { ...lived(), longing: 88, longingEase: 144 }, 'longing 101': { ...lived(), longing: 101 }, 'boredom 100.0000001': { ...lived(), boredom: 100.0000001 },
  'closeness 100.4, tension below 0': { ...lived(), values: { ...(lived().values as object), D: 100.4, C: -0.1 } },
  '300 events': { ...lived(), recentEventIds: Array.from({ length: 300 }, (_, i) => `e${i}`) }, '70 messages': { ...lived(), recentChatIds: Array.from({ length: 70 }, (_, i) => `m${i}`) },
  'a long event name': { ...lived(), recentEventIds: ['x'.repeat(400)] }, 'a long reason': { ...lived(), reason: { text: '长'.repeat(500), at: T0, context: 'support', eventId: 'c1' } },
  'a reason in a context of later': { ...lived(), reason: { text: '好', at: T0, context: 'later', eventId: 'c1' } },
  '40 sources': { ...lived(), freshness: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`chat:${i}`, { doses: 1, lastEventAt: T0 + i, recoveredAt: T0 + i }])) },
  'a source of later': { ...lived(), freshness: { song: { doses: 1, lastEventAt: T0, recoveredAt: T0 } } }, 'freshness 65': { ...lived(), freshness: { rua: { doses: 65, lastEventAt: T0, recoveredAt: T0 } } },
  'she last spoke at no time a clock can show': { ...lived(), lastSpeechAt: 1e300 }, 'she last spoke before time began': { ...lived(), lastSpeechAt: -5 },
};
for (const [name, state] of Object.entries(FILES)) test(`a file with ${name}: her mood and the other one's come back`, async () => {
  await folder(async (directory, file) => {
    await writeFile(file, fileOf(row('gene', state), row('mumi')));
    const clock = { now: T0 + 3 * MINUTE }, host = await open(directory, clock);
    host.activate('gene');
    const values = (state as MoodState).values, seen = host.get().snapshot;
    for (const c of MOOD_CHANNELS) assert.ok(Math.abs(seen.values[c] - Math.min(100, Math.max(0, values[c]))) < 6, `${c}: ${seen.values[c]}, saved ${values[c]}`);
    assert.ok(seen.values.O > 55, 'not the calm she begins with');
    assert.ok(Object.values(seen).every(value => typeof value !== 'number' || Number.isFinite(value)));
    host.activate('mumi');
    assert.equal(host.get().storageError, undefined);
    await host.flush();
    assert.equal(JSON.parse(await readFile(file, 'utf8')).profiles.length, 2);
    assert.deepEqual(await asideOf(directory), []);
  });
});

test('a time no clock can show does not keep her silent for good: a day later she may speak', () => {
  for (const bad of [{ lastSpeechAt: 1e300 }, { lastSpeechAt: Number.MAX_SAFE_INTEGER }, { updatedAt: 1e300, lastSpeechAt: 1e300 }]) {
    const back = restoreMoodState({ ...lived(), ...bad }, T0 + HOUR), later = applyMoodEvent(back, { type: 'attention', id: 'hello', kind: 'speech', welcome: true }, T0 + 25 * HOUR);
    assert.equal(later.cue?.id, 'hello', JSON.stringify(bad));
  }
});

/** Not her mood any more. */
const BROKEN: Readonly<Record<string, unknown>> = {
  'a word for closeness': { ...lived(), values: { D: 50, O: '71', E: 50, N: 50, C: 50 } }, 'no numbers': { ...lived(), values: undefined }, 'one number missing': { ...lived(), values: { D: 1, O: 2, E: 3, N: 4 } },
  'no time': { ...lived(), updatedAt: null }, 'nothing at all': null, 'another version': { ...lived(), version: 2 }, 'a word for the count': { ...lived(), unansweredSpeech: 'many' }, 'freshness as a list': { ...lived(), freshness: [] },
  'touch answers as a word': { ...lived(), touchAnswers: 'x' },
};
for (const [name, state] of Object.entries(BROKEN)) test(`one character's mood is broken (${name}): only she begins again, and the file as it was is kept`, async () => {
  await folder(async (directory, file) => {
    const before = fileOf(row('gene', state), row('mumi'));
    await writeFile(file, before);
    const clock = { now: T0 + 3 * MINUTE }, host = await open(directory, clock);
    assert.deepEqual(await asideOf(directory), [], 'reading alone changes nothing');
    host.activate('mumi');
    assert.ok(host.get().snapshot.values.O > 55, 'the other one is as she was');
    host.activate('gene');
    assert.equal(host.get().snapshot.values.O, 50);
    assert.equal(host.get().storageError, undefined);
    await host.flush(); await host.flush();
    await keptAs(directory, before);
    const next = await open(directory, clock);
    next.activate('mumi'); assert.ok(next.get().snapshot.values.O > 55);
    await next.flush();
    assert.equal((await asideOf(directory)).length, 1);
  });
});

test('a row without a name, or a second one of the same name: the others stay, the first of the two counts', async () => {
  await folder(async (directory, file) => {
    const before = fileOf({ parameters: DEFAULT_MOOD_PARAMETERS, state: lived() }, 'x', row('../up'), row('gene'), row('gene', { ...lived(), values: { D: 1, O: 1, E: 1, N: 1, C: 1 } }), row('mumi'));
    await writeFile(file, before);
    const host = await open(directory, { now: T0 + 3 * MINUTE });
    for (const id of ['gene', 'mumi']) { host.activate(id); assert.ok(host.get().snapshot.values.O > 55, id); }
    await host.flush();
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).profiles.map((one: { characterId: string }) => one.characterId), ['gene', 'mumi']);
    await keptAs(directory, before);
  });
});

test('bad card numbers in the file cost no mood: each good one is kept, a bad one is the usual one, and the file as it was is kept', async () => {
  const card = structuredClone(DEFAULT_MOOD_PARAMETERS) as MoodParameters & Record<string, unknown>;
  card.boredom.lookAt = 80; card.boredom.motionAt = 90; card.boredom.speechAt = 95; card.baseline.O = 60; card.fastThreshold = 9;
  const raw = JSON.parse(JSON.stringify(card)); raw.baseline.D = 'fifty'; raw.halfLifeMs.N = -1; delete raw.intensity.text; raw.later = { x: 1 };
  await folder(async (directory, file) => {
    const before = fileOf(row('gene', lived(), raw), row('mumi', lived(), null));
    await writeFile(file, before);
    const host = await open(directory, { now: T0 + 3 * MINUTE });
    host.activate('mumi'); assert.ok(host.get().snapshot.values.O > 55); assert.deepEqual(host.get().parameters, DEFAULT_MOOD_PARAMETERS);
    host.activate('gene'); assert.ok(host.get().snapshot.values.O > 55);
    assert.deepEqual(host.get().parameters, card);
    await host.flush();
    await keptAs(directory, before);
  });
});

test('no copy can be made: nothing is written over the file, she is told so in the panel, and the next save tries again', async t => {
  await folder(async (directory, file) => {
    const before = fileOf(row('gene', null), row('mumi'));
    await writeFile(file, before);
    const host = await open(directory, { now: T0 + 3 * MINUTE });
    host.activate('gene');
    const keep = t.mock.method(UnreadableSidecar.prototype, 'keep', async () => { throw new Error(UNREADABLE_SIDECAR_SAVE_REFUSED); });
    await assert.rejects(host.flush());
    assert.equal(await readFile(file, 'utf8'), before);
    assert.ok(host.get().storageError);
    keep.mock.restore();
    await host.flush();
    assert.equal(host.get().storageError, undefined);
    await keptAs(directory, before);
    await copyFile(path.join(directory, (await asideOf(directory))[0]!), file); // and what was kept is a file she opens again
    (await open(directory, { now: T0 + 4 * MINUTE })).activate('mumi');
  });
});
