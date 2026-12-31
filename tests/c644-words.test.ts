/**
 * DeepSeek review c644, the "words" group (docs/claude/2026-12-25-review-c644-words.md): what startup may not undo, what she reads about `ask=`,
 * and two ways of hers the review read as faults that are meant (pinned here).
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EarlyFeaturesLedger, openStored, type EarlyBinding } from '../electron/wiring/early-features-store-wiring';
import { alarmsEarlyBinding } from '../electron/wiring/early-features-stored-wiring';
import { AlarmSwitch } from '../electron/initiative/moments/alarm-switch';
import { SaidWordsHost } from '../electron/initiative/said-words/host';
import { SaidWordsStore } from '../electron/initiative/said-words/store';
import { CallBeats } from '../electron/voice/voice-call/beats';
import { PeekDirectorHost, type PeekLink, type PeekPorts } from '../electron/unbound/peek';
import { CloseMomentsHost } from '../electron/unbound/close-moments';
import { NEUTRAL_MOOD, type PeekCommand } from '../shared/unbound/director';
import { BodyHoldLedger } from '../shared/actions';
import { innerLoopQuiet } from '../shared/initiative';
import { saidTurnText } from '../shared/initiative/said-words';

const folder = async (t: TestContext) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-c644-words-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })); // a store may still be writing
  return dir;
};

test('a switch the user turns off by its own switch while startup is still opening earlier rows stays off', async t => {
  const dir = await folder(t), alarms = new AlarmSwitch(() => path.join(dir, 'her-alarms.json'));
  let entered!: () => void, release!: () => void;
  const atOpen = new Promise<void>(resolve => { entered = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  const bindings = new Map<string, EarlyBinding>([['smile-eyes', { open: async () => { entered(); await gate; } }], ['her-alarms', alarmsEarlyBinding(alarms)]]);
  const ledger = new EarlyFeaturesLedger(dir, 'open-edition'), opening = openStored(ledger, bindings, '2026-12-24', () => {});
  await atOpen;
  await alarms.set(true);
  await alarms.set(false);
  release();
  await opening;
  assert.equal(alarms.on, false);
  assert.equal(ledger.wasOpened('her-alarms'), true, 'and no later start opens it either');
});

test('ask=: what she reads names every quiet hour the app may still ask in, not only late at night', () => {
  const noon = innerLoopQuiet({ phase: 'drowsy', localMinute: 13 * 60 });
  assert.deepEqual([noon.quiet, noon.asleep, noon.night], [true, false, false], 'very drowsy at one in the afternoon is a quiet hour: the rest reminder may ask then');
  for (const english of [false, true]) {
    const text = saidTurnText([], Date.now(), { english, keeps: true });
    assert.match(text, english ? /late at night or while you are very drowsy/u : /深夜或你很困时用户还醒着，仍可能问/u);
    assert.doesNotMatch(text, english ? /except once a night/u : /只有深夜/u);
  }
});

test('a call: the list of the turn she really answers is the one her done mark counts in, after a line thought ahead', async t => {
  const dir = await folder(t), store = new SaidWordsStore(() => path.join(dir, 'said-words.json'));
  await store.load();
  const words: Record<string, { text: string; at: number }> = { t0: { text: '今天别提工作', at: 1000 }, t1: { text: '在吗', at: 2000 } };
  const host = new SaidWordsHost(store, { on: () => true, recording: () => true, english: () => false, scopeKey: () => 'a'.repeat(64),
    words: (_key, id) => words[id] ?? null, clock: () => 2000 });
  const scope = { characterId: 'gene', providerScope: 'claude' };
  host.take(['said|keep'], { owner: 'gene', turnId: 't0', scope });
  const leg = (reply?: { id: string; scope: typeof scope }) => new CallBeats({
    begin: () => ({ sentence: () => '', input: push => push, end() {}, shown() {}, complete: () => ({ beats: [], performanceOnly: false, line: '', history: null }), cancel() {}, alarmMarkers: () => ['said|done=1'] }),
    enabled: () => false, record() {},
    agreements: at => host.turn('gene', at?.id ?? 'early', at?.scope),
    marked: (marks, at) => { if (at) host.take(marks, { owner: 'gene', turnId: at.id, scope }); return null; },
  }, true, () => {}, reply);
  const early = leg(); early.sentence(); early.cancel(); // thought ahead at the user's pause
  const real = leg({ id: 't1', scope }); real.sentence(); real.complete('好', scope, null);
  assert.deepEqual(host.list('gene').items, []);
});

test('sitting beside the user she starts no peek of her own, and a kiss she writes in her reply still plays', () => {
  const now = 1_700_000_000_000, sent: PeekCommand[] = [], warm = { ...NEUTRAL_MOOD, O: 80, E: 66, D: 62, M: 20 };
  const close = new CloseMomentsHost({ clock: () => now, random: () => 0.4, day: () => 'today', mood: () => ({ ...warm }), view: () => null,
    typing: () => false, moment: () => true, happened: () => {} });
  const ports: PeekPorts = {
    clock: () => now, random: () => 0.4, idleSeconds: () => 300, asleep: () => false, inCall: () => false, beside: () => true, userTalking: () => false,
    mood: () => ({ ...warm }), lastInteractionAt: () => null, answered: () => true, readingAloud: () => false,
    every: () => () => {}, close, body: new BodyHoldLedger(),
  };
  const link: PeekLink = { shown: () => true, fullscreen: () => false, send: command => { sent.push(command); }, changed: () => {} };
  const host = new PeekDirectorHost(ports, link);
  host.tick();
  assert.equal(sent.length, 0);
  assert.equal(host.view().blocked, null, 'the panel does not call sitting beside a call');
  assert.equal(host.chatBeat('kiss'), 'play');
});
