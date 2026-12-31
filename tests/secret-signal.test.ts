// 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md): agreeing on one, knocking, her answer, what is written, forgetting, and off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  chooseSignalAnswer, inputOfKnocks, KnockCounter, parseSignalMarker, readSecretSignalCue, SECRET_SIGNAL_KNOBS, secretSignalOn, signalRoom, signalSentence,
  type SecretSignalCue, type SignalNow,
} from '../shared/behaviors/secret-signal';
import { readReactionStageCue } from '../shared/behaviors/reactions/stage';
import { earlyFeature, setEarlyOn } from '../shared/foundation/early-features';
import { MOOD_MOMENTS } from '../shared/foundation/mood-moments';
import { SpeechBeatFilter } from '../shared/behaviors/speech-beats/choose';
import { SecretSignalHost } from '../electron/initiative/secret-signal/host';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
// no-pet-ok: existing names
import { companionTapEvent, petPullEvent as pullEvent } from '../electron/mood/touch/pet-touch';
import { acceptKnocks, companionKnocks } from '../electron/mood/touch/knocks';
import type { HerMood } from '../shared/mood/reading';

const MARK = 'signal|when=tap2|do=hush-pinky|feel=tired|means=今天有点累|say=收到。过来。';
const usual: HerMood = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
const plain: SignalNow = { mood: usual, hurt: false, character: { shy: 50, lively: 50, restrained: 50, clingy: 50 } };
const mid = () => 0.5;
/** A turn of yours that she answered: what she was told is told. */
const turn = (host: SecretSignalHost) => { const lines = host.chatTurn(); host.takeMarkers([]); return lines; };

async function rig(options: { on?: boolean; free?: boolean; played?: boolean; said?: boolean; now?: SignalNow } = {}) {
  const state = { on: true, free: true, played: true, said: true, at: Date.UTC(2026, 11, 23, 8), id: 'her-a', ...options };
  const store = new SecretSignalStore(() => path.join(tmpdir(), 'none', `${Math.random()}`, 'x.json'), async () => {}, (() => { let n = 0; return () => `s${++n}`; })());
  await store.load();
  const cues: SecretSignalCue[] = [], moods: string[] = [], answered: string[] = [];
  const host = new SecretSignalHost({ on: () => state.on, store, characterId: () => state.id, now: () => options.now ?? { mood: usual, hurt: false, character: null }, free: () => state.free,
    play: async (cue, said) => { cues.push(cue); if (state.played && state.said) setImmediate(said); return state.played; }, answered: id => { answered.push(id); }, mood: (kind, id) => { moods.push(`${id}:${kind}`); }, clock: () => state.at, random: mid, newId: () => 'x' });
  return { state, store, host, cues, moods, answered };
}

test('knocks: two, three or four quick ones then stillness; a single tap, five, a slow pair, a drag in the middle are nothing', () => {
  const heard: number[] = [];
  let now = 0, due: { at: number; run: () => void } | null = null;
  const counter = new KnockCounter(n => heard.push(n), { set: (run, ms) => (due = { at: now + ms, run }), clear: handle => { if (due === handle) due = null; } });
  const wait = (ms: number) => { const until = now + ms; if (due && due.at <= until) { const { run, at } = due; now = at; due = null; run(); } now = until; };
  const tap = (gap = 180) => { counter.down(now); wait(70); counter.knock(now); wait(gap); };
  tap(); tap(900); assert.deepEqual(heard, [2]);
  tap(); tap(); tap(900); assert.deepEqual(heard, [2, 3]);
  tap(900); assert.equal(heard.length, 2, 'one tap is a tap');
  tap(700); tap(900); assert.equal(heard.length, 2, 'too far apart: two taps, not a pair');
  for (let i = 0; i < 3; i++) tap(); tap(900); assert.deepEqual(heard, [2, 3, 4]);
  for (const many of [5, 9]) { for (let i = 1; i < many; i++) tap(); tap(900); assert.equal(heard.length, 3, 'one too many is not the four, poking her all over is nothing'); assert.equal(inputOfKnocks(many), null); }
  tap(); counter.down(now); counter.cancel(); wait(900); assert.equal(heard.length, 3, 'the second one became a drag or a pinch');
  tap(); counter.down(now); wait(400); counter.knock(now); wait(900); assert.deepEqual(heard.slice(3), [2], 'a press under way is waited for');
});

