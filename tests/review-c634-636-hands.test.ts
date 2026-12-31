// DeepSeek c635 and c636, the hands group (docs/claude/2026-12-24-review-c634-636-hands.md): the agreed signal, the half gesture, the
// full-screen senses panel, one sent back and asked out again, caught looking switched off, and her deleted files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chooseSignalAnswer, KnockCounter, SECRET_SIGNAL_KNOBS, type SignalNow } from '../shared/behaviors/secret-signal';
import { NO_SIGNS, type OurSigns } from '../shared/behaviors/hands/half';
import { SecretSignalHost } from '../electron/initiative/secret-signal/host';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
import { HalfGestureHost, type HalfHostOptions } from '../electron/initiative/hands/half';
import { characterFilePorts } from '../electron/memory/recycle/character-files';
import { SensesPanel } from '../src/unbound/input-senses';
import { StagePage } from '../src/unbound/company/stage-page';
import { WindowCaughtLooking } from '../src/unbound/window-mode/window-caught-looking';
import { LEAVE_MS } from '../electron/unbound/company/stage';
import { stageWorld, flush } from './helpers/stage-world';

// ---- the agreed signal ------------------------------------------------------------------------------------------------------------

/** A knock counter on a clock of its own; `pair(gap)`: two taps with that long between letting go and the next press. */
function knocking() {
  const heard: number[] = [];
  let now = 0, due: { at: number; run: () => void } | null = null;
  const counter = new KnockCounter(n => heard.push(n), { set: (run, ms) => (due = { at: now + ms, run }), clear: handle => { if (due === handle) due = null; } });
  const wait = (ms: number) => { const until = now + ms; if (due && due.at <= until) { const { run, at } = due; now = at; due = null; run(); } now = until; };
  const tap = (gap: number) => { counter.down(now); wait(70); counter.knock(now); wait(gap); };
  return { heard, pair: (gap: number) => { tap(gap); tap(2_000); } };
}

test('two knocks at an ordinary pace are one pair, up to the one number that says how far apart they may be', () => {
  const near = knocking(); near.pair(380); assert.deepEqual(near.heard, [2], 'press to press 450 ms');
  const at = knocking(); at.pair(SECRET_SIGNAL_KNOBS.gapMs - 1); assert.deepEqual(at.heard, [2], 'just inside');
  const far = knocking(); far.pair(SECRET_SIGNAL_KNOBS.gapMs + 1); assert.deepEqual(far.heard, [], 'just past: two taps');
});

const usual = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
test('a restrained character: of "finger to the lips, then the little finger" only the first; an agreed little finger stays', () => {
  const now: SignalNow = { mood: usual, hurt: false, character: { shy: 50, lively: 50, restrained: 90, clingy: 50 } };
  const hands = (act: 'hush-pinky' | 'pinky') => chooseSignalAnswer(act, now, () => 0.5).steps.map(step => step.do).filter(what => what === 'hush' || what === 'pinky');
  assert.deepEqual(hands('hush-pinky'), ['hush']); // I-309 B4: knocking again soon is no longer another case
  assert.deepEqual(hands('pinky'), ['pinky'], 'what you two agreed on is what she does');
});

const MARK = 'signal|when=tap2|do=hush-pinky|feel=tired|means=今天有点累|say=收到。过来。';
async function signalHost(ports: { recording?: () => boolean; who?: () => string; on?: () => boolean } = {}) {
  const store = new SecretSignalStore(() => path.join(tmpdir(), 'none', `${Math.random()}`, 'x.json'), async () => {}, () => 'x');
  await store.load();
  const cues: unknown[] = [];
  const host = new SecretSignalHost({ on: ports.on ?? (() => true), store, characterId: ports.who ?? (() => 'her-a'), now: () => ({ mood: usual, hurt: false, character: null }), free: () => true,
    ...(ports.recording ? { recording: ports.recording } : {}), play: async (cue, said) => { cues.push(cue); said(); return true; }, answered() {}, mood() {}, clock: () => Date.UTC(2026, 11, 23, 8), random: () => 0.5 });
  return { host, store, cues };
}

test('while the profile cannot be read (a card being switched) a knock is still answered, and how often you knock is not written', async () => {
  const { host, store, cues } = await signalHost({ recording: () => { throw new Error('not ready'); } });
  host.takeMarkers([MARK]);
  assert.equal(await host.knocks(2), true);
  assert.equal(cues.length, 1);
  assert.equal(store.list('her-a')[0]!.used, 0);
});

test('another character\'s finished reply confirms nothing the first one was told', async () => {
  let who = 'her-a';
  const { host } = await signalHost({ who: () => who });
  host.takeMarkers([MARK], 'her-a');
  await host.knocks(2);
  assert.match(host.chatTurn('her-a'), /对了你们的暗号/u);
  who = 'her-b'; host.takeMarkers([], 'her-b');
  who = 'her-a'; host.takeMarkers([], 'her-a');
  assert.doesNotMatch(host.chatTurn('her-a'), /对了你们的暗号/u, 'told on her own finished reply: once');
});

