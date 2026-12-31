// I-291: a pinch on her hair is a touch to her, on the held cheek's road: the pinching hand shows, one host session with her face picked from her
// mood, one report that writes back, words that say hair. A shield over her cheek is no touch. Before 2026-12-23 hair told her nothing at all.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { StageTouchMood } from '../electron/mood/stage-touch';
import { TouchBrain } from '../electron/mood/touch/brain';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import { contactsToTell, contactWords } from '../shared/mood/her-state';
import { herStateWords } from '../shared/mood/her-state-words';
import { moodEventSource } from '../shared/mood/journal-entries';
import type { MoodEvent } from '../shared/foundation/mood';
import { TouchInput, type HairHold } from '../src/mood';
import { cheekPinchOf } from '../src/mood/hair-hold';
import { MoodTouchSession, type LocalMoodInput } from '../src/mood/touch-session';
import { pinched } from './helpers/hair-pinch-runs';
import { SEVEN } from './helpers/mood-body-view';
import { stamped } from './helpers/stamped';

/** The touch input on a page that shows its hand; `hair`: what a press takes. */
function page(t: TestContext, hair: 'lock' | 'none' | 'shield', strength = .8) {
  let now = 0, cap: number | null = null, gone = false;
  const element = () => ({ style: new Proxy({} as Record<string, unknown>, { get: (o, k: string) => k === 'getPropertyValue' || k === 'getPropertyPriority' ? (n: string) => String(o[n] ?? '') : k === 'setProperty' ? (n: string, v: string) => { o[n] = v; }
    : k === 'removeProperty' ? (n: string) => { delete o[n]; } : o[k] }), hidden: true, textContent: '', dataset: {}, setAttribute() {}, remove() {}, append() {} });
  const hand = element(), view = Object.assign(new EventTarget(), { performance: { now: () => now }, innerWidth: 400, innerHeight: 400 });
  const owner = Object.assign(new EventTarget(), { defaultView: view, hidden: false, body: { append() {} }, createElement: () => hand });
  const surface = Object.assign(new EventTarget(), { ownerDocument: owner, style: element().style, contains: () => false, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
    setPointerCapture: (id: number) => { cap = id; }, hasPointerCapture: (id: number) => cap === id, releasePointerCapture: () => { cap = null; } });
  const sent: LocalMoodInput[] = [], feedback: { pinching: boolean; part?: 'hair' }[] = [], hairLog: string[] = [];
  const session = new MoodTouchSession(input => { sent.push(input); }, { set: callback => { callback(); return 1; }, clear() {} });
  const hold: HairHold = { move: () => { hairLog.push('move'); }, release: () => { hairLog.push('release'); }, cancel: () => { hairLog.push('cancel'); }, strength: () => strength, held: () => !gone };
  const input = new TouchInput(surface as unknown as HTMLElement, { getHeadRegion: () => ({ x: 200, y: 200, radius: 50, referenceWidth: 100, cheeks: hair === 'shield' ? [{ side: 'left', x: 150, y: 150, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 12, referenceWidth: 100 }] : [] }),
    hairStart: () => hair === 'lock' ? hold : null, blocksCheekStart: () => hair === 'shield', claimCoveredCheek: true, pinchStrength: () => .1,
    onState: state => session.state(state), onFeedback: f => { if (f.pinch) feedback.push(f.pinch); }, onEvent: event => session.event(event) });
  t.after(() => input.dispose());
  const send = (type: string, x: number, y = 150, ms = 100) => { now += ms; surface.dispatchEvent(Object.assign(stamped(new Event(type, { cancelable: true }), now), { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' || type === 'pointermove' && cap === null ? 0 : 1, isPrimary: true, pointerType: 'mouse', pointerId: 1 })); };
  return { input, send, sent, feedback, hairLog, letGo: () => { gone = true; }, hand: () => hand.hidden ? null : hand.textContent };
}

test('the pinching hand shows when hair is really held, follows, and goes with it; no hand over nothing or over a shield', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a = page(t, 'lock');
  a.send('pointermove', 150); assert.notEqual(a.hand(), '🤏', 'not before the press');
  a.send('pointerdown', 150); assert.equal(a.hand(), '🤏');
  a.send('pointermove', 165); a.send('pointermove', 180); a.send('pointermove', 195); assert.equal(a.hand(), '🤏');
  a.send('pointerup', 195); assert.equal(a.hand(), null);
  assert.deepEqual(a.hairLog, ['move', 'move', 'move', 'release']);
  for (const kind of ['none', 'shield'] as const) {
    const b = page(t, kind); b.send('pointerdown', 150); assert.notEqual(b.hand(), '🤏', kind);
    b.send('pointermove', 180); b.send('pointerup', 190); assert.deepEqual(b.sent, [], `${kind} tells her nothing`); assert.equal(b.feedback.some(f => f.pinching), false);
  }
  const c = page(t, 'lock'); c.send('pointerdown', 150); c.input.reset(); assert.equal(c.hand(), null); assert.deepEqual(c.hairLog, ['cancel']);
});

test('the stage lets the lock go by itself (the hair switch, another model): the hand and the touch end with it, and nothing is counted', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a = page(t, 'lock'); a.send('pointerdown', 150); for (let x = 160; x <= 210; x += 10) a.send('pointermove', x);
  t.mock.timers.tick(101); assert.equal(a.hand(), '🤏', 'still held');
  a.letGo(); t.mock.timers.tick(101); assert.equal(a.hand(), null); assert.equal(a.input.hairHeld, false);
  assert.equal((a.sent.at(-1) as { phase?: string }).phase, 'idle'); assert.ok(!a.sent.some(i => i.type === 'cheek'));
});

test('one session, one measured report with how far the lock itself was drawn, said to be her hair all the way', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a = page(t, 'lock');
  a.send('pointerdown', 150); for (let x = 160; x <= 210; x += 10) a.send('pointermove', x);
  t.mock.timers.tick(300); // the strength's steps are told while it is held, as for a cheek
  a.send('pointerup', 210);
  assert.deepEqual(a.sent.map(i => i.type === 'phase' ? i.phase : i.type), ['cheek', 'cheek-step', 'cheek', 'idle']);
  const [phase, , report] = a.sent as [{ part?: string; sessionId: string }, unknown, { part?: string; strength?: number; activeMs: number; sessionId: string }];
  assert.equal(phase.part, 'hair'); assert.equal(report.part, 'hair'); assert.equal(report.strength, .8, 'the lock\'s own, not the cheek\'s .1'); assert.equal(report.sessionId, phase.sessionId);
  assert.ok(a.feedback.filter(f => f.pinching).every(f => f.part === 'hair'), 'her soft cheek is not the one held');
  assert.ok(a.feedback.filter(f => f.pinching).every(f => cheekPinchOf(f) === null)); const cheek: { side: string; part?: 'hair' } = { side: 'left' }; assert.equal(cheekPinchOf(cheek), cheek); assert.equal(cheekPinchOf(undefined), null);
  const quiet = page(t, 'lock'); quiet.send('pointerdown', 150); quiet.send('pointerup', 150);
  assert.ok(!quiet.sent.some(i => i.type === 'cheek'), 'a tap is no pinch');
});

test('a new conversation with her hair in your hand: it goes on as a new session of the same press', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a = page(t, 'lock'); a.send('pointerdown', 150); a.send('pointermove', 170); assert.equal(a.input.renew(), true);
  const [first, second] = a.sent as { sessionId: string; press?: string; part?: string }[];
  assert.notEqual(second.sessionId, first.sessionId); assert.equal(second.press, first.sessionId); assert.equal(second.part, 'hair');
  assert.equal(a.input.hairHeld, true); assert.equal(a.hand(), '🤏');
});

