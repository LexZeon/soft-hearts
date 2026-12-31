// Round 4 (DeepSeek c614 §2, §3; docs/claude/2026-12-20-one-wrist-one-owner.md 第四轮): a touch belongs to the context it began in, on the host
// and in the windows alike, and the hand stays on her. The person is patting her and a new conversation begins: her mood token stays. The host
// kept the old pat open (its late doses counted in the new conversation), the windows still sent what was queued for it, and what she showed
// let go although the hand had not moved. Now the old touch ends once on both sides, nothing of it is taken later, and the hand goes on as a
// new one with no gap. The real MoodHost (its own clock) and the real full-screen touch input, frame by frame at 30 and 60 fps; the real
// CompanionService for the new conversation itself. Started from DeepSeek's repros.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { MoodHost } from '../electron/mood/mood';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import { cheekSessionOf } from '../src/mood';
import type { HairHold, TouchFeedback } from '../src/mood';
import { HerOutTouch } from '../src/unbound/her/out-touch';
import { HerOut } from '../src/unbound/her/out-page';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowStageInputs } from '../src/unbound/window-mode/window-stage-inputs';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import type { ProviderConfig } from '../shared/foundation/settings';
import type { MoodInput, MoodView } from '../shared/mood';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import { touchSurface } from './helpers/touch-dom';
import { steadyClock } from './helpers/steady-clock';

const clockNow = steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
async function inFolder(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-touch-context-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}

// ---- the host ----------------------------------------------------------------------------------------------------------------------
test('a new conversation ends the pat in progress at the host, once; its late dose counts nowhere, a new pat does', async () => {
  await inFolder(async directory => {
    const published: MoodView[] = [];
    const service = new CompanionService(directory, view => { published.push(view); });
    try {
      await service.load(); wireConversationKey(service);
      await service.context('gene', provider, 'Gene');
      const mood = service.mood, before = mood.get();
      mood.interaction({ token: before.token, conversation: before.conversation, sessionId: 'pat-old', type: 'phase', phase: 'rua' });
      assert.equal(mood.get().snapshot.phase, 'rua', 'fixture: she is being patted');
      published.length = 0;
      await service.newConversation();
      const after = mood.get();
      assert.equal(after.token, before.token, 'fixture: a new conversation keeps the mood token');
      assert.notEqual(after.conversation, before.conversation);
      assert.equal(after.snapshot.phase, 'idle', 'the old conversation\'s pat is over');
      const told = published.filter(view => view.conversation === after.conversation);
      assert.deepEqual(told.map(view => view.snapshot.phase), ['idle'], 'the windows hear it once, with the new conversation');
      const O = after.snapshot.values.O;
      clockNow.pass(60);
      for (const conversation of [before.conversation, undefined]) assert.throws(() => mood.interaction({ token: after.token, conversation, sessionId: 'pat-old', type: 'rua', id: `late-${conversation}`, activeMs: 200 }), /已失效|已过期/u);
      assert.ok(mood.get().snapshot.values.O <= O, 'nothing of the old pat reaches her mood in the new conversation');
      mood.interaction({ token: after.token, conversation: after.conversation, sessionId: 'pat-new', type: 'phase', phase: 'rua' });
      clockNow.pass(60);
      mood.interaction({ token: after.token, conversation: after.conversation, sessionId: 'pat-new', type: 'rua', id: 'new-dose', activeMs: 200 });
      assert.ok(mood.get().snapshot.values.O > O, 'the control: a pat of this conversation counts');
      await service.newConversation(); // and with nobody touching her: her view goes out, nothing else
      assert.equal(mood.get().snapshot.phase, 'idle');
    } finally { await service.flush().catch(() => {}); }
  });
});

test('an input is taken only in the conversation it was made in: a late "a pat begins" never opens one in the next', async () => {
  await inFolder(async directory => {
    let conversation = 'conv-1';
    const host = new MoodHost(directory, () => {}, () => 10_000);
    try {
      await host.load(); host.activate('gene'); host.setConversationSource(() => conversation);
      const token = host.get().token, send = (input: Record<string, unknown>) => host.interaction({ token, ...input });
      const inputs: Record<string, unknown>[] = [{ sessionId: 'late', type: 'phase', phase: 'rua' }, { sessionId: 'late', type: 'phase', phase: 'cheek' },
        { sessionId: 'late', type: 'phase', phase: 'food-wait' }, { sessionId: 'wake', id: 'wake', type: 'wake' }];
      conversation = 'conv-2'; host.conversationChanged();
      for (const input of inputs) {
        assert.throws(() => send({ ...input, conversation: 'conv-1' }), /已失效/u, `${input.type} ${input.phase ?? ''} of the last conversation`);
        assert.equal(host.get().snapshot.phase, 'idle', 'nothing opened');
      }
      for (const [i, input] of inputs.entries()) send({ ...input, sessionId: `now-${i}`, conversation: 'conv-2' }); // the control: each is taken where it was made
      send({ sessionId: 'older-window', type: 'phase', phase: 'rua' }); // a window that knew no conversation yet: read by its token
      assert.equal(host.get().snapshot.phase, 'rua');
    } finally { await host.flush(); }
  });
});