test('her mark: read when closed and whole, her two phrases cleaned; anything odd is nothing; it never shows in her words', () => {
  assert.deepEqual(parseSignalMarker(MARK), { kind: 'set', spec: { input: 'tap2', act: 'hush-pinky', feel: 'tired', means: '今天有点累', say: '收到。过来。' } });
  assert.deepEqual(parseSignalMarker('signal|drop=2'), { kind: 'drop', which: 2 });
  const loose = parseSignalMarker('signal|when=tap3|do=dance|feel=sleepy|means=想你|say=我也是');
  assert.ok(loose?.kind === 'set' && loose.spec.act === 'hush-pinky' && loose.spec.feel === 'other', 'a hand or a feeling in a word of her own does not lose the agreement');
  for (const bad of ['', 'alarm|in=5m', 'signal', 'signal|when=tap9|means=a|say=b', 'signal|when=tap2|means=a', 'signal|when=tap2|say=b', 'signal|when=tap2|means=a|say=b|run=c', 'signal|drop=1|when=tap2',
    'signal|when=tap2|when=tap3|means=a|say=b', null]) assert.equal(parseSignalMarker(bad), null, String(bad));
  const filter = new SpeechBeatFilter();
  const shown = filter.push(`好。那我也回你一个，不许告诉别人。⟪${MARK}⟫`);
  filter.end?.();
  assert.ok(!JSON.stringify(shown).includes('tap2'));
});

test('two agreed in one reply: a grey line for each, not only the last (the real model did this)', async () => {
  const { host } = await rig();
  assert.equal(host.takeMarkers([MARK, 'signal|when=tap3|do=nod|feel=happy|means=今天过得特别好|say=真好']),
    '（你们约好了一个暗号：敲两下）\n（你们约好了一个暗号：敲三下）');
});

test('agreed, then used: the kept line, no model, her mood once, and her next turn knows', async () => {
  const { host, cues, moods, answered, state } = await rig();
  assert.equal(host.takeMarkers([MARK]), '（你们约好了一个暗号：敲两下）');
  assert.match(turn(host), /1）用户敲两下＝「今天有点累」，你回「收到。过来。」/u);
  assert.equal(await host.knocks(3), false, 'not agreed: an ordinary touch');
  assert.equal(answered.length, 0);
  assert.equal(await host.knocks(2), true);
  assert.equal(cues[0].line, '收到。过来。');
  assert.deepEqual(cues[0].steps.filter(s => s.do === 'hush' || s.do === 'pinky').map(s => s.do), ['hush', 'pinky']);
  assert.deepEqual(readReactionStageCue(cues[0]), cues[0], 'the window takes what the host sends');
  assert.deepEqual(answered, ['her-a'], 'no second line about the same touch');
  assert.deepEqual(moods, ['her-a:secret-signal-care']);
  state.at += 3 * 3_600_000; await new Promise(resolve => setTimeout(resolve, 5));
  const told = turn(host);
  assert.match(told, /3 小时前用户敲两下，对了你们的暗号：「今天有点累」。你当时回了用户「收到。过来。」。/u);
  assert.ok(!/对了你们的暗号/u.test(turn(host)), 'said once');
  assert.equal(host.view().items[0].used, 1);
});

test('she always answers in full, again and again (I-309 B4: how often is told, not cut down); only the mood has a cooldown', async () => {
  const { host, cues, state } = await rig();
  host.takeMarkers([MARK]);
  for (let i = 0; i < 5; i++) { await host.knocks(2); state.at += 20_000; }
  assert.equal(cues.length, 5); assert.ok(cues.every(cue => cue.line === '收到。过来。'));
  assert.equal(cues[1].steps.length, cues[0].steps.length);
  state.at += 30 * 3_600_000;
  assert.match(turn(host), /小时前用户敲两下.*（从30 小时前起一共 5 次）/u, 'told until told once, however long ago');
  assert.ok(MOOD_MOMENTS['secret-signal'].cooldownMs >= 30 * 60_000 && MOOD_MOMENTS['secret-signal'].perDay === 4 && MOOD_MOMENTS['secret-signal-care'].group === 'secret-signal');
});

