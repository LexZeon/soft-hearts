import assert from 'node:assert/strict';
import { SECRET_SIGNAL_KNOBS } from '../shared/behaviors/secret-signal';
import test, { type TestContext } from 'node:test';
import { PetInteraction } from '../src/mood/PetInteraction'; // no-pet-ok: existing input name
import { TapWatch } from '../src/mood/tap-watch';
import { companionTapEvent, acceptPetTouch } from '../electron/mood/touch/pet-touch'; // no-pet-ok: existing function name
import { WindowPull } from '../src/unbound/window-mode/window-pull';
import type { CompanionTapReport } from '../shared/mood';
import { stamped } from './helpers/stamped';

const CHEEKS = [{ side: 'left' as const, x: 80, y: 125, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 100 }];

/** The surface with both listeners, wired as MoodCompanion wires them: the touch input first, a pinch or a pull report takes the press. */
function fixture(t: TestContext) {
  let now = 1000, touchable = true, covered = false, asleep = false;
  const view = Object.assign(new EventTarget(), { performance: { now: () => now } });
  const node = () => ({ style: { setProperty() {}, getPropertyValue: () => '', getPropertyPriority: () => '', removeProperty: () => '' }, dataset: {}, append() {}, remove() {}, setAttribute() {} });
  const owner = Object.assign(new EventTarget(), { defaultView: view, hidden: false, body: node(), documentElement: node(), createElement: node });
  const held = new Set<number>();
  const surface = Object.assign(new EventTarget(), { ownerDocument: owner, style: node().style,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 400 }),
    setPointerCapture: (id: number) => { held.add(id); }, hasPointerCapture: (id: number) => held.has(id), releasePointerCapture: (id: number) => { held.delete(id); } });
  const taps: CompanionTapReport[] = [], knocks: number[] = [], pulls: string[] = [], pinches: string[] = [];
  let watch: TapWatch | null = null;
  const input = new PetInteraction(surface as unknown as HTMLElement, { // no-pet-ok: existing input name
    getHeadRegion: () => ({ x: 100, y: 70, radius: 25, referenceWidth: 100, cheeks: CHEEKS }),
    blocksCheekStart: () => covered, blocksPoint: (_x, y) => y > 380, canInteract: () => touchable,
    onFeedback() {}, onState() {}, onCancel: reason => watch!.released(reason), onEvent: event => { if (event.type === 'cheek') { watch!.used(); pinches.push(event.type); } },
    pull: { send: report => { watch!.used(); pulls.push(report.ended); }, stage: {
      pullHit: () => asleep ? null : { part: 'arm', group: 'arm', side: 'left', heightPx: 400 }, pullStart: () => true, pullTo() {}, pullEnd() {}, pullStillAllowed: () => true } },
  });
  watch = new TapWatch(surface as unknown as HTMLElement, { canTouch: () => touchable, blocks: (_x, y) => y > 380,
    hit: (x) => x > 250 ? null : x < 100 ? { part: 'face', side: null } : { part: 'arm', side: 'left' }, send: report => taps.push(report), knocks: count => knocks.push(count) }, () => now);
  t.after(() => { input.dispose(); watch!.dispose(); });
  const send = (type: string, x: number, y: number, ms = 30, button = 0) => {
    now += ms;
    surface.dispatchEvent(Object.assign(stamped(new Event(type, { cancelable: true }), now), { pointerId: 7, button, buttons: type === 'pointerup' ? 0 : button === 0 ? 1 : 2,
      pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y }));
  };
  const tap = (x: number, y: number, holdMs = 90) => { send('pointerdown', x, y, 600); send('pointerup', x, y, holdMs); };
  const drag = (x: number, y: number, to: number, stepMs = 40, back = false) => {
    send('pointerdown', x, y, 600);
    for (let i = 1; i <= 8; i++) send('pointermove', x + to * i / 8, y, stepMs);
    if (back) send('pointermove', x, y, stepMs);
    send('pointerup', back ? x : x + to, y, stepMs);
  };
  return { send, tap, drag, watch: watch!, taps, knocks, pulls, pinches, setTouchable: (v: boolean) => { touchable = v; }, setCovered: (v: boolean) => { covered = v; }, setAsleep: (v: boolean) => { asleep = v; } };
}