// ---- the window: the real full-screen touch input over the real host ------------------------------------------------------------------
async function page(t: TestContext, directory: string, fps: number, hair: string[] | null = null, strength: number | null = null) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  let now = 100_000, conversation = 'conv-1';
  const listeners = new Set<(view: MoodView) => void>();
  const host = new MoodHost(directory, view => { for (const tell of listeners) tell(structuredClone(view)); }, () => now);
  await host.load(); host.activate('gene'); host.setConversationSource(() => conversation);
  const { surface, pointer } = touchSurface(() => now);
  const sent: MoodInput[] = [], taken: MoodInput[] = [], notices: string[] = [], contact: (TouchFeedback | null)[] = [], interacting: boolean[] = [];
  let wait: Promise<void> | null = null;
  const touch = new HerOutTouch(surface, {
    getMood: async () => host.get(), onMood: tell => { listeners.add(tell); return () => { listeners.delete(tell); }; },
    moodInteraction: async input => { sent.push(input); const held = wait; wait = null; if (held) await held; const answer = host.interaction(input); taken.push(input); return answer; },
  }, {
    region: () => ({ x: 700, y: 200, radius: 40, referenceWidth: 80, mouthX: 700, mouthY: 260, mouthRadius: 20,
      cheeks: [{ side: 'left', x: 670, y: 245, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 80 }] }),
    canTouch: () => true, pinchStrength: () => strength, view: () => {}, contact: feedback => { contact.push(feedback); }, interacting: on => { interacting.push(on); }, notice: message => { notices.push(message); },
    ...(hair ? { hairStart: (): HairHold => { hair.push('start'); return { move: x => { hair.push(`move ${x}`); }, release: () => { hair.push('release'); }, cancel: () => { hair.push('cancel'); } }; } } : {}),
  });
  touch.start(); await flush();
  let owed = 0;
  return {
    host, touch, sent, taken, notices, contact, interacting, pointer,
    /** `seconds` of frames; `each` is what the hand does on a frame (its time since `from` in seconds). */
    async run(seconds: number, each: (at: number) => void = () => {}) {
      for (let i = 0; i < Math.round(seconds * fps); i++) {
        owed += 1000 / fps; const step = Math.floor(owed); owed -= step;
        now += step; each(now / 1000); t.mock.timers.tick(step); await flush();
      }
    },
    /** The user presses 新对话 (the token stays); `token`: a long pause or her card in place; `who`: another character. */
    async change(to: { conversation?: string; token?: boolean; who?: string }) {
      if (to.conversation) conversation = to.conversation;
      if (to.who) host.activate(to.who); else if (to.token) host.invalidate();
      host.conversationChanged(); await flush();
    },
    hold(): () => void { let release!: () => void; wait = new Promise<void>(resolve => { release = resolve; }); return release; },
    async close() { touch.dispose(); await flush(); await host.flush(); t.mock.timers.reset(); },
  };
}
const sessions = (inputs: readonly MoodInput[], type: MoodInput['type']) => [...new Set(inputs.filter(input => input.type === type).map(input => input.sessionId))];
const letGo = (contact: readonly (TouchFeedback | null)[]) => contact.filter(feedback => !feedback || !(feedback.contact || feedback.feeding)).length;
const stroke = (p: { pointer(type: string, x: number, y: number): void }) => (at: number) => p.pointer('pointermove', 700 + 14 * Math.sin(at * 7), 195);

