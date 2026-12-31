// I-278 (docs/claude/2026-12-23-forehead.md): her forehead against yours in full screen. She closes her eyes and leans it on yours, by herself when she
// feels close or has missed you, or because you held your pointer on her forehead and waited. Off (as shipped): nothing of it happens anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PeekDirectorHost, type PeekLink, type PeekPorts } from '../electron/unbound/peek';
import { CloseMomentsHost } from '../electron/unbound/close-moments';
import { oneCloseAtATime } from '../electron/unbound/company/instance-ports';
import { FOREHEAD_KNOBS, FOREHEAD_KNOB_RANGES, ForeheadWait, answerWait, closeMomentLine, foreheadOn, foreheadReading, foreheadSpot, nuzzleAt, ownForehead, parseCloseMomentPlan, parseDirectorPlan, parseForeheadWait,
  planCloseMoment, planForehead, NUZZLE, type CloseHappened, type ForeheadHer } from '../shared/unbound/close-moments';
import { ACTION_ENDS, ACTION_KINDS } from '../shared/unbound/action-ends';
import { MOOD_MOMENTS } from '../shared/foundation/mood-moments';
import { NEUTRAL_MOOD, type PeekCommand } from '../shared/unbound/director';
import { ForeheadWaitPage, foreheadPlace, touchHasHer } from '../src/unbound/her/forehead-wait';
import { hearPresses } from '../src/unbound/pointer-router';
import { CameraEditor } from '../src/unbound/camera-view/edit';
import { bodyOf } from './helpers/body-hold';

const card = (weights: Partial<Record<'playful' | 'close' | 'comfortable' | 'cautious', number>> = {}, expression = 50) =>
  ({ weights: { playful: 1, close: 1, comfortable: 1, cautious: 1, ...weights }, intensity: { expression, playful: 50 } });
const at = (mood: Partial<typeof NEUTRAL_MOOD>, rest: Partial<ForeheadHer> = {}): ForeheadHer => ({ mood: { ...NEUTRAL_MOOD, M: 0, ...mood }, label: 'calm', ...rest });
const CLOSE = at({ O: 84, E: 66, M: 40 }, { label: 'close' });

function rig(options: { on?: boolean; her?: ForeheadHer; random?: number; hurt?: boolean; typing?: boolean; asleep?: boolean; busy?: boolean; faceOff?: boolean; inCall?: boolean; speaking?: boolean } = {}) {
  let now = 1_700_000_000_000, timers: (() => void)[] = [];
  const her = options.her ?? at({}), sent: PeekCommand[] = [], moments: string[] = [], happened: CloseHappened[] = [];
  const close = new CloseMomentsHost({ clock: () => now, random: () => options.random ?? 0.3, day: () => 'today', mood: () => ({ ...her.mood }), typing: () => options.typing === true,
    view: () => ({ expressions: options.faceOff !== true, snapshot: { primary: her.label, ...(options.hurt ? { hurt: { by: 'words' } } : {}) }, parameters: her.temperament ?? card() }) as never,
    moment: kind => { moments.push(kind); return true; }, happened: item => happened.push(item), forehead: () => options.on ?? true });
  const ports: PeekPorts = { clock: () => now, random: () => options.random ?? 0.3, idleSeconds: () => 120, asleep: () => options.asleep === true, inCall: () => options.inCall === true, userTalking: () => false, mood: () => ({ ...her.mood }),
    lastInteractionAt: () => null, answered: () => true, readingAloud: () => options.speaking === true, every: (_ms, run) => { timers.push(run); return () => { timers = timers.filter(t => t !== run); }; },
    close: oneCloseAtATime(close, () => options.busy === true), /* as the app hands it in (company/build.ts) */ body: bodyOf({ sleep: () => options.asleep === true }) };
  const link: PeekLink = { shown: () => true, fullscreen: () => false, send: c => sent.push(c), changed: () => {} };
  const host = new PeekDirectorHost(ports, link);
  return { host, close, moments, happened, starts: () => sent.filter((c): c is Extract<PeekCommand, { type: 'start' }> => c.type === 'start'), advance(ms: number) { now += ms; for (const t of [...timers]) t(); } };
}
const WAIT = { foreheadWait: { u: 0.1, v: 0.5 } };
/** Your hand comes from 300 px away in a quarter of a second and stays at (x, y). */
const hand = (ms: number, x: number, y: number) => ({ x: x - 300 * Math.max(0, 1 - ms / 250), y, buttons: 0, inside: true });

