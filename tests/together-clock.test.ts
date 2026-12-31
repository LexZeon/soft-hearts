// What the two of you have going keeps its own times too: the secret signals, the half gesture, what she hands you, rock paper scissors, 「带我去」,
// her folder and the snack just fed. They read her clock and hear when it was set, so nothing of theirs gets older or younger by it
// (docs/claude/2026-12-25-night-clock.md). Made-up values only.
// Reads as text (test-affected selects it): 'electron/wiring/initiative-together-wiring.ts', 'electron/wiring/mood-wiring.ts', 'electron/wiring/secret-signal-wiring.ts', 'electron/wiring/half-gesture-wiring.ts'.
import { RpsLastMatches } from '../electron/initiative/rps/last-match';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import ts from 'typescript';
import { MoodHost } from '../electron/mood/mood';
import { SecretSignalHost } from '../electron/initiative/secret-signal/host';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
import { HalfGestureHost } from '../electron/initiative/hands/half';
import { HandsStore } from '../electron/initiative/hands/store';
import { GiveHost } from '../electron/initiative/give/host';
import { OurThingsStore } from '../electron/initiative/give/store';
import { RpsHost, type RpsCharacterState } from '../electron/initiative/rps/host';
import { RpsStore } from '../electron/initiative/rps/store';
import { TakeMeThere } from '../electron/initiative/take-me-there';
import { createHands } from '../electron/initiative/hands/wiring';
import { createOwnTime } from '../electron/initiative/own-time/wiring';
import { BodyHoldLedger } from '../shared/actions';
import { KeepsakeHost } from '../electron/initiative/her-folder/keepsake';
import { HerOwnFolders } from '../electron/initiative/her-folder/own';
import { FeedRecognitionHost } from '../electron/senses/feed-recognition/host';
import type { GiveEvent } from '../shared/behaviors/give/interface';
import type { HandsOfferEvent } from '../shared/behaviors/hands/interface';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { HANDS_KNOBS } from '../shared/behaviors/hands/knobs';
import { wiringFunction, wiringSource } from './helpers/wiring-source';

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
const START = new Date(2026, 11, 23, 14, 0).getTime();
const tmp = () => mkdtemp(path.join(os.tmpdir(), 'sh-together-clock-'));
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

/** Her real mood clock over a wall clock the test can set; `pass` is real time, with timers of its own that no setting of the clock touches. */
async function her(t: TestContext) {
  const directory = await tmp();
  let up = 10_000_000, off = 0, timers: { at: number; run: () => void }[] = [];
  const mood = new MoodHost(directory, () => {}, () => START + up - 10_000_000 + off, { uptimeMs: () => up });
  t.after(async () => { await settle(); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }).catch(() => {}); }); // a file still in use must not keep what the caller closes after this from being closed
  const clock = () => mood.clock();
  const timing = { set: (run: () => void, ms: number) => { const one = { at: up + Math.max(0, ms), run }; timers.push(one); return one; }, clear: (one: unknown) => { timers = timers.filter(x => x !== one); } };
  const pass = async (ms: number, each?: () => void, step = 250) => {
    for (const end = up + ms; up < end;) {
      up = Math.min(end, up + step);
      for (const one of timers.filter(x => x.at <= up)) { timers = timers.filter(x => x !== one); one.run(); }
      each?.();
      await settle();
    }
  };
  /** The user sets the computer's clock; the app reads hers a second later. */
  const set = async (by: number) => { clock(); off += by; await pass(SEC); clock(); };
  /** The clock is set and nothing has read hers yet. */
  const jump = (by: number) => { off += by; };
  return { mood, clock, timing, pass, set, jump, directory, follow: (part: object) => mood.onClockMoved(part as { clockMoved(by: number): void }) };
}
const usual = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };

for (const [name, by] of [['ahead three hours', 3 * HOUR], ['back an hour', -HOUR]] as const) {
  test(`a knock of a moment ago is still a moment ago with the clock set ${name}`, async t => {
    const told = async (move: number) => {
      const w = await her(t);
      const store = new SecretSignalStore(() => path.join(w.directory, 'secret-signals.json'));
      await store.load();
      const host = new SecretSignalHost({ on: () => true, store, characterId: () => 'gene', now: () => ({ mood: usual, hurt: false, character: null }), free: () => true,
        play: async () => true, answered: () => {}, mood: () => {}, clock: w.clock });
      w.follow(host);
      store.add('gene', { input: 'tap2', act: 'hush-pinky', feel: 'tired', means: '今天有点累', say: '收到。过来。' }, w.clock());
      await host.knocks(2);
      if (move) await w.set(move); else await w.pass(SEC);
      const line = host.chatTurn();
      await store.flush();
      return line;
    };
    assert.equal(await told(by), await told(0));
  });
}

async function half(t: TestContext) {
  const w = await her(t), sent: HandsOfferEvent[] = [];
  const store = new HandsStore({ directory: () => w.directory });
  let wave: (refused?: undefined) => void = () => {};
  const host = new HalfGestureHost({ on: () => true, store, characterId: () => 'gene', her: () => null, recording: () => true, presence: () => ({ presence: 'here' }), ready: () => true,
    hands: { offerHalf: offer => { sent.push({ why: [offer.when], use: offer.use } as unknown as HandsOfferEvent); wave = () => { offer.ended('taken'); offer.back(); }; return true; }, cancel: () => {} },
    moment: () => {}, language: () => 'zh-CN', clock: w.clock, random: () => 0, timers: w.timing });
  w.follow(host);
  await store.load('gene');
  t.after(() => host.dispose());
  return { ...w, host, store, sent, close: () => wave() };
}

test('a hand she is about to hold out still goes out when the clock is set ahead in between', async t => {
  const w = await half(t);
  w.host.replyDone(['half-five'], null);
  await w.set(HOUR);
  await w.pass(10 * SEC, () => w.host.tick());
  assert.equal(w.sent.length, 1);
});

test('the half she holds out and the hand you closed keep how long ago they were', async t => {
  const w = await half(t);
  w.host.replyDone(['half-five'], null);
  await w.pass(10 * SEC, () => w.host.tick());
  w.close();
  await w.pass(SEC);
  const before = w.host.turnLine(null), open = w.store.ours('gene').open!.at, at = w.clock();
  await w.set(3 * HOUR);
  assert.equal(w.host.turnLine(null), before, 'just now is still just now, and the last reach as long ago');
  assert.equal(w.clock() - w.store.ours('gene').open!.at, at - open + SEC, 'the open half is as old as it was');
  await w.store.settled();
  const file = JSON.parse(await readFile(path.join(w.directory, 'hands', 'gene.json'), 'utf8'));
  assert.equal(file.ledger.ours.open.at, w.store.ours('gene').open!.at, 'and the file says the same');
});

async function give(t: TestContext) {
  const w = await her(t), sent: GiveEvent[] = [];
  const store = new OurThingsStore({ directory: () => w.directory });
  await store.load('gene');
  const host = new GiveHost({ store, enabled: () => true, mood: () => ({ values: { D: 50, O: 75, E: 50, N: 50, C: 50 }, baseline: { D: 50, O: 50, E: 50, N: 50, C: 50 }, evidence: undefined, longing: 0, A: 0.2 }),
    user: () => ({ localMinute: 14 * 60, tired: false, stillMinutes: 1 }), pictureHere: () => false, specialDay: () => false, send: event => { sent.push(event); return true; }, moment: () => {},
    recording: () => true, thumb: () => null, clock: w.clock, random: () => 0.5, timers: w.timing });
  w.follow(host);
  return { ...w, host, store, sent };
}

test('what she was about to hand you is still hers to hand over after the clock is set ahead', async t => {
  const w = await give(t);
  assert.ok(w.host.peek('gene'));
  await w.set(HOUR);
  w.host.delivered('gene', 'cue-1', '给你。');
  await settle();
  assert.equal(w.sent.filter(event => event.type === 'offer').length, 1);
});