test('a tap on her is one report with the part under the press: her arm, her face, her cheek, hair over her cheek', t => {
  const f = fixture(t);
  f.tap(150, 200); f.tap(80, 125); f.setCovered(true); f.tap(80, 125);
  assert.deepEqual(f.taps, [{ tap: true, part: 'arm', side: 'left' }, { tap: true, part: 'face', side: null }, { tap: true, part: 'face', side: null }]);
  assert.deepEqual([f.pulls, f.pinches], [[], []], 'neither a pull nor a pinch');
});

test('a drag, a pull held still, a pinch and a drag that comes back are no tap', t => {
  const f = fixture(t);
  f.drag(150, 200, 90); assert.deepEqual(f.pulls, ['released']);
  f.drag(150, 200, 60, 10, true); assert.equal(f.pulls.length, 2);
  f.drag(80, 125, 30, 60); assert.deepEqual(f.pinches, ['cheek']);
  f.tap(150, 200, 800); // held: not quick
  assert.deepEqual(f.taps, []);
});

test('a double click counts once; a right click, a miss, a control and an untouchable window count not at all', t => {
  const f = fixture(t);
  f.tap(150, 200); f.send('pointerdown', 150, 200, 100); f.send('pointerup', 150, 200, 60);
  assert.equal(f.taps.length, 1);
  f.send('pointerdown', 150, 200, 600, 2); f.send('pointerup', 150, 200, 60, 2);
  f.tap(280, 200); f.tap(150, 390);
  f.setTouchable(false); f.tap(150, 200);
  assert.equal(f.taps.length, 1);
});

test('a press that a pinch or a pull took, or during which she stopped being touchable, sends no tap on release', t => {
  const f = fixture(t);
  f.send('pointerdown', 150, 200, 600); f.watch.used(); f.send('pointerup', 150, 200, 60);
  f.send('pointerdown', 150, 200, 600); f.setTouchable(false); f.send('pointerup', 150, 200, 60);
  assert.deepEqual(f.taps, []);
});

test('a press that strayed and came back is no tap, also when nothing else took it', () => {
  const node = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }), ownerDocument: { defaultView: new EventTarget() } });
  const taps: unknown[] = [];
  const watch = new TapWatch(node as unknown as HTMLElement, { canTouch: () => true, blocks: () => false, hit: () => ({ part: 'arm', side: null }), send: r => taps.push(r) }, () => 1000);
  const send = (type: string, x: number) => node.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, isPrimary: true, pointerType: 'mouse', clientX: x, clientY: 0 }));
  send('pointerdown', 100); send('pointermove', 109); send('pointermove', 100); send('pointerup', 100);
  assert.equal(taps.length, 0);
  send('pointerdown', 100); send('pointermove', 104); send('pointerup', 103);
  assert.equal(taps.length, 1);
  watch.dispose();
});

test('the host takes a tap only from the shown companion window, as the click touch a full-screen click is', () => {
  assert.deepEqual(companionTapEvent({ tap: true, part: 'face', side: null, strength: 1, where: 'unbound', kind: 'pull' }, 5),
    { kind: 'click', part: 'face', side: null, where: 'pet', at: 5 }); // no-pet-ok: the stored place value
  assert.equal(companionTapEvent({ tap: true, part: 'chest', side: null }, 5), null);
  assert.equal(companionTapEvent({ part: 'face', side: null }, 5), null);
  const pet = { webContents: { id: 3 }, isVisible: () => true, isMinimized: () => false }, got: unknown[] = []; // no-pet-ok: host parameter name
  assert.equal(acceptPetTouch(4, pet, { tap: true, part: 'arm', side: 'left' }, e => { got.push(e); return true; }, () => 9), false); // no-pet-ok: existing function name
  assert.equal(acceptPetTouch(3, pet, { tap: true, part: 'arm', side: 'left' }, e => { got.push(e); return true; }, () => 9), true); // no-pet-ok: existing function name
  assert.deepEqual(got, [{ kind: 'click', part: 'arm', side: 'left', where: 'pet', at: 9 }]); // no-pet-ok: the stored place value
});