test('she cannot now, or the window did not play it: no mood is written, and her next turn says she had not answered', async () => {
  for (const options of [{ free: false }, { played: false }]) {
    const { host, moods, cues } = await rig(options);
    host.takeMarkers([MARK]);
    assert.equal(await host.knocks(2), true);
    assert.equal(cues.length, options.free === false ? 0 : 1); assert.deepEqual(moods, []);
    assert.match(turn(host), /你那会儿没能回用户/u);
    await host.knocks(2); await host.knocks(2);
    assert.match(turn(host), /一共 2 次.*最近这一次你没能回用户/u);
  }
  const free = { asleep: false, onScreen: true, contact: false, game: false, call: false, talking: false, typing: false, replying: false, speaking: false, herLine: false };
  assert.equal(signalRoom(free), true); assert.equal(signalRoom({ ...free, onScreen: false }), false);
  for (const key of ['asleep', 'contact', 'game', 'call', 'talking', 'typing', 'replying', 'speaking', 'herLine'] as const) assert.equal(signalRoom({ ...free, [key]: true }), false, key);
});

test('only what she did is told: her hands answered but the line was cut off, she is not told she said it; two different signals before you talk are both told', async () => {
  const { host, state } = await rig({ said: false });
  host.takeMarkers([MARK, 'signal|when=tap3|feel=happy|means=今天很好|say=我也是']);
  await host.knocks(2);
  const cut = turn(host);
  assert.match(cut, /你当时比了手势回用户，那句「收到。过来。」还没来得及说/u); assert.ok(!/你当时回了用户/u.test(cut));
  state.said = true; await host.knocks(2); state.at += 60_000; await host.knocks(3); await host.knocks(2); await new Promise(resolve => setTimeout(resolve, 5));
  const both = turn(host).split('\n').filter(line => /对了你们的暗号/u.test(line));
  assert.equal(both.length, 2); assert.match(both[0], /今天很好.*你当时回了用户「我也是」/u); assert.match(both[1], /一共 2 次.*今天有点累/u);
});

test('three at most, the same knock agreed again takes its place, dropped by the number she was shown, forgotten everywhere, one character\'s own', async () => {
  const { host, state } = await rig();
  const mark = (n: number, means = `意思${n}`) => `signal|when=tap${n}|means=${means}|say=好${n}`;
  host.takeMarkers([mark(2), mark(3)]); host.takeMarkers([mark(4)]);
  assert.equal(SECRET_SIGNAL_KNOBS.max, 3); assert.equal(host.view().items.length, 3);
  host.takeMarkers([mark(2, '换了')]);
  assert.deepEqual(host.view().items.map(i => i.means), ['换了', '意思3', '意思4']);
  host.takeMarkers(['signal|drop=1']);
  assert.deepEqual(host.view().items.map(i => i.input), ['tap3', 'tap4']);
  await host.knocks(3);
  assert.equal(await host.forget(host.view().items[0].id), true);
  assert.equal(await host.knocks(3), false); assert.ok(!/对了你们的暗号/u.test(host.chatTurn()), 'a forgotten one is not told either');
  state.id = 'her-b';
  assert.equal(host.view().items.length, 0); assert.equal(await host.knocks(4), false, 'another character does not know it');
});

test('the page forgets one only while it is the shown character\'s page; an odd request is refused', async () => {
  const { host } = await rig(); host.takeMarkers([MARK]);
  const page = { assertShown: (shown: unknown) => { if (shown !== 'her-a') throw new Error('changed'); }, settled: async () => {} };
  const [one] = (await host.pageCall({ action: 'secret-signals' }, page)).items;
  await assert.rejects(host.pageCall({ action: 'secret-signals', forget: one.id, page: 'her-b' }, page), /changed/u);
  await assert.rejects(host.pageCall({ action: 'secret-signals', forget: '' , page: 'her-a' }, page), /Invalid/u);
  assert.equal(host.view().items.length, 1, 'still agreed');
  assert.deepEqual((await host.pageCall({ action: 'secret-signals', forget: one.id, page: 'her-a' }, page)).items, []);
});

