// 2026-12-25 (docs/claude/2026-12-25-audit-c642-643-senses-out.md): once she is back in the small window, nothing the app turned on for her
// stays on or comes on again: every sense, every way back, in any order. Through the real switches, media runtime, permission bundle, entry
// and call controller (tests/helpers/panel-run.ts); only the windows, the devices and the disk are stand-ins.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLE_ITEMS, PermissionBundle, type BundleFacts, type BundleItem } from '../electron/unbound/permission-bundle';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import { FACE, profile, run, settle, type Run } from './helpers/panel-run';

const NONE: BundleFacts = { camera: false, images: false, microphone: false, screen: false, listen: false, face: false };
const turns = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise<void>(done => setImmediate(done)); };
const never = () => new Promise<void>(() => {});
const on = (r: Run) => BUNDLE_ITEMS.filter(item => r.seen()[item]);

/** A real call on the run's own microphone, as electron/wiring/voice-wiring.ts wires it. */
function callsOn(r: Run): VoiceCallController {
  return new VoiceCallController({
    voiceInput: () => ({ on: r.runtime.state.voiceInput === true, owner: r.runtime.state.voiceOwner ?? null }),
    turnOnVoice: async () => { r.host({ voiceInput: true }); return true; }, turnOffVoice: () => r.host({ voiceInput: false }),
    windowShown: () => true, out: () => r.mode !== 'normal', wake: () => null, asleep: () => false, fillers: () => null, keepWarm: () => {}, silenceHangUpMs: () => null,
    publish: () => {}, now: () => 0, timers: { set: () => 0, clear: () => {} },
  });
}
/** Saves are kept in memory: these tests are about the senses, and how long the disk takes under load is not theirs to wait for. */
const started = (t: TestContext, directory: string, options: Parameters<typeof run>[2] = {}) => run(t, directory, { save: async () => {}, ...options });
async function withCall(t: TestContext) {
  let calls: VoiceCallController | null = null;
  const r = await started(t, await profile(t), { callOpenedMicrophone: () => calls?.openedMicrophone === true });
  calls = callsOn(r);
  return { r, calls };
}

// ---- the microphone a call had opened -------------------------------------------------------------------------------------------

test('privacy: a call from the small window goes out with her and is hung up there: back home the microphone it had opened is off', async t => {
  const { r, calls } = await withCall(t);
  await calls.start('pet', 'button'); // no-pet-ok: VoiceCallOwner value
  await r.out();
  assert.equal(calls.on, true, 'the call goes on out there');
  calls.stop('user'); await r.seconds(2);
  assert.equal(r.seen().microphone, true, 'out there she hears you, as with every entry');
  await r.back(); await settle();
  assert.deepEqual(on(r), [], 'the user never switched the microphone on: it is off in the small window');
});

test('a call from the small window still on at the way back goes on, and hanging up at home closes its microphone', async t => {
  const { r, calls } = await withCall(t);
  await calls.start('pet', 'button'); await r.out(); await r.seconds(2); await r.back(); await settle(); // no-pet-ok: VoiceCallOwner value
  assert.equal(calls.check(), null); assert.equal(calls.on, true, '回小窗，通话还在');
  assert.deepEqual(on(r), ['microphone']);
  calls.stop('user');
  assert.deepEqual(on(r), []);
});

test('the user\'s own microphone, on before the call and before she went out, is still theirs after both', async t => {
  const { r, calls } = await withCall(t);
  await r.click({ voiceInput: true }); await calls.start('pet', 'button'); await r.out(); // no-pet-ok: VoiceCallOwner value
  calls.stop('user'); await r.seconds(2); await r.back(); await settle();
  assert.deepEqual(on(r), ['microphone']);
});

// ---- nobody waits for a slow disk or a slow switch --------------------------------------------------------------------------------

test('privacy: back home everything goes off at once, also while the profile file or the face check\'s own save hangs', async t => {
  for (const [name, options] of [['the first save', { save: never }], ['the second save', { save: ((n = 0) => () => ++n === 1 ? Promise.resolve() : never())() }], ['the face check', { saveFace: never }]] as const) {
    const r = await started(t, await profile(t), options);
    void r.entry.toggle(); await settle(); r.entry.modeChanged('unbound'); await settle();
    if (name !== 'the first save') assert.ok(r.seen().microphone && r.seen().screen && r.seen().camera, `${name}: they were on`);
    r.click({ voiceInput: false }); r.click({ voiceInput: true }); r.host({ voiceInput: false }); // whatever else happened out there
    await r.entry.toggle(); await settle();
    assert.deepEqual(on(r).filter(item => item !== 'microphone'), [], name);
  }
});