test('you wait on her forehead: at her usual she comes, to where your pointer is, and the page can read the plan', () => {
  const f = rig();
  f.host.report(WAIT);
  assert.equal(f.starts().length, 1);
  const plan = parseDirectorPlan(f.starts()[0].plan) as ReturnType<typeof planForehead> | null;
  assert.ok(plan, 'the page reads it');
  assert.equal(plan.kind, 'forehead'); assert.equal(plan.via, 'waited');
  assert.deepEqual(plan.spot, { u: 0.1, v: 0.5 });
  assert.ok(plan.bowRad! > 0.2);
});

test('off (as shipped) nothing of it happens: not the wait, not by herself, not a word from the page', () => {
  assert.equal(FOREHEAD_KNOBS.enabled, false); assert.equal(foreheadOn(), false);
  const f = rig({ on: false, her: CLOSE });
  f.host.report(WAIT); assert.equal(f.starts().length, 0);
  for (let i = 0; i < 40; i++) assert.notEqual(f.close.own({ shown: true, asleep: false, inCall: false, speaking: false }), 'forehead');
  const sent: unknown[] = [], page = new ForeheadWaitPage(async report => { sent.push(report); });
  for (let ms = 0; ms < 5000; ms += 16) page.frame(ms, hand(ms, 100, 80), () => ({ x: 100, y: 100, r: 100 }) as never, true, { width: 1000, height: 800 });
  assert.deepEqual(sent, []);
});

test('whether she wants to: her mood against her own usual, and her character', () => {
  const want = (her: ForeheadHer) => foreheadReading(her).want, usual = want(at({}));
  assert.ok(want(at({ O: 80 })) > usual + 0.1, 'closer than usual');
  assert.ok(want(at({ M: 60 })) > usual + 0.2, 'she has missed you');
  assert.ok(want(at({ C: 85, N: 80 })) < usual - 0.1, 'tense');
  assert.ok(want(at({}, { temperament: card({ close: 2 }) })) > usual, 'a close character');
  assert.ok(want(at({}, { temperament: card({ cautious: 2 }) })) < usual, 'a cautious one');
  // The same numbers are nothing special to someone whose usual they are: the readings are lifts (shared/mood/reading.ts).
  assert.equal(answerWait(at({})), 'come', 'at her usual she comes when you wait');
  assert.equal(ownForehead(at({}), 0), false, 'at her usual she does not think of it herself');
  assert.equal(ownForehead(at({ O: 60, E: 58, M: 15 }, { label: 'happy' }), 0), false, 'a good evening is not enough: closer than usual, or she has missed you');
  assert.equal(ownForehead(at({ O: 60, E: 52, M: 60 }, { label: 'longing' }), 0.1), true, 'she has missed you');
  assert.equal(ownForehead(CLOSE, 0.2), true); assert.equal(ownForehead(CLOSE, 0.99), false, 'not every time');
  assert.equal(answerWait(at({ C: 95, N: 90, O: 20 }, { temperament: card({ cautious: 2 }) })), 'shy', 'tense and cautious: she looks away');
});