for (const fps of [30, 60]) for (const [what, to] of [['a new conversation', { conversation: 'conv-2' }], ['a new mood token', { token: true }]] as const) {
  test(`${fps} fps, ${what} while she is being patted: the hand goes on as a new pat, with no gap`, async t => {
    await inFolder(async directory => {
      const outcome = async (change: boolean) => {
        const p = await page(t, directory, fps);
        try {
          await p.run(1.2, stroke(p));
          const [old] = sessions(p.taken, 'phase'), from = { contact: p.contact.length, sent: p.sent.length, taken: p.taken.length, interacting: p.interacting.length };
          assert.ok(old && p.taken.some(input => input.type === 'rua'), 'fixture: the pat is counted');
          if (change) await p.change(to);
          const phases: string[] = [];
          await p.run(1.2, at => { stroke(p)(at); phases.push(p.host.get().snapshot.phase); });
          const O = p.host.get().snapshot.values.O;
          const after = { old, sent: p.sent.slice(from.sent), taken: p.taken.slice(from.taken), contact: p.contact.slice(from.contact), phases, O, notices: [...p.notices], interacting: p.interacting.slice(from.interacting) };
          p.pointer('pointerleave', 0, 0); await p.run(0.5);
          assert.equal(p.host.get().snapshot.phase, 'idle', 'the hand leaves: the pat ends');
          return after;
        } finally { await p.close(); }
      };
      const moved = await outcome(true), same = await outcome(false);
      const doses = (inputs: readonly MoodInput[]) => inputs.reduce((sum, input) => sum + (input.type === 'rua' ? input.activeMs : 0), 0);
      console.log(`[c614 pat ${fps} fps, ${what}] let go ${letGo(moved.contact)} times (same conversation ${letGo(same.contact)}); frames patted at the host ${moved.phases.filter(phase => phase === 'rua').length}/${moved.phases.length}; counted ${Math.round(doses(moved.taken))} ms (same ${Math.round(doses(same.taken))} ms); inputs of the old pat sent ${moved.sent.filter(input => input.sessionId === moved.old).length}`);
      assert.equal(letGo(moved.contact), 0, 'she never feels the hand let go');
      const at = ({ x, y, velocityX }: TouchFeedback) => [x, y, velocityX];
      assert.deepEqual(moved.contact.map(feedback => at(feedback!)), same.contact.map(feedback => at(feedback!)), 'what reaches her body is what the same conversation gives');
      assert.deepEqual(moved.sent.filter(input => input.sessionId === moved.old), [], 'nothing of the old pat is sent after the change');
      assert.equal(sessions(moved.sent, 'phase').length, 1, 'one new pat');
      assert.ok(moved.phases.every(phase => phase === 'rua'), 'the host has her patted all the way');
      assert.ok(doses(moved.taken) > 700, `the new pat counts (${doses(moved.taken)} ms of 1200)`);
      assert.equal(moved.interacting.includes(false), false, 'the window never says the touch ended');
      assert.deepEqual(moved.notices, [], 'and no refusal is shown to the user');
    });
  });
}

test('a hand resting still on her head: it is still a pat in the new conversation, until it leaves', async t => {
  await inFolder(async directory => {
    const p = await page(t, directory, 60);
    try {
      await p.run(0.6, stroke(p)); await p.run(0.5); // it stops moving and rests there
      const from = p.contact.length, [old] = sessions(p.taken, 'phase');
      await p.change({ conversation: 'conv-2' }); await p.run(0.5);
      assert.equal(p.host.get().snapshot.phase, 'rua');
      assert.notEqual(sessions(p.taken, 'phase').at(-1), old, 'as a new pat');
      assert.equal(letGo(p.contact.slice(from)), 0);
      p.pointer('pointerleave', 0, 0); await p.run(0.5);
      assert.equal(p.host.get().snapshot.phase, 'idle');
      const sent = p.sent.length; await p.change({ conversation: 'conv-3' }); await p.run(0.3);
      assert.equal(p.sent.length, sent, 'the control: no hand on her, nothing begins');
    } finally { await p.close(); }
  });
});

test('the pat\'s first word still on its way when the conversation changes, and the hand leaves at once: nothing stays open', async t => {
  await inFolder(async directory => {
    const p = await page(t, directory, 60);
    try {
      const release = p.hold();
      p.pointer('pointermove', 700, 195); await flush();
      assert.equal(p.sent.length, 1, 'fixture: "a pat begins" is on its way');
      await p.change({ conversation: 'conv-2' });
      p.pointer('pointerleave', 0, 0); release(); await p.run(0.6);
      assert.equal(p.host.get().snapshot.phase, 'idle', 'she is not left being patted by nobody');
      assert.deepEqual(p.notices, [], 'the late one is dropped without a word');
    } finally { await p.close(); }
  });
});