test('off is off: nothing kept, nothing answered, nothing in her turn; the switch is off as shipped and has its one row', async () => {
  const { host, cues, answered, store, state } = await rig();
  host.takeMarkers([MARK]); state.on = false;
  assert.equal(host.takeMarkers(['signal|when=tap3|means=a|say=b']), null); assert.equal(store.list('her-a').length, 1);
  assert.equal(await host.knocks(2), false); assert.equal(host.chatTurn(), ''); assert.deepEqual(host.view(), { on: false, items: [] });
  assert.equal(cues.length + answered.length, 0);
  assert.equal(SECRET_SIGNAL_KNOBS.enabled, false);
  setEarlyOn([]); assert.equal(secretSignalOn(), false);
  setEarlyOn(['secret-signal']); assert.equal(secretSignalOn(), true); setEarlyOn([]);
  assert.equal(earlyFeature('secret-signal')?.apply, 'live');
});

test('her answer follows her mood and her character; at her usual it is the agreed one', () => {
  const at = (now: Partial<SignalNow>, mood: Partial<HerMood> = {}) => chooseSignalAnswer('hush-pinky', { ...plain, ...now, mood: { ...usual, ...mood } }, mid);
  const base = at({}), does = (answer: ReturnType<typeof at>) => answer.steps.map(s => s.do), size = (answer: ReturnType<typeof at>) => answer.steps[0].size;
  assert.deepEqual(does(base), ['hush', 'smile', 'pinky', 'warm']); assert.deepEqual(base.why, []);
  const close = at({}, { O: 80 }), missed = at({}, { M: 90 }), far = at({}, { O: 25 });
  assert.ok(size(close) > size(base) && close.lineAt < base.lineAt, 'close: bigger, sooner'); assert.ok(size(missed) > size(base) && missed.lineAt < base.lineAt, 'missed you: bigger, sooner');
  assert.ok(size(far) < size(base) && far.lineAt > base.lineAt);
  const sleepy = at({}, { A: 0.68 }); assert.deepEqual(does(sleepy), ['slow-blink', 'smile'], 'sleepy: her eyes and the line');
  for (const held of [at({ hurt: true }), at({}, { C: 85 })]) {
    assert.ok(held.steps[0].at > base.steps[0].at + 0.8, 'a beat first'); assert.ok(size(held) < size(base)); assert.ok(held.steps.some(s => s.do === 'pinky'), 'and she still answers');
  }
  const like = (over: object) => at({ character: { shy: 50, lively: 50, restrained: 50, clingy: 50, ...over } });
  assert.equal(does(like({ shy: 80 }))[0], 'look-away'); assert.ok(size(like({ shy: 80 })) < size(base));
  assert.ok(size(like({ lively: 85 })) > size(base) && like({ lively: 85 }).lineAt < base.lineAt);
  assert.ok(!does(like({ restrained: 85 })).includes('pinky') && does(like({ restrained: 85 })).includes('nod'));
  for (const act of ['hush', 'pinky', 'nod', 'hush-pinky'] as const) {
    const answer = chooseSignalAnswer(act, plain, () => 1);
    assert.ok(readSecretSignalCue({ id: 'secret-1', kind: 'secret', steps: answer.steps, line: '好', lineAt: answer.lineAt }), `${act} is a cue the window takes`);
  }
});