test('hurt, upset or afraid she never starts it; waiting for her only makes her want it less (I-309 B18), and on an ordinary day she looks away without a blush', () => {
  for (const rest of [{ hurt: true }, { label: 'upset' as const }, { label: 'afraid' as const }]) {
    assert.equal(ownForehead({ ...CLOSE, ...rest }, 0), false);
    assert.equal(answerWait({ ...at({}), ...rest }), 'hurt', 'on an ordinary day she does not come');
    assert.equal(answerWait({ ...CLOSE, ...rest }), 'come', 'very close and missing you: she still can');
  }
  // Automatic expressions off: her face does not show it, she is hurt all the same.
  const g = rig({ her: at({}), hurt: true, faceOff: true }); g.host.report(WAIT);
  assert.equal((g.starts()[0].plan as { kind?: string }).kind, 'shy');
  const f = rig({ her: at({}), hurt: true });
  assert.equal(f.close.own({ shown: true, asleep: false, inCall: false, speaking: false }) === 'forehead', false);
  f.host.report(WAIT);
  const plan = f.starts()[0].plan as ReturnType<typeof planForehead>;
  assert.equal(plan.kind, 'shy'); assert.ok(plan.show <= 0.05, 'no blush, no smile');
  f.host.report({ id: f.starts()[0].id, phase: 'hold' });
  assert.deepEqual(f.moments, []); assert.deepEqual(f.happened, []);
});

test('it happened: the mood moment and the line for her next turn, once, when her forehead is there; a cancel before that writes nothing', () => {
  const f = rig(); f.host.report(WAIT);
  const id = f.starts()[0].id;
  f.host.report({ id, phase: 'lean' }); assert.deepEqual(f.moments, []);
  f.host.report({ id, phase: 'hold' }); f.host.report({ id, phase: 'hold' });
  assert.deepEqual(f.moments, ['forehead']); assert.equal(f.happened.length, 1); assert.equal(f.happened[0].kind, 'forehead');
  const g = rig(); g.host.report(WAIT); const gid = g.starts()[0].id;
  g.host.report({ id: gid, phase: 'back', cancelled: 'pull' }); g.host.report({ id: gid, phase: 'hold' });
  assert.deepEqual(g.moments, []);
  const spec = MOOD_MOMENTS.forehead;
  assert.ok(spec.delta.O! > 0 && spec.delta.C! < 0 && (spec.longingEase ?? 0) > 0); assert.equal(spec.delta.D, undefined, 'quiet: no thrill');
  assert.match(closeMomentLine(f.happened), /等你，你凑过去闭上眼，和用户额头抵着额头/, 'from her side, a fact');
});

test('what cannot happen now does not: asleep, in a call, reading aloud, typing, someone else close to you; the family\'s caps hold her own ones', () => {
  for (const options of [{ asleep: true }, { inCall: true }, { speaking: true }, { typing: true }, { busy: true }]) { const f = rig(options); assert.equal(f.host.report(WAIT), 'later', 'your hand that stays may ask again'); assert.equal(f.starts().length, 0, JSON.stringify(options)); }
  const base = { shown: true, asleep: false, inCall: false, speaking: false }, f = rig({ her: CLOSE, random: 0.1 });
  assert.equal(f.close.own(base), 'forehead');
  f.close.happened('forehead', 'own', 'pleased');
  assert.notEqual(f.close.own(base), 'forehead', 'not again straight away');
});

test('the plan: closed lids and a bow, slower when unsure, longer when she has missed you, a quiet way back; the page refuses one without its bow or place', () => {
  const plan = (her: ForeheadHer) => planForehead({ ...her, after: 'grin', via: 'own' }, () => 0.5);
  assert.ok(plan(at({ C: 85, N: 80 })).approachS > plan(at({})).approachS);
  assert.ok(plan(at({ M: 60 })).holdS > plan(at({})).holdS + 1);
  assert.equal(plan(at({})).after, 'pleased', 'no laugh, no wink after this');
  const good = plan(at({}));
  assert.deepEqual(parseCloseMomentPlan(JSON.parse(JSON.stringify(good))), good);
  assert.equal(parseCloseMomentPlan({ ...good, bowRad: undefined }), null); assert.equal(parseCloseMomentPlan({ ...good, spot: { u: 3, v: 0 } }), null); assert.equal(parseCloseMomentPlan({ ...good, bowRad: 2 }), null);
  const kiss = planCloseMoment({ kind: 'kiss', after: 'grin', via: 'own', mood: NEUTRAL_MOOD, label: 'close' }, () => 0.5);
  assert.equal('bowRad' in parseCloseMomentPlan(kiss)!, false, 'a kiss is as it was');
  assert.deepEqual(foreheadSpot({ u: 0.9, v: -0.8 }), { u: FOREHEAD_KNOBS.spotSide, v: FOREHEAD_KNOBS.foreheadV - 0.1 }, 'a pointer at the edge: she stays in the window');
  const rub = { ...good, extras: ['nuzzle' as const] }, steps = Array.from({ length: 200 }, (_, i) => nuzzleAt(rub, i / 60));
  assert.equal(steps[0], 0); assert.equal(nuzzleAt(rub, NUZZLE.fromS + NUZZLE.durS), 0); assert.ok(Math.max(...steps.map(Math.abs)) > 0.02);
  assert.ok(Math.max(...steps.slice(1).map((v, i) => Math.abs(v - steps[i]))) < 0.005, 'no step in it');
  assert.equal(nuzzleAt(good, 1.4) === 0 || good.extras.includes('nuzzle'), true);
});

