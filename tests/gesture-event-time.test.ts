// Pulls, pinches, pats and taps are judged by the time each mouse event carries, not by when a busy page got round to it
// (docs/claude/2026-12-25-more-pull.md). The same gesture on a page that keeps up and on one that stands still for 0.3 s or 1 s is judged the same.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three';
import { TouchInput } from '../src/mood';
import type { PetInteractionEvent as TouchEvent } from '../src/mood/PetInteraction'; // no-pet-ok: the existing input names
import { TapWatch } from '../src/mood/tap-watch';
import { parsePullAnswer, clampFollowDepth, type UnboundPullMessage } from '../shared/unbound/pull';
import { ClickReporter } from '../src/unbound/click-reporter';
import { routePointer } from '../src/unbound/pointer-router';
import { UnboundPull, type StagePullHit, type UnboundPullFigure } from '../src/unbound/pull-input';
import { UNITS_PER_M } from '../src/unbound/figure';
import type { PullReport } from '../shared/stage';
import { DocumentFixture } from './helpers/touch-dom';

/** Held still for `still` ms, then dragged: by the time the hand moves, it has long been what a held press is. */
const holdThenDrag = (x: number, y: number, still: number): Act[] => drag(x, y, 200, 0, 320).map(act => act.type === 'pointerdown' ? act : { ...act, at: act.at + still });

/** One thing the hand did: when (page ms), what, where. `stamp`: what the event says instead of `at`. */
interface Act { at: number; type: string; x: number; y: number; buttons: number; stamp?: number }
/** The page stands still from `from` to `to`: what happens between is handed over at `to`, the moves as one (as a browser does), and no timer runs. */
type Stall = [from: number, to: number] | null;
const STALLS: [string, (first: number) => Stall][] = [
  ['smooth', () => null], ['0.3 s stall', first => [first + 100, first + 400]], ['1 s stall', first => [first + 100, first + 1100]],
];

/** A drag from (x, y) by (dx, dy) over `ms`, a move every 16 ms, pressed at 1000. */
function drag(x: number, y: number, dx: number, dy: number, ms: number): Act[] {
  const acts: Act[] = [{ at: 1000, type: 'pointerdown', x, y, buttons: 1 }];
  for (let t = 16; t <= ms; t += 16) acts.push({ at: 1000 + t, type: 'pointermove', x: x + dx * t / ms, y: y + dy * t / ms, buttons: 1 });
  acts.push({ at: 1000 + ms + 8, type: 'pointerup', x: x + dx, y: y + dy, buttons: 0 });
  return acts;
}

function event(act: Act, more: Record<string, unknown> = {}): Event {
  const made = Object.assign(new Event(act.type, { cancelable: true }), { clientX: act.x, clientY: act.y, pointerId: 1, button: 0, buttons: act.buttons, pointerType: 'mouse', isPrimary: true, ...more });
  Object.defineProperty(made, 'timeStamp', { value: act.stamp ?? act.at });
  return made;
}

/** Plays the acts into `send`, with the page's timers ticking except while it stands still. */
function play(t: TestContext, clock: { now: number }, acts: Act[], stall: Stall, send: (event: Event) => void, frame: () => void = () => {}): void {
  const advance = (to: number) => { while (clock.now < to) { const step = Math.min(16, to - clock.now); clock.now += step; t.mock.timers.tick(step); frame(); } };
  let held: Act[] = [];
  const release = () => {
    if (!stall || !held.length) return;
    clock.now = stall[1];
    for (let i = 0; i < held.length;) {
      let j = i + 1;
      while (held[i].type === 'pointermove' && held[j]?.type === 'pointermove') j++;
      const run = held.slice(i, j).map(act => event(act)), last = run.at(-1)!;
      if (run.length > 1) Object.assign(last, { getCoalescedEvents: () => run });
      send(last); i = j;
    }
    held = [];
    advance(clock.now + 100);
  };
  for (const act of acts) {
    if (stall && act.at >= stall[0] && act.at < stall[1]) { advance(stall[0]); held.push(act); continue; }
    if (stall && act.at >= stall[1]) release();
    advance(act.at); send(event(act));
  }
  release();
  advance(clock.now + 2500);
}