test('the store: kept across a restart, an unreadable file is left alone', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'secret-'));
  try {
    const file = path.join(dir, 'secret-signals.json'), spec = { input: 'tap2', act: 'hush', feel: 'tired', means: '累了', say: '过来' } as const;
    const one = new SecretSignalStore(() => file); await one.load();
    one.add('doomed', spec, 5); one.add('kept', spec, 5); one.used('kept', one.list('kept')[0].id, 9); await one.flush();
    const two = new SecretSignalStore(() => file); await two.load();
    assert.deepEqual([two.list('kept')[0].say, two.list('kept')[0].used, two.list('kept')[0].lastAt], ['过来', 1, 9]);
    await writeFile(file, '{broken'); const bad = new SecretSignalStore(() => file); await bad.load();
    assert.equal(bad.add('kept', spec, 5), null);
    const lost = new SecretSignalHost({ on: () => true, store: bad, characterId: () => 'kept', now: () => null, free: () => true, play: async () => true, answered: () => {}, mood: () => {} });
    assert.equal(lost.chatTurn(), '', 'nothing could be kept, so she is not asked to promise anything'); await bad.flush(); assert.equal(await readFile(file, 'utf8'), '{broken');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the app wires her before the profile folder is known: nothing is lost; the first knock after a restart is known; off, the file is not read', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'secret-'));
  try {
    const file = path.join(dir, 'secret-signals.json');
    const live = (on = true) => {
      const at: { file: string | null } = { file: null }, store = new SecretSignalStore(() => at.file), cues: SecretSignalCue[] = [];
      const host = new SecretSignalHost({ on: () => on, store, characterId: () => 'her-a', now: () => ({ mood: usual, hurt: false, character: null }), free: () => true, play: async cue => { cues.push(cue); return true; }, answered: () => {}, mood: () => {}, random: mid });
      host.start();
      return { at, store, host, cues };
    };
    const first = live(), early = first.host.chatTurn();
    assert.match(early, /⟪signal\|when=/u, 'the switch was turned on a moment ago: the very first agreement can be written down'); assert.ok(!/还没有|现在有的/u.test(early), 'and nothing is said of what is not read yet');
    first.at.file = file; assert.ok(!/还没有/u.test(first.host.chatTurn())); await first.host.settled(); assert.match(first.host.chatTurn(), /还没有暗号/u);
    assert.match(first.host.takeMarkers([MARK])!, /敲两下/u); await first.store.flush(); assert.match(await readFile(file, 'utf8'), /收到。过来。/u);
    const again = live(); again.at.file = file;
    assert.equal(await again.host.knocks(2), true, 'nothing had read the file before this knock'); assert.equal(again.cues[0].line, '收到。过来。'); await again.store.flush();
    const off = live(false); off.at.file = file; await off.host.settled(); assert.equal(off.store.known, false, 'off: the file is not even read');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the window\'s report: exactly a count, only from the shown companion window; it is never a touch of its own', () => {
  assert.equal(companionKnocks({ knocks: 2 }), 2);
  for (const bad of [{ knocks: 1 }, { knocks: 2.5 }, { knocks: '2' }, { knocks: 2, say: 'x' }, { knocks: 99 }, null, [2]]) assert.equal(companionKnocks(bad), null);
  assert.equal(companionTapEvent({ knocks: 2 }, 1), null); assert.equal(pullEvent({ knocks: 2 }, 1), null);
  const shown = { webContents: { id: 7 }, isVisible: () => true, isMinimized: () => false };
  let took = 0; const take = () => { took++; return true; };
  assert.equal(acceptKnocks(7, shown, { knocks: 2 }, take), true);
  assert.equal(acceptKnocks(8, shown, { knocks: 2 }, take), false); assert.equal(acceptKnocks(7, { ...shown, isVisible: () => false }, { knocks: 2 }, take), false);
  assert.equal(acceptKnocks(7, shown, { tap: true, part: 'face', side: null }, take), null, 'any other report goes where it went'); assert.equal(took, 1);
});

test('what she is told is short, in words from where she stands, and says so when there is none yet', () => {
  const none = signalSentence([]);
  assert.match(none, /还没有暗号/u); assert.ok(none.length < 420, `${none.length} characters`);
  assert.match(none, /别的动作或一个词，这个记号记不下来/u, 'the real model said yes to a head pat and wrote nothing');
  assert.ok(!/桌宠|程序|AI|禁止|必须|不要/u.test(none.replace('不要那一个了', '')));
});

test('a turn that gave no reply tells the knock again; recording off writes nothing down', async () => {
  const state = { recording: false };
  const { host, store, cues } = await rig();
  Object.assign((host as unknown as { ports: object }).ports, { recording: () => state.recording });
  host.takeMarkers([MARK]);
  await host.knocks(2);
  assert.notEqual(cues[0]!.line, '', 'her gesture and her line: a knock is you coming to her (I-309)');
  assert.equal(store.list('her-a')[0]!.used, 0);
  assert.match(host.chatTurn(), /对了你们的暗号/u);
  assert.match(host.chatTurn(), /对了你们的暗号/u, 'no reply came of that turn');
});