/** 60 frames a second; her forehead at `place(t)`, the pointer at `pointer(t)`; when it was said (s). */
function wait(seconds: number, pointer: (t: number) => { x: number; y: number; buttons?: number }, place = (_t: number) => ({ x: 0, y: 0, r: 47 }), free = (_t: number) => true): number[] {
  const w = new ForeheadWait(), said: number[] = [];
  for (let i = 0; i <= seconds * 60; i++) {
    const t = i / 60, p = pointer(t);
    if (w.frame(t, { x: p.x, y: p.y, buttons: p.buttons ?? 0, inside: true }, place(t), free(t))) said.push(t);
  }
  return said;
}
const arrive = (t: number) => t < 0.5 ? { x: 200 - 400 * t, y: 0 } : { x: 0, y: 0 };

test('your pointer waits: moved onto her forehead and still, once; passing over, a button down or a mouse she walked under: nothing', () => {
  const said = wait(20, arrive);
  assert.equal(said.length, 1, 'said once, however long it stays'); assert.ok(said[0] > FOREHEAD_KNOBS.waitS && said[0] < FOREHEAD_KNOBS.waitS + 0.6, String(said));
  assert.deepEqual(wait(3, t => ({ x: 300 - 200 * t, y: 0 })), [], 'passing over');
  assert.deepEqual(wait(6, t => ({ ...arrive(t), buttons: 1 })), [], 'a button down');
  assert.deepEqual(wait(8, t => ({ x: 25 * Math.sin(8 * t), y: 0 })), [], 'patting her');
  assert.deepEqual(wait(8, () => ({ x: 0, y: 0 }), t => ({ x: Math.max(0, 300 - 100 * t), y: 0, r: 47 })), [], 'she walked under it');
  assert.equal(wait(12, t => t < 4 ? arrive(t) : t < 5 ? { x: 400, y: 0 } : arrive(t - 5)).length, 2, 'away and back: again');
});

// The try of c2749 (docs/claude/2026-12-27-walk-c2749-fixes.md): a right click on her head opened the panel, the mouse stayed where it was, and
// 1.3 s later she set off to lean her forehead on it: her face filled the screen beside the panel. Numbers as they were measured there.
test('a press on her forehead is something else (a panel, the box): the hand that stays after it is not waiting, until it goes away and comes back', () => {
  for (const [x, y, r] of [[391, 482, 218], [1184, 377, 95]] as const) for (const button of [1, 2]) {
    const place = foreheadPlace({ x, y, r } as never)!, spot = { x, y: y + 10 };
    const click = (t: number) => t < 0.5 ? { x: x + 400 - 800 * t, y: y + 10, buttons: 0 } : { ...spot, buttons: t >= 0.62 && t < 0.69 ? button : 0 };
    assert.deepEqual(wait(15, click, () => place), [], `r ${r}, button ${button}`);
    assert.equal(wait(20, t => t < 8 ? click(t) : t < 9 ? { x: x + 400, y } : t < 9.5 ? { x: x + 400 - 800 * (t - 9), y: y + 10 } : spot, () => place).length, 1, 'away and back, no press: she comes');
  }
});