async function her(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-hair-mood-')), clock = { now: 1_000_000 }, rows: { kind: string; part: string | null }[] = [];
  const host = new MoodHost(directory, () => {}, () => clock.now, { touchFeedEffect: new FixedTouchFeedEffect() });
  await host.load(); host.activate('gene');
  t.after(async () => { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const brain = new TouchBrain({ mood: () => host, dispositions: () => ({ shy: 50, clingy: 50, excitable: 50, playful: 50, soft: 50, moody: 50 }) as never, clock: () => clock.now, random: () => .5,
    journal: row => { rows.push(row as never); }, timers: { set: run => { run(); return 0; }, clear() {} } });
  host.setTouchPort(brain.moodPort);
  const say = (value: Record<string, unknown>) => host.interaction({ token: host.get().token, sessionId: 'h1', ...value });
  return { host, clock, brain, rows, say };
}

test('the host: her face for it, the same small lift as a pinched cheek, and every word says hair', async t => {
  const { host, clock, brain, rows, say } = await her(t), before = host.get().snapshot.values;
  const held = say({ type: 'phase', phase: 'cheek', part: 'hair' });
  assert.equal(held.touchFace?.kind, 'pinch'); assert.equal(held.touchFace?.part, 'hair');
  assert.deepEqual(held.snapshot.values, before, 'taking hold earns nothing');
  assert.equal(herStateWords(held as never, clock.now).doing, '正被你捏着头发');
  clock.now += 600;
  const after = say({ type: 'cheek', id: 'h1-release', activeMs: 500, strength: .5, part: 'hair' }).snapshot;
  assert.ok(after.values.O > before.O && after.values.E > before.E, 'it writes back');
  assert.equal(after.reason, '有效捏头发'); assert.equal(moodEventSource('rua', after.reason), 'hair');
  assert.equal(rows[0]?.kind, 'pinch'); assert.equal(rows[0]?.part, 'hair');
  const told = contactsToTell(host.recentContacts(), '', clock.now);
  assert.deepEqual(told, ['hair']); assert.equal(contactWords(told), '用户刚才捏了捏你的头发。');
  assert.match(brain.chatWords(told), /捏了捏你的头发/); assert.doesNotMatch(brain.chatWords(told), /捏你的脸/u);
  assert.equal(contactsToTell(host.recentContacts(), '最近原因：有效捏头发', clock.now).length, 0, 'said once a turn');
  const cheek = await her(t); cheek.say({ type: 'phase', phase: 'cheek' }); cheek.clock.now += 600;
  assert.deepEqual(cheek.say({ type: 'cheek', id: 'h1-release', activeMs: 500, strength: .5 }).snapshot.values, after.values, 'worth what a pinched cheek is');
  assert.equal(cheek.host.get().snapshot.reason, '有效捏脸'); assert.equal(cheek.rows[0]?.part, 'face');
});

test('the host takes no other part and no other field; the second character on stage goes the same road', async t => {
  const { host, say } = await her(t);
  for (const bad of [{ part: 'face' }, { part: null }, { hair: true }, { part: 'hair', side: 'left' }]) assert.throws(() => say({ type: 'phase', phase: 'cheek', ...bad }), /捏脸输入字段不正确/);
  assert.equal(host.get().snapshot.phase, 'idle');
  let now = 1_000; const events: MoodEvent[] = [];
  const second = new StageTouchMood({ event: (event: MoodEvent) => { events.push(event); }, lift: () => true, view: (id: string) => ({ characterId: id, token: 't', conversation: null }) as never, clock: () => now } as never);
  second.interaction('mumi', { token: 't', sessionId: 's', type: 'phase', phase: 'cheek', part: 'hair' }); now += 600;
  second.interaction('mumi', { token: 't', sessionId: 's', type: 'cheek', id: 's-release', activeMs: 400, part: 'hair' });
  assert.equal((events[1] as { reason?: string }).reason, '有效捏头发');
});

test('her face for it follows her mood: at her usual the usual one, close, low, tense and sleepy not all the same', () => {
  const faces = Object.fromEntries(Object.entries(SEVEN).map(([id, state]) => [id, pinched(state, 'hair').face]));
  assert.ok(new Set(Object.values(faces)).size >= 3, JSON.stringify(faces));
  assert.notEqual(faces.tense, faces.baseline);
  assert.equal(pinched({ baseline: { O: 65, C: 40 } }, 'hair').face, faces.baseline, 'against her own baseline, not a fixed 50');
});