test('what a tap lands on: no gate refuses it (asleep), a cheek is her face, hair over a cheek stays hair', () => {
  let part: 'head' | 'hair' = 'head', shown = true;
  const figure = { pullHit: () => ({ part, side: null, group: 'head', heightPx: 400 }) };
  const pull = new WindowPull({ figure: () => figure as never, view: () => ({} as never), shown: () => shown, handBusy: () => true,
    mood: () => ({ snapshot: { values: {} as never }, parameters: { baseline: {} as never }, fatigue: { phase: 'asleep' } }) });
  assert.equal(pull.hit(80, 125), null, 'asleep: no pull');
  assert.deepEqual(pull.tap(80, 125, CHEEKS), { part: 'face', side: null });
  assert.deepEqual(pull.tap(200, 40, CHEEKS), { part: 'head', side: null });
  part = 'hair';
  assert.deepEqual(pull.tap(80, 125, CHEEKS), { part: 'hair', side: null });
  shown = false;
  assert.equal(pull.tap(80, 125, CHEEKS), null);
});

test('暗号: quick taps are also counted once they are over; every tap report stays as it was; a drag in between is no signal', async t => {
  const f = fixture(t), quick = (x: number, y: number) => { f.send('pointerdown', x, y, 120); f.send('pointerup', x, y, 60); };
  const rest = () => new Promise(resolve => setTimeout(resolve, SECRET_SIGNAL_KNOBS.gapMs + 80));
  quick(150, 200); assert.equal(f.taps.length, 1, 'the first tap answers at once');
  quick(150, 200); assert.equal(f.taps.length, 1, 'the second of a double click is still no second tap'); await rest();
  assert.deepEqual(f.knocks, [2]);
  f.tap(150, 200); await rest(); assert.deepEqual(f.knocks, [2], 'one tap: nothing');
  f.tap(80, 125); quick(80, 125); quick(80, 125); await rest(); assert.deepEqual(f.knocks, [2, 3], 'on her cheek too');
  f.tap(150, 200); f.send('pointerdown', 150, 200, 120); f.send('pointermove', 210, 200, 40); f.send('pointerup', 210, 200, 40); await rest();
  assert.deepEqual(f.knocks, [2, 3], 'the second became a pull');
  f.tap(150, 200); quick(150, 200); f.setTouchable(false); await rest(); assert.equal(f.knocks.length, 2, 'she may not be touched any more');
});

test('暗号 while she sleeps: her body takes no pull, so each press is refused by the touch input; the taps before it still count', async t => {
  const f = fixture(t), quick = (x: number, y: number) => { f.send('pointerdown', x, y, 120); f.send('pointerup', x, y, 60); };
  const rest = () => new Promise(resolve => setTimeout(resolve, SECRET_SIGNAL_KNOBS.gapMs + 80));
  f.setAsleep(true); quick(150, 200); quick(150, 200); await rest();
  assert.deepEqual([f.knocks, f.pulls], [[2], []]);
  quick(150, 200); quick(290, 200); quick(150, 200); await rest(); assert.deepEqual(f.knocks, [2], 'one beside her in between: over');
  quick(150, 200); f.watch.released('hidden'); quick(150, 200); await rest(); assert.deepEqual(f.knocks, [2], 'any other reason ends them');
});