// Seen in the real app: between the press and its release one move came from another mouse (the pointer of the computer itself, far away).
test('the pointer is somewhere else for a moment after a press (a second mouse, the box coming up): that is not your hand going away', () => {
  const place = foreheadPlace({ x: 1190, y: 379, r: 95 } as never)!, press = (t: number) => t < 0.4 ? { x: 1590 - 1000 * t, y: 389, buttons: 0 } : { x: 1190, y: 389, buttons: t >= 0.56 && t < 0.69 ? 2 : 0 };
  assert.deepEqual(wait(15, t => t >= 0.63 && t < 0.69 ? { x: 1535, y: 466, buttons: 0 } : press(t), () => place), []);
  assert.equal(wait(15, t => t >= 4 && t < 4.5 ? { x: 1535, y: 466 } : press(t), () => place).length, 1, 'half a second away is away');
});

test('a press shorter than a frame counts too: the page hears it as it happens, whichever button', () => {
  // Her cheek and her hair: the touch input takes that press before the page does, and the browser then sends no mousedown at all (seen in the real app).
  let presses = 0;
  const page0 = new EventTarget(); hearPresses(page0, () => { presses++; });
  page0.addEventListener('pointerdown', event => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
  for (let n = 0; n < 2; n++) page0.dispatchEvent(new Event('pointerdown', { cancelable: true }));
  assert.equal(presses, 2);
  const sent: unknown[] = [], page = new ForeheadWaitPage(async report => { sent.push(report); }, () => true);
  for (let ms = 0; ms < 6000; ms += 40) {
    if (ms === 400) page.pressed(100, 80); // down and up between two frames: the pointer never shows a button
    page.frame(ms, hand(ms, 100, 80), () => ({ x: 100, y: 100, r: 100 }) as never, true, { width: 1000, height: 800 });
  }
  assert.deepEqual(sent, []);
});

// An outside review (docs/claude/2026-12-27-walk-c2749-fixes.md 「独立审查」). The page as the app wires it: the press is heard at the pointer's own
// press, the frame a moment later with where the pointer is by then. `head`: her forehead's middle is (600, 282), 40 px round.
function pressAt(press: readonly [ms: number, x: number, y: number], pointer: (ms: number) => { x: number; y: number; inside?: boolean }, seen = (_ms: number) => true): number {
  const sent: unknown[] = [], page = new ForeheadWaitPage(async report => { sent.push(report); }, () => true), view = new EventTarget();
  hearPresses(view, (x, y) => page.pressed(x, y));
  for (let ms = 0, before = -1; ms < 6000; before = ms, ms += 40) {
    if (press[0] > before && press[0] <= ms) view.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: press[1], clientY: press[2] }));
    page.frame(ms, { buttons: 0, inside: true, ...pointer(ms) }, () => (seen(ms) ? { x: 600, y: 300, r: 100 } : null) as never, true, { width: 1000, height: 800 });
  }
  return sent.length;
}
test('a press beside her forehead is not one on it: the hand that goes on to her forehead right after is waiting (review 6)', () => {
  assert.equal(pressAt([200, 540, 282], ms => ({ x: ms < 200 ? 300 + ms : ms < 210 ? 540 : 600, y: 282 })), 1);
  assert.equal(pressAt([400, 600, 282], ms => ({ x: Math.min(600, 300 + ms), y: 282 })), 0, 'and one on it still is');
});
test('while another figure is on its way in the page has no pointer: that is not your hand going away (review 7)', () => {
  assert.equal(pressAt([400, 600, 282], ms => ({ x: Math.min(600, 300 + 2 * ms), y: 282, inside: !(ms >= 480 && ms < 880) })), 0);
  assert.equal(pressAt([400, 600, 282], ms => ({ x: Math.min(600, 300 + 2 * ms), y: 282 }), ms => !(ms >= 480 && ms < 880)), 0, 'nor does it know where her head is meanwhile');
});
test('you set the camera yourself: a quick press is still a press, and your hand on her forehead is on the camera, not waiting (review 8)', () => {
  const doc: Record<string, unknown> = {}, node = (): Record<string, unknown> => ({ append() {}, replaceChildren() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} }, style: {}, offsetWidth: 200, offsetHeight: 40, hidden: false, dataset: {}, addEventListener() {}, ownerDocument: doc });
  doc.createElement = node; const parent = node();
  let now = 0;
  const editor = new CameraEditor(parent as never, { rig: { size: 1, shownSize: 1, target: { zoom: 1 }, kept: {}, rebase() {}, hold() {}, set() {} } as never, silhouette: () => [{ x: 400, y: 200, width: 400, height: 500 }] as never,
    window: () => ({ width: 1000, height: 800 }), save() {}, held: () => false, changed() {}, clock: () => now });
  editor.open(); assert.equal(editor.active, true);
  for (const button of [0, 2]) {
    const sent: unknown[] = [], page = new ForeheadWaitPage(async report => { sent.push(report); }, () => true), view = new EventTarget();
    hearPresses(view, (x, y) => page.pressed(x, y));
    for (now = 0; now < 6000; now += 40) {
      if (now === 400) { view.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 600, clientY: 282 })); for (const type of ['mousedown', 'mouseup']) editor.pointer({ type, button, buttons: 0, clientX: 600, clientY: 282 } as never); }
      page.frame(now, { x: Math.min(600, 300 + 2 * now), y: 282, buttons: 0, inside: true }, () => ({ x: 600, y: 300, r: 100 }) as never, true, { width: 1000, height: 800 });
    }
    assert.deepEqual(sent, []);
  }
});