test('how long since she last handed you something is the same after the clock is set, in the file too', async t => {
  const w = await give(t);
  w.host.peek('gene');
  w.host.delivered('gene', 'cue-1', '给你。');
  await settle();
  const last = w.store.ledger('gene')!.lastAt!;
  await w.set(-2 * HOUR);
  await w.store.idle();
  assert.equal(w.store.ledger('gene')!.lastAt, last - 2 * HOUR);
  assert.equal(JSON.parse(await readFile(path.join(w.directory, 'our-things', 'gene.json'), 'utf8')).ledger.lastAt, last - 2 * HOUR);
});

async function rps(t: TestContext) {
  const w = await her(t);
  const store = new RpsStore({ file: () => path.join(w.directory, 'rps.json'), now: w.clock });
  await store.load();
  const character: RpsCharacterState = { id: 'gene', persona: '角色：基恩', parameters: DEFAULT_MOOD_PARAMETERS,
    snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' };
  const host = new RpsHost({ store, character: () => character, visible: () => true, recording: () => true, localDate: () => '2026-12-23', publish: () => {}, mood: () => {},
    chatBusy: () => false, clock: w.clock, random: () => 0.3, voiceRandom: () => 0.99, timers: w.timing });
  w.follow(host);
  t.after(async () => { host.dispose(); await store.flush(); });
  return { ...w, host, store };
}

test('a round of rock paper scissors waiting for your hand does not time out because the clock was set', async t => {
  const w = await rps(t);
  w.host.chatTurn('r1', '来玩猜拳吧');
  w.host.chatDone('r1', true);
  await w.pass(2 * SEC);
  const view = w.host.view()!;
  assert.equal(view.accepting, true);
  await w.set(HOUR);
  assert.equal(w.host.throwHand({ gameId: view.id, round: view.round, hand: 'rock', source: 'click' }), 'accepted');
});

test('how long ago the last game was stays the same after the clock is set', () => {
  const last = new RpsLastMatches(), record = { rounds: [], result: 'none' } as unknown as Parameters<RpsLastMatches['note']>[1];
  const at = 1_800_000_000_000;
  last.note('gene', record, 'quit', at, 0);
  last.clockMoved(3 * HOUR);
  assert.match(last.take('gene', 0, at + 3 * HOUR, 'zh-CN')!, /上一局（刚才）/);
});

test('she does not ask you to play again just because the clock was set ahead', async t => {
  const w = await rps(t);
  w.host.invited('gene');
  w.host.cancel();
  assert.equal(w.host.inviteEligible('gene', true), false, 'she just asked');
  await w.set(5 * HOUR);
  assert.equal(w.host.inviteEligible('gene', true), false);
  assert.equal(w.store.invites()[0]!.at, w.clock() - 2 * SEC + SEC, 'asked a second ago on the clock as it stands');
});

test('「带我去」 still takes you there after the clock is set ahead', async t => {
  const w = await her(t), opened: string[] = [];
  const go = new TakeMeThere({ send: () => {}, open: destination => { opened.push(destination); }, now: w.clock, id: () => 'offer-1' });
  w.follow(go);
  const view = go.offer(go.beginTurn('开一下屏幕共享'), 7, false)!;
  await w.set(HOUR);
  assert.equal(go.go(7, { offerId: view.offerId, destination: view.destination }), true);
  assert.equal(opened.length, 1);
});

test('a line she holds about something she left is still held after the clock is set; a special day keeps its date', async t => {
  const w = await her(t), file = path.join(w.directory, 'her-keepsakes.json');
  const tell = { id: 't1', text: '去我的文件夹看看', from: START - MIN, until: START + HOUR, kind: 'mention', ledger: null };
  const day = { id: 't2', text: '生日快乐', from: START - MIN, until: START + HOUR, kind: 'special', ledger: 'x|y|2026' };
  await writeFile(file, JSON.stringify({ v: 1, characters: { gene: { special: 0, occasional: 1, tell }, mumi: { special: 1, occasional: 0, tell: day } }, specials: {} }));
  const keep = new KeepsakeHost({ folder: { beginKeepsake: () => ({}) } as never, file: () => file, characterId: () => 'gene', recordingTexts: () => [], persona: () => '', moodWords: () => '',
    personality: () => ({}), calm: () => false, ask: async () => '', now: w.clock });
  w.follow(keep);
  await keep.load();
  assert.equal(keep.peek('gene'), 'tell');
  await w.set(3 * HOUR);
  assert.equal(keep.peek('gene'), 'tell');
  await keep.idle();
  const saved = JSON.parse(await readFile(file, 'utf8')).characters;
  assert.equal(saved.gene.tell.until, START + HOUR + 3 * HOUR);
  assert.equal(saved.mumi.tell.until, START + HOUR, 'a date on the calendar stays');
});

test('her own folder: the answer she has not said yet, and the pause before she asks again, keep their length', async t => {
  const w = await her(t), file = path.join(w.directory, 'her-own-folders.json');
  await writeFile(file, JSON.stringify({ v: 1, allowAsk: true, chars: { gene: { state: 'declined', reply: { answer: 'no', phase: 'waiting', at: START } } } }));
  const own = new HerOwnFolders({ profileDirectory: () => w.directory, characterId: () => 'gene', characterName: () => 'x', changed() {}, days: () => 3, language: () => 'zh-CN',
    dayKey: () => '2026-12-23', night: () => false, userState: () => null, unbound: () => false, upset: () => false, now: w.clock } as never);
  w.follow(own);
  await own.load();
  assert.ok(own.replyMoment('gene'));
  assert.ok(own.askMoment('mumi'), 'she may ask');
  await w.set(5 * HOUR);
  assert.equal(own.live('own-folder-reply', 'gene'), true);
  assert.equal(own.askMoment('mumi'), null, 'asked a second ago');
});

test('a snack just fed is still just fed after the clock is set, and her line about it still comes', async t => {
  const w = await her(t), published: string[] = [];
  let free = false;
  let food = { sessionId: 'pet-1-3', characterId: 'gene', at: 0, delta: null }; // no-pet-ok: the session id format of a bite
  const host: FeedRecognitionHost = new FeedRecognitionHost({
    store: { recognize: true, note: () => 0, fed: () => [], last: () => null },
    acceptedFood: () => food, character: () => ({ id: 'gene', persona: '你是小桃。', language: '' }), moodLabel: () => '愉快', moodContext: () => '', moodPhase: () => 'idle', lift: () => {},
    identity: () => 'scope', shrink: () => ({ dataUrl: 'data:image/jpeg;base64,AA==', width: 1, height: 1, bytes: 1 }),
    recognize: async () => '{"edible":true,"name":"草莓蛋糕","category":"甜点","liking":"爱吃","summary":"是一块草莓蛋糕"}', line: async () => JSON.stringify({ text: '好甜。' }), available: () => true, recording: () => true, free: () => free,
    publish: message => { published.push(message.text); queueMicrotask(() => host.done(true, { id: message.id, shown: true })); return true; }, speechStyle: () => {}, archive: async () => {},
    clock: w.clock, timers: w.timing });
  w.follow(host);
  t.after(() => host.dispose());
  food = { ...food, at: w.clock() };
  assert.equal(await host.accept(true, { sessionId: 'pet-1-3', image: new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }), true); // no-pet-ok: the session id format of a bite
  await w.pass(3 * SEC);
  assert.equal(host.recentFoodName('gene'), '草莓蛋糕');
  const line = host.momentLine('gene');
  await w.set(HOUR);
  assert.equal(host.recentFoodName('gene'), '草莓蛋糕');
  assert.equal(host.momentLine('gene'), line);
  free = true;
  await w.pass(2 * SEC);
  assert.deepEqual(published, ['好甜。']);
});

test('the wiring: all of them read her clock, and attachMood tells each of them when it was set', () => {
  const told: string[] = [], part = (name: string) => ({ clockMoved: (by: number) => { told.push(`${name}:${by}`); } });
  const env = { rps: { host: part('rps') }, feeding: { host: { clockMoved: () => { throw new Error('one of them fails'); } } }, takeMeThere: part('take'), herFolder: part('folder'), keepsake: part('keepsake'),
    give: { host: part('give') }, secretSignals: part('signals'), hands: { host: part('hands') }, ownTime: part('own'), halfClockMoved: (by: number) => part('half').clockMoved(by) };
  const code = ts.transpileModule(`${wiringFunction('togetherClockMoved')}\ntogetherClockMoved(7);`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText.replace(/^export /gmu, '');
  new Function('__env', `with (__env) { ${code} }`)(env);
  assert.deepEqual(told.map(row => row.split(':')[0]).sort(), ['folder', 'give', 'half', 'hands', 'keepsake', 'own', 'rps', 'signals', 'take']);
  assert.match(wiringFunction('attachMood'), /togetherClockMoved\(by\)/u);
  const text = wiringSource();
  for (const passed of [/createRps\(\{ clock: herClock,/u, /createFeedRecognition\(\{ clock: herClock,/u, /new TakeMeThere\(\{ now: herClock,/u, /new HerFolderHost\(\{ now: herClock,/u,
    /createKeepsake\(\{ now: herClock,/u, /createGive\(\{ clock: herClock,/u, /createHands\(\{ clock: herClock,/u, /createOwnTime\(\{ now: herClock,/u, /new SecretSignalHost\(\{\s*clock: \(\) => needs\.companion\?\.mood\.clock\(\) \?\? Date\.now\(\),/u,
    /new HalfGestureHost\(\{\s*clock: \(\) => needs\.companion\?\.mood\.clock\(\) \?\? Date\.now\(\),/u])
    assert.match(text, passed);
});

// The reach of her hand and her own time (2026-12-26): the same clock. Through the parts' own makers, so a clock not passed on shows.
/** Her hands as the app makes them, with the half gesture beside them on the same ledger (as wired: it tells the ledger of a set clock). */
async function hands(t: TestContext) {
  const w = await her(t), sent: { type: string; use?: string }[] = [], body = new BodyHoldLedger();
  // no-pet-ok: the wiring's existing name, petSender
  const made = createHands({ directory: () => w.directory, petSender: () => 1, clock: w.clock, random: () => 0, timers: w.timing, body,
    enabled: () => true, free: () => true, characterId: () => 'gene', mood: () => ({ values: usual, baseline: usual, A: 0.2 }),
    send: event => { sent.push(event); return true; }, moment: () => {}, recording: () => true });
  const beside = new HalfGestureHost({ on: () => true, store: made.store, characterId: () => 'gene', her: () => null, recording: () => true, presence: () => ({ presence: 'here' }), ready: () => true,
    hands: { offerHalf: () => false, cancel: () => {} }, moment: () => {}, language: () => 'zh-CN', clock: w.clock, random: () => 0, timers: w.timing });
  w.follow(made.host); w.follow(beside);
  await made.store.load('gene');
  t.after(async () => { made.dispose(); beside.dispose(); await made.store.settled(); });
  const offers = () => sent.filter(event => event.type === 'offer').length;
  /** One high five, taken, her hand back. */
  const highFive = async () => {
    made.host.gameEnded('her'); await w.pass(2 * SEC);
    const id = made.host.current()?.id;
    if (id) { made.host.answer(true, { id, outcome: 'taken' }); made.host.answer(true, { id, back: true }); }
    await settle();
  };
  return { ...w, ...made, body, sent, offers, highFive };
}

for (const [name, by] of [['back three hours', -3 * HOUR], ['ahead five hours', 5 * HOUR]] as const) {
  test(`the gap between two high fives is as long with the clock set ${name}`, async t => {
    const w = await hands(t);
    await w.highFive();
    assert.equal(w.offers(), 1);
    await w.set(by);
    await w.highFive();
    assert.equal(w.offers(), 1, 'too soon, as without the clock set');
    await w.pass(HANDS_KNOBS.highFive.gapMs);
    await w.highFive();
    assert.equal(w.offers(), 2, 'the gap has passed');
    await w.store.settled();
    const saved = JSON.parse(await readFile(path.join(w.directory, 'hands', 'gene.json'), 'utf8')).ledger;
    assert.ok(saved.lastHighFiveAt <= w.clock() && w.clock() - saved.lastHighFiveAt < MIN, 'saved as a time of the clock as it stands');
  });
}

test('a reach that is itself the first to read her clock after it was set counts the gap right', async t => {
  const w = await hands(t);
  await w.highFive();
  w.jump(-3 * HOUR);
  await w.pass(HANDS_KNOBS.highFive.gapMs);
  await w.highFive();
  assert.equal(w.offers(), 2);
});

test('your resting mouse waiting for her walk to end is still waiting with the clock set ahead', async t => {
  const w = await hands(t);
  w.body.begin({ id: 'walk', kind: 'walk', source: 'own', yield: () => {} });
  assert.equal(w.host.request(true, { use: 'hold' }), false, 'she is walking');
  await w.set(HOUR);
  w.body.end('walk');
  assert.equal(w.offers(), 1);
});

test('a hand she is holding stays held however the clock is set', async t => {
  const w = await hands(t);
  assert.equal(w.host.request(true, { use: 'hold' }), true);
  w.host.answer(true, { id: w.host.current()!.id, outcome: 'taken' });
  await w.set(5 * HOUR); await w.set(-9 * HOUR);
  assert.equal(w.host.current()?.taken, true);
});

async function ownTime(t: TestContext) {
  const w = await her(t);
  let made = 0;
  const host = createOwnTime({ folder: { attachOwnTime: () => {}, beginKeepsake: () => ({}), refresh: () => {} } as never,
    keepsake: { attachOwnTime: () => {}, writeOwn: async () => { made++; return { ok: true, name: 'a.md', disposition: 'private', usage: null }; } } as never,
    directory: () => w.directory, characterId: () => 'gene', language: () => 'zh-CN', personality: () => ({}), talk: () => undefined, now: w.clock,
    live: { exiting: () => false, asleep: () => false, chatting: () => false, userBusy: () => false, limitHit: () => false, callsInFlight: () => 0, speechBusy: () => false },
    confirmRaise: async () => true, changed: () => {} });
  w.follow(host);
  await host.load();
  await host.setQuota('small', 'confirmed');
  const nextAt = async () => { await host.idle(); return JSON.parse(await readFile(path.join(w.directory, 'her-own-time.json'), 'utf8')).characters.gene.nextAt as number; };
  return { ...w, host, nextAt, made: () => made };
}

for (const [name, by] of [['back three days', -72 * HOUR], ['ahead three days', 72 * HOUR]] as const) {
  test(`the wait before her next piece of her own is as long with the clock set ${name}`, async t => {
    const w = await ownTime(t);
    await w.host.tick(); // the first look draws the wait
    const left = (await w.nextAt()) - w.clock();
    assert.ok(left > HOUR);
    await w.set(by);
    await w.host.tick();
    assert.equal((await w.nextAt()) - w.clock(), left - SEC, 'as long as it was');
    assert.equal(w.made(), 0, 'nothing is made early');
  });
}

test('a night asleep still counts toward her next piece', async t => {
  const w = await ownTime(t);
  await w.host.tick();
  await w.pass(HOUR * 40, undefined, 4 * HOUR); // the computer's two clocks move together
  await w.host.tick(); await w.host.idle();
  assert.equal(w.made(), 1);
});