test('a forget you clicked is done even if the switch went off meanwhile: what you delete is gone', async () => {
  let on = true;
  const { host, store } = await signalHost({ on: () => on });
  host.takeMarkers([MARK]);
  on = false;
  await host.pageCall({ action: 'secret-signals', forget: store.list('her-a')[0]!.id, page: 1 }, { assertShown() {}, settled: () => undefined });
  assert.equal(store.list('her-a').length, 0);
});

// ---- the half gesture -------------------------------------------------------------------------------------------------------------

function halfHost(over: Partial<HalfHostOptions> = {}, open = false) {
  const set = { now: new Date(2026, 11, 23, 8, 30).getTime(), who: 'gene', on: true, presence: { presence: 'back', awayMinutes: 180 } as { presence: string; awayMinutes?: number } };
  let ours: OurSigns = open ? { ...NO_SIGNS, open: { use: 'hold', at: set.now - 200 * 60_000 } } : NO_SIGNS;
  const timers: (() => void)[] = [], offers: unknown[] = [];
  const half = new HalfGestureHost({
    on: () => set.on, store: { load: async () => {}, loaded: () => true, ours: () => ours, setOurs: async (_id: string, next: OurSigns) => { ours = next; return true; } } as never,
    hands: { offerHalf: ask => { offers.push(ask); return true; }, cancel() {} },
    characterId: () => set.who, her: () => null, recording: () => true, presence: () => set.presence, ready: () => true,
    moment() {}, clock: () => set.now, random: () => 0, timers: { set: run => { timers.push(run); return run; }, clear: () => {} }, ...over,
  });
  return { half, set, timers, offers };
}

test('half gesture: a timer that comes late (the computer slept) puts no hand out', () => {
  const r = halfHost({ presence: () => ({ presence: 'here' }) });
  r.half.replyDone(['half-five'], null);
  r.set.now += 30_000;
  r.timers[0]!();
  assert.equal(r.offers.length, 0);
});

test('half gesture: you left again before her hand went out: no hand at an empty desk, and the next return may be greeted', () => {
  const r = halfHost({}, true);
  r.half.tick();
  assert.equal(r.half.reach(), true, 'I-309: she chooses it');
  r.set.presence = { presence: 'away' };
  r.set.now += 2_000;
  r.half.tick();
  assert.equal(r.offers.length, 0);
  assert.equal(r.half.met(), false);
});

test('half gesture: a hand out for your return is that one\'s: the next character greets you as usual', () => {
  const r = halfHost({}, true);
  r.half.tick(); assert.equal(r.half.reach(), true, 'I-309: she chooses it'); r.set.now += 2_000; r.half.tick();
  assert.equal(r.offers.length, 1);
  assert.equal(r.half.met(), true);
  r.set.who = 'mumi'; r.half.tick();
  assert.equal(r.half.met(), false);
  assert.equal(r.half.meeting(), false);
});

// ---- the full-screen senses panel -----------------------------------------------------------------------------------------------

class El {
  hidden = false; id = ''; className = ''; textContent = ''; scrollTop = 0; dataset: Record<string, string> = {}; children: unknown[] = [];
  setAttribute() {} addEventListener() {} append() {} replaceChildren() {} contains() { return false; } querySelector() { return null; } querySelectorAll() { return []; } focus() {}
}
for (const [name, end] of [['closed', (panel: SensesPanel) => panel.close()], ['thrown away', async (panel: SensesPanel) => { panel.dispose(); }]] as const) {
  test(`senses panel ${name} while it was still opening: it stays away and reads nothing more`, async t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    for (const slow of ['panel', 'camera', 'senses'] as const) {
      const root = new El();
      let answer: (() => void) | null = null, reads = 0;
      const wait = <T>(value: T) => new Promise<T>(resolve => { answer = () => resolve(value); });
      const api = {
        panel: (open: boolean) => open && slow === 'panel' ? wait(undefined) : Promise.resolve(),
        camera: () => slow === 'camera' ? wait(true) : Promise.resolve(false),
        senseSwitches: () => { reads++; return slow === 'senses' && reads === 1 ? wait([]) : Promise.resolve([]); },
      };
      const panel = new SensesPanel({} as Document, root as never, new El() as never, api as never, { onChange: () => () => {}, dispose() {} } as never);
      // Nothing is drawn by this stand-in document: a panel that goes on opening is seen by what it reads.
      (panel as unknown as { draw(): void }).draw = () => {};
      const showing = panel.show();
      await flush();
      await end(panel);
      if (name === 'thrown away') root.hidden = true;
      const before = reads;
      answer!();
      await showing;
      t.mock.timers.tick(10_000);
      await flush();
      assert.equal(root.hidden, true, slow);
      assert.equal(reads, before, `${slow}: read after it was ${name}`);
      panel.dispose();
    }
  });
}

// ---- several on stage -----------------------------------------------------------------------------------------------------------