test('she sways as she stands and is busy with your touch at first: the hand that stays is still waiting (seen in the real app: she never came)', () => {
  const sway = (t: number) => ({ x: 55 * Math.sin(2 * Math.PI * t / 9), y: 0, r: 47 });
  assert.equal(wait(12, arrive, sway, t => t > 3.5).length, 1);
});

test('she cannot just now (she is finishing something): your hand that stays is asked for again, and is not asked for again once she has answered', async () => {
  const answers = ['later', 'later', 'taken'], sent: unknown[] = [], page = new ForeheadWaitPage(async report => { sent.push(report); return answers[sent.length - 1]; }, () => true);
  for (let ms = 0; ms < 20_000; ms += 50) { page.frame(ms, hand(ms, 100, 80), () => ({ x: 100, y: 100, r: 100 }) as never, true, { width: 1000, height: 800 }); await Promise.resolve(); await Promise.resolve(); }
  assert.equal(sent.length, 3);
  const f = rig({ typing: true }); assert.equal(f.host.report(WAIT), 'later');
  const g = rig(); assert.equal(g.host.report(WAIT), 'taken'); assert.equal(g.host.report(WAIT), 'later', 'she is already coming');
});

test('a hand that rests on her hair is still the hand that waits: only a pinch or a snack has her (seen in the real app: on the upper half of her forehead she never came)', () => {
  assert.equal(touchHasHer(null), false); assert.equal(touchHasHer({ contact: false, feeding: false } as never), false);
  assert.equal(touchHasHer({ contact: true, hover: 1, feeding: false, speed: 0 } as never), false, 'the touch input says contact for as long as the hand lies on her hair');
  assert.equal(touchHasHer({ feeding: true }), true); assert.equal(touchHasHer({ pinch: { pinching: true } }), true);
});