test('privacy: a switch that takes its time never lands on after she is back, unless the user turned it on themselves meanwhile', async () => {
  for (const byHand of [false, true]) {
    const facts = { ...NONE }; let release: (() => void) | null = null, slow = false, tick: (() => void) | null = null;
    const bundle = new PermissionBundle({ read: () => ({ ...facts }), face: () => FACE, save: async () => {}, every: (_ms, go) => { tick = go; return () => { tick = null; }; },
      set: async (item, value, guard) => { guard(); if (item === 'screen' && value && slow) await new Promise<void>(done => { release = done; }); facts[item] = value; } });
    await bundle.apply(); facts.screen = false; slow = true; tick!(); await turns();
    await bundle.restore('exit');
    if (byHand) { slow = false; facts.screen = true; bundle.switched({ item: 'screen', asked: true, on: true, by: 'user' }); }
    release!(); await turns();
    assert.equal(facts.screen, byHand);
  }
});

test('a switch whose save ends after the way back takes nothing from the user: an own sense reopened out there stays on, and so does a call begun at home', async () => {
  for (const [item, was, byCall] of [['face', true, false], ['screen', true, false], ['microphone', false, true]] as const) {
    const facts = { ...NONE, [item]: was }; let release: (() => void) | null = null, slow = false, tick: (() => void) | null = null, call = false;
    const bundle = new PermissionBundle({ read: () => ({ ...facts }), face: () => FACE, save: async () => {}, every: (_ms, go) => { tick = go; return () => { tick = null; }; }, callOpenedMicrophone: () => call,
      set: async (name, value, guard) => { guard(); facts[name] = value; if (name === item && value && slow) await new Promise<void>(done => { release = done; }); } });
    await bundle.apply(); facts[item] = false; slow = true; tick!(); await turns();
    await bundle.restore('exit');
    if (byCall) { facts[item] = true; call = true; } // the call opens it at home, past the user's switches
    release!(); await turns();
    assert.equal(facts[item], true, item);
  }
});

test('privacy: back home while she still answers what you said: the microphone goes after it, also with a save of the face check that hangs', async () => {
  const facts = { ...NONE }; let writing = true;
  const bundle = new PermissionBundle({ read: () => ({ ...facts }), face: () => FACE, save: async () => {}, every: () => () => {}, voiceReplyRunning: () => writing, wait: async () => { writing = false; },
    set: async (item, value, guard) => { guard(); facts[item] = value; if (item === 'face' && !value) await never(); } });
  await bundle.apply(); assert.deepEqual(Object.values(facts), [true, true, true, true, true, true]);
  void bundle.restore('exit'); await turns();
  assert.deepEqual(facts, NONE);
});

// ---- every way back -------------------------------------------------------------------------------------------------------------

/** How she comes back: what is pressed or happens, as the host tells the entry about it. */
const BACKS: Readonly<Record<string, (r: Run) => unknown>> = {
  'the button, the tray, Ctrl+Alt+U, asking her (all press the same toggle)': r => r.entry.toggle(),
  'her page or window is gone, 显示桌宠, the developer switch (the mode turns by itself)': r => { r.turn('normal'); r.entry.modeChanged('normal'); },
  'the mode turned and nobody told the entry (a step before the telling failed)': r => { r.turn('normal'); r.second(); },
  'back and out again at once, then back': r => { r.turn('normal'); r.entry.modeChanged('normal'); r.turn('unbound'); r.turn('normal'); r.entry.modeChanged('normal'); },
};
for (const [name, back] of Object.entries(BACKS)) test(`every sense is off after: ${name}`, async t => {
  const r = await started(t, await profile(t));
  await r.out(); assert.deepEqual(on(r), [...BUNDLE_ITEMS]);
  await back(r); r.reads.length = 0; await settle();
  assert.deepEqual(on(r), []);
  await r.seconds(3); assert.deepEqual(r.reads, [], 'and nothing comes on again');
});

test('the mode turning while an entry is still opening: nothing further comes on, though the entry was told nothing', async t => {
  const r = await started(t, await profile(t));
  const gates: (() => void)[] = [];
  r.hold(() => new Promise<void>(done => { gates.push(done); }));
  await r.go(); gates.shift()!(); await settle();
  assert.deepEqual(on(r), ['camera']);
  r.turn('normal'); r.reads.length = 0;
  r.hold(null); gates.shift()!(); await settle();
  assert.deepEqual(r.reads, []);
  await r.seconds(1); assert.deepEqual(on(r), []);
});

test('out again before anybody told she had been back: what the user turned off at home in between is not left on by the next way back', async t => {
  const r = await started(t, await profile(t));
  await r.out(); r.turn('normal');
  r.click({ voiceInput: false });
  await r.out();
  assert.equal(r.seen().microphone, true, 'a new entry: on again, as every entry');
  await r.back(); await settle();
  assert.deepEqual(on(r), []);
});

test('an own sense that went off by itself in the last second stays off at home: going back never turns one on', async t => {
  const r = await started(t, await profile(t));
  await r.click({ screenSharing: true }); await r.out(); r.host({ screenSharing: false }); r.reads.length = 0;
  await r.back(); await settle();
  assert.deepEqual(r.reads, []); assert.deepEqual(on(r), []);
});