test('a held cheek goes on as a new pinch: the same hold on her face, and its release counts once in the new conversation', async t => {
  await inFolder(async directory => {
    const p = await page(t, directory, 60);
    try {
      const drag = (at: number) => p.pointer('pointermove', 670 + 12 * Math.sin(at * 5), 245, { buttons: 1 });
      p.pointer('pointerdown', 670, 245, { buttons: 1 }); await p.run(0.5, drag);
      const spot = p.contact.at(-1)!.pinch!.spot!, old = cheekSessionOf(spot), from = p.contact.length;
      await p.change({ conversation: 'conv-2' }); await p.run(0.6, drag);
      assert.ok(p.contact.slice(from).every(feedback => feedback?.pinch?.pinching && feedback.pinch.spot === spot), 'the same hold all the way (the soft layer never lets go)');
      assert.notEqual(cheekSessionOf(spot), old, 'as a new pinch: her face for it is its own');
      assert.equal(p.host.get().snapshot.phase, 'cheek');
      p.pointer('pointerup', 670, 245); await p.run(0.4);
      assert.deepEqual(p.taken.filter(input => input.type === 'cheek').map(input => [input.sessionId, input.conversation]), [[cheekSessionOf(spot), 'conv-2']]);
      assert.equal(p.host.get().snapshot.phase, 'idle'); assert.deepEqual(p.notices, []);
    } finally { await p.close(); }
  });
});

test('a hard pull on a held cheek is told once for the whole hold, and the new pinch names the press it began as', async t => {
  await inFolder(async directory => {
    const p = await page(t, directory, 60, null, 0.9);
    try {
      p.pointer('pointerdown', 670, 245, { buttons: 1 }); await p.run(0.6);
      const [press] = sessions(p.taken, 'phase');
      for (const conversation of ['conv-2', 'conv-3']) { await p.change({ conversation }); await p.run(0.6); }
      assert.deepEqual(p.taken.filter(input => input.type === 'cheek-step').map(input => input.sessionId), [press], 'she is not asked to pick her face again');
      const phases = p.taken.filter(input => input.type === 'phase');
      assert.equal(new Set(phases.map(input => input.sessionId)).size, 3); assert.deepEqual(phases.map(input => (input as { press?: string }).press), [undefined, press, press]);
      p.pointer('pointerup', 670, 245); await p.run(0.4); assert.equal(p.host.get().snapshot.phase, 'idle'); assert.deepEqual(p.notices, []);
    } finally { await p.close(); }
  });
});

test('a snack at her mouth stays there: she gets ready again in the new conversation and eats it', async t => {
  await inFolder(async directory => {
    const p = await page(t, directory, 60);
    try {
      const file = { name: 'cake.png', type: 'image/png', size: 1000 };
      const over = () => p.pointer('dragover', 700, 260, { dataTransfer: { types: ['Files'], files: [file] } });
      await p.run(0.9, over);
      assert.equal(p.host.get().snapshot.phase, 'food-ready', 'fixture: her mouth is open');
      const from = p.contact.length;
      await p.change({ conversation: 'conv-2' }); await p.run(0.9, over);
      assert.equal(letGo(p.contact.slice(from)), 0, 'the snack never leaves her');
      assert.equal(p.host.get().snapshot.phase, 'food-ready', 'ready again');
      p.pointer('drop', 700, 260, { dataTransfer: { types: ['Files'], files: [file] } }); await p.run(0.2);
      assert.equal(p.taken.filter(input => input.type === 'food').length, 1); assert.deepEqual(p.notices, []);
      const bite = p.contact.length; await p.change({ conversation: 'conv-3' }); // just bitten: she chews it to the end
      assert.equal(letGo(p.contact.slice(bite)), 0); await p.run(1.2);
      assert.equal(p.host.get().snapshot.phase, 'idle'); assert.equal(p.touch.phase, 'idle');
    } finally { await p.close(); }
  });
});

test('a held strand of hair stays in the hand; another character lets everything go', async t => {
  await inFolder(async directory => {
    const hair: string[] = [], p = await page(t, directory, 60, hair);
    try {
      p.pointer('pointerdown', 700, 190, { buttons: 1 });
      await p.change({ conversation: 'conv-2' });
      p.pointer('pointermove', 720, 190, { buttons: 1 }); p.pointer('pointerup', 720, 190);
      assert.deepEqual(hair, ['start', 'move 720', 'release'], 'held through the new conversation');
      p.pointer('pointerdown', 700, 190, { buttons: 1 }); await p.change({ who: 'aoi', conversation: 'conv-9' });
      assert.equal(hair.at(-1), 'cancel', 'another character: the strand is not hers');
      p.pointer('pointerup', 700, 190);
      await p.run(0.5, stroke(p));
      assert.equal(p.host.get().snapshot.phase, 'rua', 'fixture: the hand is on aoi');
      const from = p.contact.length, sent = p.sent.length;
      await p.change({ who: 'gene', conversation: 'conv-2' }); await p.run(0.3);
      assert.equal(p.contact.slice(from)[0]?.contact ?? false, false, 'back to gene: the pat was aoi\'s');
      assert.equal(p.host.get().snapshot.phase, 'idle'); assert.equal(p.sent.length, sent, 'nothing begins until the hand moves on her');
    } finally { await p.close(); }
  });
});