test('sent back and asked out again while she is still walking out: she stays', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = stageWorld();
  await w.enter(); await w.bringOut('vrm-a');
  const before = w.stage.hostOf('vrm-a');
  await w.host.company.set('vrm-a', false); await flush();
  await w.host.company.set('vrm-a', true); await flush();
  assert.equal(w.stage.hostOf('vrm-a'), before, 'the same one, not a new one');
  t.mock.timers.tick(LEAVE_MS + 1); // the old time limit for her walk out
  await flush();
  assert.equal(w.stage.keys().includes('vrm-a'), true, 'the old limit closes nothing');
  // Her page saying "I am gone" (sent just before the second click) closes nothing now.
  const win = w.windows.at(-1)!;
  await w.call('unbound:stage:left', win).catch(() => undefined);
  assert.equal(w.stage.keys().includes('vrm-a'), true);
  assert.equal(win.destroyed, false);
  w.host.exit(); w.host.quit();
});

test('her page: a walk out that is called off walks her back to where she stood', () => {
  const goals: { x: number; z: number }[] = [];
  const root = { x: 1, y: 0, z: -4 };
  const figure = { rootM: root, goalM: { x: 1, z: -4 }, walking: true, velocityM: { x: 0, z: 0 }, heightM: 1.6, followTo: (g: { x: number; z: number }) => goals.push({ x: g.x, z: g.z }), mesh: { skeleton: { bones: [] } } };
  const page = new StagePage({ api: null, figure: () => figure as never, scene: () => ({ world: { viewerDistanceM: 2, screen: { widthM: 0.4, heightM: 0.25, width: 1600, height: 1000 } } }) as never,
    faceM: () => 1.4, dipM: () => 0, closing: () => false, pulled: () => false, occupied: () => false, unitsPerM: 12.5 } as never);
  page.receive({ self: 'b', present: 2, others: [], leave: true }, 0);
  page.frame(10);
  root.x = 2; // some steps of the way out
  page.receive({ self: 'b', present: 2, others: [] }, 20);
  page.frame(30);
  assert.deepEqual(goals.at(-1), { x: 1, z: -4 });
});

test('her page: called off while your hand has her, she walks back once free; sent back again on the way, the spot stays the same', () => {
  const goals: { x: number; z: number }[] = [];
  const root = { x: 1, y: 0, z: -4 };
  const goal = { x: 1, z: -4 };
  let busy = false;
  const figure = { rootM: root, get goalM() { return { ...goal }; }, walking: false, velocityM: { x: 0, z: 0 }, heightM: 1.6,
    followTo: (g: { x: number; z: number }) => { goal.x = g.x; goal.z = g.z; goals.push({ x: g.x, z: g.z }); }, mesh: { skeleton: { bones: [] } } };
  const page = new StagePage({ api: null, figure: () => figure as never, scene: () => ({ world: { viewerDistanceM: 2, screen: { widthM: 0.4, heightM: 0.25, width: 1600, height: 1000 } } }) as never,
    faceM: () => 1.4, dipM: () => 0, closing: () => false, pulled: () => false, occupied: () => busy, unitsPerM: 12.5 } as never);
  const view = (leave: boolean, now: number) => { page.receive({ self: 'b', present: 2, others: [], ...(leave ? { leave: true } : {}) }, now); page.frame(now + 10); };
  view(true, 0);
  root.x = 2; figure.walking = true;
  busy = true; view(false, 100);
  busy = false; page.frame(120);
  assert.deepEqual(goals.at(-1), { x: 1, z: -4 }, 'walks back once her body is free');
  root.x = 1.5; view(true, 200);
  root.x = 3; view(false, 300);
  assert.deepEqual(goals.at(-1), { x: 1, z: -4 }, 'not to where she happened to be when sent back the second time');
});

// ---- caught looking -------------------------------------------------------------------------------------------------------------

test('caught looking switched off after a catch: your cursor is yours again (her hand may come out for it)', () => {
  let on = true;
  const her = new WindowCaughtLooking(() => 0.35, () => on);
  (her as unknown as { caughtBy: boolean }).caughtBy = true; // as after a freeze with your cursor still at her face
  assert.equal(her.hasCursor, true);
  on = false;
  assert.equal(her.hasCursor, false);
});

// ---- her deleted files --------------------------------------------------------------------------------------------------------------

test('a file from a newer version is one that does not read: with her in it nothing is deleted, and it keeps its bytes', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'newer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bytes = JSON.stringify({ version: 2, characters: { doomed: [{ id: 'x' }], kept: [] } });
  await writeFile(path.join(root, 'secret-signals.json'), bytes);
  const port = characterFilePorts(() => root, () => ({}), { ids: () => [], persona: () => null })['secret-signals'];
  await assert.rejects(async () => { await port.remove('doomed', await port.capture('doomed')); });
  assert.equal(await readFile(path.join(root, 'secret-signals.json'), 'utf8'), bytes);
  assert.equal(await port.capture('nobody'), null, 'a file she is not in holds nothing of hers');
});