// ---- any order ------------------------------------------------------------------------------------------------------------------

/** A small repeatable random (mulberry32). */
function random(seed: number) { return () => { seed = (seed + 0x6D2B79F5) | 0; let v = Math.imul(seed ^ (seed >>> 15), 1 | seed); v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v; return ((v ^ (v >>> 14)) >>> 0) / 4294967296; }; }
const PATCH: Partial<Record<BundleItem, string>> = { camera: 'cameraLocal', images: 'cameraImages', microphone: 'voiceInput', screen: 'screenSharing' };

test('any order of clicks, calls, losses, slow steps and ways back: at home a sense is on only when the user\'s own hand has it on', async t => {
  let stays = 0;
  for (let seed = 1; seed <= 140; seed++) await t.test(`seed ${seed}`, async t => {
    const next = random(seed), pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!, log: string[] = [];
    let calls: VoiceCallController | null = null;
    const r = await run(t, 'nowhere', { callOpenedMicrophone: () => calls?.openedMicrophone === true, save: async () => { if (next() < 0.5) await turns(1); } });
    calls = callsOn(r);
    /** What the user's own hand has on; `lost`: it went off by itself since, so it may be either. */
    const own: BundleFacts = { ...NONE }, lost = new Set<BundleItem>();
    const hand = async (item: BundleItem, value: boolean) => {
      log.push(`hand ${item} ${value}`); own[item] = value; lost.delete(item);
      if (item === 'face') await r.faceClick(value); else if (item === 'listen') await r.sound({ source: 'system-audio', purpose: 'music', enabled: value }); else await r.click({ [PATCH[item]!]: value });
    };
    const steps: Record<string, () => unknown> = {
      hand: () => hand(pick(BUNDLE_ITEMS), next() < 0.5),
      gone: () => { const item = pick(['microphone', 'screen', 'images'] as const); log.push(`gone ${item}`); if (own[item]) { lost.add(item); if (r.mode === 'normal') own[item] = false; } r.host({ [PATCH[item]!]: false }); },
      call: () => { log.push(`call ${!calls!.on}`); if (calls!.on) { if (own.microphone && calls!.openedMicrophone) lost.add('microphone'); calls!.stop('user'); } else return calls!.start('pet', 'button').catch(() => {}); }, // no-pet-ok: VoiceCallOwner value
      moved: () => { if (!calls!.on) return; log.push('moved'); calls!.moved(); lost.add('microphone'); if (r.mode === 'normal') own.microphone = false; },
      second: () => { log.push('second'); r.second(); },
      slow: () => { const long = next() < 0.6; log.push(`slow ${long}`); r.hold(long ? () => turns(1 + Math.floor(next() * 4)) : null); },
      go: async () => { if (r.mode !== 'normal') return; log.push('go'); await r.entry.toggle(); r.entry.modeChanged('unbound'); },
      back: () => { if (r.mode === 'normal') return; const [name, back] = pick(Object.entries(BACKS)); log.push(`back: ${name.slice(0, 24)}`); void back(r); },
    };
    const home = async () => {
      r.hold(null); await turns(); r.second(); await turns(); calls!.check(); await turns(); stays++;
      const now = r.seen(), call = calls!.on, story = () => `seed ${seed}: ${log.join(', ')}`;
      for (const item of BUNDLE_ITEMS) {
        if (item === 'microphone' && call) continue; // the call the user started
        if (now[item]) assert.ok(own[item], `${item} is on and it is not the user's\n${story()}`);
        else assert.ok(!own[item] || lost.has(item), `${item} was the user's and is off\n${story()}`);
      }
    };
    for (let i = 0; i < 24; i++) {
      const name = pick(['hand', 'hand', 'gone', 'call', 'moved', 'second', 'slow', 'go', 'go', 'back', 'back']);
      await steps[name]!();
      if (next() < 0.5) await turns(1 + Math.floor(next() * 6));
      if (r.mode === 'normal' && next() < 0.4) await home();
    }
    if (r.mode !== 'normal') await steps.back!();
    await home();
  });
  assert.ok(stays > 300, `it checked her at home ${stays} times`);
});

// ---- the switches themselves ----------------------------------------------------------------------------------------------------

test('a guard that says no is asked in the same step as the change: none of the six can come on after it', async t => {
  const r = await started(t, await profile(t), { saveFace: never });
  const kinds = { camera: 'camera_pose', images: 'camera_images', microphone: 'microphone', screen: 'screen', listen: 'system_audio', face: 'face_check' } as const;
  for (const item of BUNDLE_ITEMS) {
    let asked = 0;
    void r.switches.set(kinds[item], true, item === 'listen' ? ['music'] : [], () => { asked++; }, 'app');
    assert.ok(asked > 0); assert.equal(r.seen()[item], true, `${item} changed in that step`);
  }
});