// ---- her face ----------------------------------------------------------------------------------------------------------------------
// (Under a held cheek: tests/pinch-goes-on.test.ts, with the host's real answers for the pinch.)
for (const fps of [30, 60]) {
  test(`${fps} fps: her face under a pat is the same frame by frame whether or not a new conversation begins`, () => {
    const outcome = (next: { conversation?: string; token?: string; characterId?: string }) => {
      const face = new WindowFace(), view = { ...faceView({ characterId: 'gene', token: 't' }), conversation: 'conv-1' }, dt = 1 / fps;
      face.attach(syntheticRig()); face.setMood(view);
      const frames: { smile: number; lids: number; yaw: number; roll: number }[] = [];
      const run = (seconds: number) => { for (let i = 0; i < seconds * fps; i++) {
        const x = 0.3 * Math.sin(frames.length * dt * 5);
        face.setContact({ ...EMPTY_CONTACT, contact: true, hover: 1, x, y: -0.1, velocityX: 0.4, speed: 0.4 });
        const f = face.frame(dt, { shown: true, adjusting: false, voiced: false, speaking: false });
        frames.push({ smile: (f.expr as Record<string, number>).smileEyes ?? 0, lids: f.lids, yaw: f.head.yaw, roll: f.head.roll + (f.neck?.roll ?? 0) });
      } };
      run(1.5); const from = frames.length; face.setMood({ ...view, ...next, revision: 2 });
      const held = (face as unknown as { contact: { contact: boolean } }).contact.contact;
      run(1.5);
      const step = (key: 'smile' | 'lids' | 'yaw' | 'roll') => Math.max(...frames.slice(from).map((f, i) => Math.abs(f[key] - frames[from + i - 1][key])));
      return { frames, held, step: { smile: step('smile'), lids: step('lids'), yaw: step('yaw'), roll: step('roll') } };
    };
    const show = (s: Record<string, number>) => Object.entries(s).map(([key, value]) => `${key} ${value.toFixed(4)}`).join(', ');
    const same = outcome({}), moved = outcome({ conversation: 'conv-2' }), other = outcome({ characterId: 'aoi', token: 't2' });
    console.log(`[c614 face pat ${fps} fps] largest step after the change: new conversation ${show(moved.step)}; same ${show(same.step)}`);
    assert.deepEqual(moved.frames, same.frames, 'the hand is still on her: nothing dips and comes back');
    assert.equal(moved.held, true); assert.equal(other.held, false, 'the control: another character starts without the hand');
  });
}

test('the strand of hair on her body: held through a new conversation, let go when it is not her any more (both windows)', () => {
  const view = (characterId: string, conversation: string) => ({ ...faceView({ characterId, token: 't' }), conversation });
  const quiet = new Proxy({}, { get: () => () => {} });
  const small = (stage: Record<string, unknown>, next: MoodView | null) => { (WindowStageInputs.prototype.setMood as (view: unknown) => void).call(stage, next); };
  const full = (stage: Record<string, unknown>, next: MoodView | null) => { HerOut.prototype.applyMood.call(stage as never, next); };
  for (const [name, apply] of [['small', small], ['full', full]] as const) {
    let cancelled = 0;
    const stage: Record<string, unknown> = { hairPinch: { cancel: () => { cancelled++; } }, face: quiet, motions: quiet, pace: quiet, idleHold: quiet, lively: {}, dispositions: null, moodView: null, view: null };
    apply(stage, view('gene', 'conv-1')); cancelled = 0;
    apply(stage, view('gene', 'conv-1')); apply(stage, view('gene', 'conv-2'));
    assert.equal(cancelled, 0, `${name}: still in the hand`);
    apply(stage, view('aoi', 'conv-9')); assert.equal(cancelled, 1, `${name}: another character`);
    apply(stage, null); assert.equal(cancelled, 2, `${name}: no view of her any more`);
  }
});