function touch(t: TestContext) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const clock = { now: 0 };
  const view = Object.assign(new EventTarget(), { performance: { now: () => clock.now } }), owner = new DocumentFixture(view), surface = owner.createElement();
  const events: (TouchEvent & { seenAt: number })[] = [], pulls: PullReport[] = [], hair: unknown[][] = [];
  let part: 'hit' | 'hair' = 'hit';
  const input = new TouchInput(surface as unknown as HTMLElement, {
    getHeadRegion: () => ({ x: 150, y: 100, radius: 60, cheeks: [{ side: 'left', x: 150, y: 200, axisXX: 40, axisXY: 0, axisYX: 0, axisYY: 30, referenceWidth: 120 }] }),
    onFeedback() {}, onState() {}, onEvent: e => { events.push({ ...e, seenAt: clock.now }); },
    hairStart: () => part === 'hair' ? { move() {}, release: (...args: unknown[]) => { hair.push(args); }, cancel() {} } : null,
    pull: { send: r => pulls.push(r), stage: { pullHit: (_x, y) => y > 250 ? { part: 'hand', group: 'arm', side: 'right', heightPx: 400 } : null, pullStart: () => true, pullTo() {}, pullEnd() {}, pullStillAllowed: () => true } },
  });
  t.after(() => input.dispose());
  return { clock, input, events, pulls, hair, takeHair: () => { part = 'hair'; }, send: (e: Event) => { surface.dispatchEvent(e); } };
}
const close = (actual: number, expected: number, by: number, what: string) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, a smooth page gives ${expected}`);
const active = (events: TouchEvent[], type: 'cheek' | 'rua') => events.reduce((sum, e) => sum + (e.type === type ? e.activeMs : 0), 0);

test('a slow cheek pinch counts the same on a page that stalls', async t => {
  const got: number[] = [];
  for (const [name, stall] of STALLS) await t.test(name, t => {
    const f = touch(t);
    play(t, f.clock, drag(150, 200, 60, 0, 320), stall(1000), f.send);
    got.push(active(f.events, 'cheek'));
    close(got.at(-1)!, got[0], 40, name);
    assert.ok(got[0] >= 180, 'the smooth page counted it: ' + got[0]);
    assert.equal(f.input.state.phase, 'idle');
  });
});

test('a pinch that happens entirely inside a stall is reported, after the host has had that long', t => {
  const f = touch(t);
  play(t, f.clock, drag(150, 200, 60, 0, 320), [999, 2000], f.send);
  const pinch = f.events.find(e => e.type === 'cheek');
  assert.ok(pinch && pinch.type === 'cheek', 'reported');
  // The host takes no more measured time than has passed since it heard of the press (electron/mood/mood.ts).
  assert.ok(pinch.seenAt - 2000 >= pinch.activeMs, `sent ${pinch.seenAt - 2000} ms after the press for ${pinch.activeMs} ms of it`);
  assert.equal(f.input.state.phase, 'idle');
});

// A report that has to wait is cut short by what comes next: it must then never say more than the host takes, nor speak for a context that is gone.
test('a second press or a new context before the late report: nothing the host would refuse', async t => {
  const first = drag(150, 200, 60, 0, 320), down: Act = { at: 1400, type: 'pointerdown', x: 150, y: 200, buttons: 1 };
  for (const [name, after] of [['second press in the same stall', (f: ReturnType<typeof touch>) => f.send(event(down))], ['new context', (f: ReturnType<typeof touch>) => { f.input.renew(); }]] as const) await t.test(name, t => {
    const f = touch(t);
    f.clock.now = 2000;
    for (const act of first) f.send(event(act, {}));
    after(f);
    t.mock.timers.tick(1000);
    for (const e of f.events) if (e.type === 'cheek') assert.ok(e.activeMs <= e.seenAt - 2000, `${e.activeMs} ms reported ${e.seenAt - 2000} ms after the host heard of the press`);
  });
});

test('a jerk at the cheek stays too fast to count, stall or not', async t => {
  for (const [name, stall] of STALLS) await t.test(name, t => {
    const f = touch(t);
    play(t, f.clock, drag(120, 200, 70, 0, 112), stall(900), f.send);
    assert.equal(active(f.events, 'cheek'), 0);
  });
});

test('stroking her hair counts the same on a page that stalls', async t => {
  const stroke: Act[] = [];
  for (let ms = 0; ms <= 1500; ms += 16) stroke.push({ at: 1000 + ms, type: 'pointermove', x: 150 + 30 * Math.sin(ms / 100), y: 90, buttons: 0 });
  const got: number[] = [];
  for (const [name, stall] of STALLS) await t.test(name, t => {
    const f = touch(t);
    play(t, f.clock, stroke, stall(1200), f.send);
    got.push(active(f.events, 'rua'));
    assert.ok(got[0] > 900, 'the smooth page counted it: ' + got[0]);
    close(got.at(-1)!, got[0], 120, name);
  });
});

test('pulling her hand: how it ended, how far and how long are the same on a page that stalls', async t => {
  for (const [what, acts] of [['slow drag', drag(100, 300, 90, 20, 640)], ['held still', drag(100, 300, 0, 0, 700)], ['quick click', drag(100, 300, 0, 0, 112)]] as const) {
    const got: PullReport[][] = [];
    for (const [name, stall] of STALLS) await t.test(`${what}, ${name}`, t => {
      const f = touch(t);
      play(t, f.clock, [...acts], stall(1000), f.send);
      got.push(f.pulls);
      assert.deepEqual(f.pulls.map(r => [r.ended, r.strength]), got[0].map(r => [r.ended, r.strength]));
      f.pulls.forEach((r, i) => close(r.heldMs, got[0][i].heldMs, 20, 'held'));
      if (what === 'quick click') assert.equal(f.pulls.length, 0, 'a click is never a pull');
      else assert.equal(f.pulls.at(-1)?.ended, 'released');
    });
  }
});

test('a tap on her hair is told how long the button was down', async t => {
  for (const [name, stall] of STALLS) await t.test(name, t => {
    const f = touch(t); f.takeHair();
    play(t, f.clock, drag(150, 80, 0, 0, 112), stall(950), f.send);
    assert.deepEqual(f.hair.map(args => args[2]), [120]);
  });
});

test('a drag out and back that a stall folds into one move is still not a tap', async t => {
  const acts: Act[] = drag(100, 100, 0, 0, 160).map(act => act.type === 'pointermove' && act.at > 1030 && act.at < 1100 ? { ...act, x: 140 } : act);
  for (const [name, stall] of STALLS) await t.test(name, () => {
    const view = Object.assign(new EventTarget(), { performance: { now: () => clock.now } }), surface = new DocumentFixture(view).createElement(), clock = { now: 0 };
    let taps = 0;
    const watch = new TapWatch(surface as unknown as HTMLElement, { canTouch: () => true, blocks: () => false, hit: () => ({ part: 'torso', side: null }), send: () => { taps++; } });
    t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
    play(t, clock, acts, stall(930), e => { surface.dispatchEvent(e); });
    t.mock.timers.reset(); watch.dispose();
    assert.equal(taps, 0);
  });
});

test('a stamp that is missing, stands in the future or runs backwards never loses the release', async t => {
  const plain = drag(150, 200, 60, 0, 320);
  const cases: [string, (act: Act, i: number) => Act][] = [
    ['no stamp', act => ({ ...act, stamp: 0 })], ['future', act => ({ ...act, stamp: act.at + 100_000 })],
    ['backwards', (act, i) => i % 3 === 2 ? { ...act, stamp: act.at - 200 } : act], ['release says earlier', act => act.type === 'pointerup' ? { ...act, stamp: 500 } : act],
  ];
  for (const [name, change] of cases) await t.test(name, t => {
    const f = touch(t);
    play(t, f.clock, plain.map(change), null, f.send);
    assert.ok(active(f.events, 'cheek') >= 180, 'counted: ' + active(f.events, 'cheek'));
    assert.equal(f.input.state.phase, 'idle');
  });
});

test('a hold taken over by a new context lets go on a release still queued from before it', t => {
  const f = touch(t), [down, up] = [{ at: 1000, type: 'pointerdown', x: 150, y: 200, buttons: 1 }, { at: 1100, type: 'pointerup', x: 150, y: 200, buttons: 0 }];
  f.clock.now = 1000; f.send(event(down));
  f.clock.now = 2000; assert.ok(f.input.renew());
  f.send(event(up));
  assert.equal(f.input.state.phase, 'idle');
});

// ---- full screen: the page's mouse events through the router ---------------------------------------------------------------------

const answer = parsePullAnswer({ accepted: true, stance: { willing: 0.6, compliance: 1, pace: 1, hesitateMs: 0, resist: 0 }, sleepy: 0 });
function page() {
  const clock = { now: 0 }, messages: UnboundPullMessage[] = [];
  let holds = 0, clicked = 0;
  const figure: UnboundPullFigure = {
    pullHit: () => ({ part: 'torso', side: null, group: 'torso', heightPx: 400 } as StagePullHit), pullStart: () => true, pullTo: () => {}, pullEnd: () => {},
    setPullStance: () => {}, pullShownM: () => ({ x: 0, z: 0 }), rootM: { x: 0, z: -8 }, followTo: () => {}, holdStance: () => {}, heightM: 1.5, get report() { return { steps: 0 }; },
  };
  const camera = new PerspectiveCamera(30, 1.6, 0.05 * UNITS_PER_M, 100 * UNITS_PER_M); camera.position.set(0, 1.25 * UNITS_PER_M, 0.55 * UNITS_PER_M); camera.updateMatrixWorld(true);
  const clicks = new ClickReporter({ nearest: () => ({ bone: undefined, distance: 0 }), names: () => [], head: () => ({ x: 600, y: 300, r: 60 }), eligible: () => true, send: r => { if (!r.hold) clicked++; }, clock: () => clock.now });
  const pulls = new UnboundPull({
    figure: () => figure, view: () => ({ camera, width: 1600, height: 1000 }), eligible: () => true,
    send: async m => { messages.push(m); return m.phase === 'start' ? answer : undefined; }, clampX: x => x, clampDepth: d => clampFollowDepth(d, null), clock: () => clock.now,
    holdTouch: () => { holds++; clicks.hold(); },
  });
  const parts = { clicks, pulls, pagePress: (run: () => void) => run(), pressTaken: () => {} };
  const names: Record<string, string> = { pointerdown: 'mousedown', pointermove: 'mousemove', pointerup: 'mouseup' };
  return { clock, messages, pulls, told: () => [holds, clicked], frame: () => pulls.frame(),
    send: (e: Event) => { const m = e as unknown as MouseEvent; routePointer({ type: names[m.type], button: 0, clientX: m.clientX, clientY: m.clientY, timeStamp: m.timeStamp, target: null } as unknown as MouseEvent, parts); } };
}

test('full screen: a press is a click, a touch or a pull the same on a page that stalls', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  for (const [what, acts] of [['quick click', drag(500, 400, 0, 0, 112)], ['held still', drag(500, 400, 0, 0, 800)], ['pull', drag(500, 400, 200, 0, 800)], ['held still, then dragged', holdThenDrag(500, 400, 700)]] as const) {
    let smooth: unknown;
    for (const [name, stall] of STALLS) {
      const p = page();
      play(t, p.clock, [...acts], stall(950), p.send, p.frame);
      for (let i = 0; i < 8; i++) await Promise.resolve();
      const ends = p.messages.flatMap(m => m.phase === 'report' ? [m.report as { ended: string; strength: number }] : []);
      const got = { told: p.told(), ends: ends.map(m => [m.ended, m.strength]) };
      smooth ??= got;
      if (what === 'pull') assert.equal(ends.at(-1)?.ended, 'released', 'the smooth page reported the pull');
      assert.deepEqual(got, smooth, `${what}, ${name}`);
    }
    assert.deepEqual((smooth as { told: number[] }).told, what === 'quick click' ? [0, 1] : what.startsWith('held still') ? [1, 0] : [0, 0], what);
  }
});

test('full screen: how long a pull was held is what the events say', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const p = page(), acts = drag(500, 400, 200, 0, 800);
  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  p.clock.now = 1000; p.send(event(acts[0])); p.clock.now = 1050; p.send(event({ ...acts[1], x: 700 })); await settle();
  // The release happens at 1100 and reaches a busy page at 3000.
  p.clock.now = 3000; p.send(event({ at: 1100, type: 'pointerup', x: 700, y: 400, buttons: 0 }));
  await settle();
  const last = p.messages.at(-1)!, end = (last.phase === 'report' ? last.report : {}) as { heldMs: number };
  close(end.heldMs, 1100 - 1016, 1, 'held, from the move that started the pull to the release');
});

// Full screen listens to mouse events: a busy page folds them into one with only the last time, and the path is in the pointer event before it.
test('full screen: a drag at once, folded into one late mousemove, is still a pull', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const p = page(), acts = drag(500, 400, 200, 0, 800), path = acts.slice(1, -1).map(act => event(act));
  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  assert.match(readFileSync('src/unbound/main.ts', 'utf8'), /addEventListener\('pointermove', event => pulls\.passed\(event\)/, 'the page hands the pointer events over');
  p.clock.now = 1000; p.send(event(acts[0]));
  p.clock.now = 2000;
  const merged = Object.assign(event(acts.at(-2)!), { getCoalescedEvents: () => path });
  p.pulls.passed(merged as unknown as PointerEvent); p.send(merged); await settle();
  p.send(event(acts.at(-1)!)); await settle();
  assert.deepEqual(p.told(), [0, 0], 'neither a touch nor a click');
  assert.equal(p.messages.at(-1)?.phase, 'report', 'the pull was reported');
});