test('a hand left on the mouse that trembles: she comes once, not every half minute for as long as it lies there (seen in the real app: five times in two minutes)', () => {
  // She is away from 3 to 20 s after it is said and stands at home again after 25 s; the hand never leaves, 2 px every other second.
  const run = (hand: (t: number) => { x: number; y: number }) => { const w = new ForeheadWait(), said: number[] = [];
    for (let i = 0; i <= 180 * 60; i++) { const t = i / 60, since = t - (said.at(-1) ?? -99); if (w.frame(t, { ...hand(t), buttons: 0, inside: true }, { x: since > 3 && since < 20 ? 400 : 0, y: 0, r: 40 }, since > 25)) said.push(t); } return said; };
  const tremble = (t: number) => t < 0.5 ? { x: 200 - 400 * t, y: 0 } : { x: 2 * (Math.floor(t / 2) % 2), y: 0 };
  assert.equal(run(tremble).length, 1);
  assert.deepEqual(wait(20, t => ({ x: 2 * (Math.floor(t) % 2), y: 0 }), t => ({ x: Math.max(0, 300 - 100 * t), y: 0, r: 40 })), [], 'she walks under a mouse that is touched a little');
  assert.equal(run(t => t > 60 && t < 61 ? { x: 150, y: 0 } : tremble(t)).length, 2, 'your hand goes away and comes back: again');
});

test('she is sad, not at you: your hand held out to her is comfort and she comes; when she does not, she looks away without a blush', () => {
  // The label still says calm (难过 is missing you: shared/foundation/missing-you.ts); seen in the real app: she blushed and turned away.
  const down = { D: 16, O: 40, E: 26, N: 44, C: 76 }, wary = card({ cautious: 2.5, close: 0.4 });
  assert.equal(answerWait(at(down)), 'come'); assert.equal(answerWait(at(down, { label: 'concerned' })), 'come');
  assert.equal(answerWait(at(down, { temperament: wary })), 'hurt'); assert.equal(answerWait(at({}, { temperament: wary })), 'shy');
  assert.equal(answerWait(at({ C: 76, N: 75 })), 'shy', 'tense, not low');
  assert.equal(answerWait(at({ O: 40, C: 60 }, { label: 'disappointed' })), 'hurt');
  assert.equal(answerWait(at(down, { hurt: true })), 'hurt', 'hurt is another thing');
  const f = rig({ her: at(down, { temperament: wary }) }); f.host.report(WAIT); const plan = f.starts()[0].plan as { kind: string; show: number }; assert.equal(plan.kind, 'shy'); assert.ok(plan.show < 0.1);
});

test('the word to the host: only its own shape, inside the window; her forehead is above the middle of her head', () => {
  assert.deepEqual(parseForeheadWait(WAIT), WAIT);
  for (const bad of [null, [], {}, { foreheadWait: null }, { foreheadWait: { u: 0 } }, { foreheadWait: { u: 2, v: 0 } }, { foreheadWait: { u: NaN, v: 0 } }, { foreheadWait: { u: 0, v: 0, x: 1 } }, { ...WAIT, id: 'x' }]) assert.equal(parseForeheadWait(bad), null);
  assert.ok(foreheadPlace({ x: 10, y: 100, r: 50 } as never)!.y < 100);
  const sent: unknown[] = [], page = new ForeheadWaitPage(async report => { sent.push(report); }, () => true);
  for (let ms = 0; ms < 4000; ms += 16) page.frame(ms, hand(ms, 750, 200), () => ({ x: 750, y: 210, r: 90 }) as never, true, { width: 1000, height: 800 });
  assert.deepEqual(sent, [{ foreheadWait: { u: 0.5, v: 0.5 } }]);
});

test('it ends as the family does (a pull), and its knobs are inside their ranges', () => {
  assert.ok((ACTION_KINDS as readonly string[]).includes('forehead')); assert.deepEqual(ACTION_ENDS.forehead, ACTION_ENDS.kiss);
  for (const [key, [lo, hi]] of Object.entries(FOREHEAD_KNOB_RANGES)) { const v = FOREHEAD_KNOBS[key as keyof typeof FOREHEAD_KNOB_RANGES]; assert.ok(v >= lo && v <= hi, key); }
});

test('while another figure is on its way in, your pointer asks nothing of the one who is leaving', async () => {
  const main = await readFile(new URL('../src/unbound/main.ts', import.meta.url), 'utf8');
  assert.match(main, /head: headSpot, pointer: \(\) => swap\.changing \|\| eye\.editing \? \{ \.\.\.pointer, inside: false \} : pointer,/u);
});
