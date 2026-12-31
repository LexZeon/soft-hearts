// Her voice, the user's microphone and the computer's sound in any order (docs/claude/2026-12-23-call-silent-review.md): the app just opened, outputs
// awake, asleep, half awake, pulled out, another default, a call begun and hung up, her speaking, full screen, listening to the computer. The product's own
// output, hold, microphone and computer-sound code on a page whose sound behaves as it was measured (tests/helpers/sound-machine.ts).
// What must hold on every night: nobody waits for anybody for good; both sides of a call come up; the page's thread never asks an output that is not
// awake; after the call is hung up and the user has gone nothing is left open. SOUND_SEEDS=2000 SOUND_FIRST=1 runs more of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { soundMachine, type FakeOutput, type HeardContext } from './helpers/sound-machine';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { CallMicAdvisor, CALL_DEVICES_STORAGE_KEY, callOutputPresent, chooseCallOutput, localCallDeviceStorage, readPageDevices } from '../src/voice/voice-call/call-mic';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { SystemAudioInput } from '../src/senses/SystemAudio';
import { outputOpened, outputUsed, startOutputHold } from '../src/wiring/output-hold-wiring';
import { micDescriptor } from './helpers/busy-mic';

const seeded = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296; };
const SECOND = 1_000, MINUTE = 60_000;

/** The page of the companion window, wired as src/wiring/voice-wiring.ts and src/voice/voice-call/call-controls.ts wire it. */
function page(outputs: FakeOutput[], random: () => number, order: string[] = [], newsInLine = false) {
  const machine = soundMachine(outputs, random, newsInLine);
  if (order.length) machine.kept[CALL_DEVICES_STORAGE_KEY] = JSON.stringify({ prefs: { inputOrder: [], outputOrder: order, outputBy: 'you' } });
  let call = 0, calls = 0, micAt = -Infinity, listeningAt = -Infinity;
  const errors: string[] = [];
  const audio = new SharedAudioOutput({ sink: { choose: () => chooseCallOutput(undefined, undefined, call > 0), present: id => callOutputPresent(id) }, used: outputUsed, opened: outputOpened });
  startOutputHold(audio, { companion: true, reading: () => true, out: () => true, call: () => call > 0 });
  const advisor = new CallMicAdvisor({ read: readPageDevices, storage: localCallDeviceStorage(), now: () => machine.now(), bar: { line() {}, card() {}, clear() {} } });
  machine.devices.addEventListener('devicechange', () => { void advisor.devicesChanged(); audio.sinkChanged(); });
  const microphone = new MicrophoneInput({ owner: 'controls', acknowledge: async () => true, onError: message => { errors.push(message); }, micChoice: () => advisor.choice(), onPcm: () => { micAt = machine.now(); },
    onReady: open => { if (open && call > 0) audio.sinkChanged(false); } }); // CallControls.voiceLine: the names can be read from here on
  const computer = new SystemAudioInput({ onSample: () => { listeningAt = machine.now(); }, onState() {}, onError: message => { errors.push(message); } });
  /** One line of hers: when it was asked, when it was over, and on which output it was really heard (null: never). */
  interface Line { asked: number; from: number | null; done: number | null; on: string | null; failed: string | null }
  const lines: Line[] = [];
  /** As a player does: take the output, sound for a second of its clock, move to another one when this is lost, let go. */
  async function speak(): Promise<void> {
    const line: Line = { asked: machine.now(), from: null, done: null, on: null, failed: null }; lines.push(line);
    const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });
    try {
      for (let left = 1; left > 0;) {
        const lease = await audio.acquire(), context = lease.context as HeardContext;
        let lost = false; lease.interrupted = how => { if (how === 'lost') lost = true; };
        await wait(Math.max(0, (audio.wakeReadyAt(context) - context.currentTime) * 1_000));
        context.sounds(true);
        const until = machine.now() + 3 * MINUTE;
        while (left > 0 && !lost && machine.now() < until) { const before = context.currentTime; await wait(100); const went = context.currentTime - before; if (context.heard && went > 0) { line.from ??= machine.now(); line.on = context.heard; left -= went; } }
        context.sounds(false); lease.release();
        if (!lost && left > 0) throw new Error('her voice started and nothing was heard for three minutes');
      }
    } catch (error) { line.failed = (error as Error).message; }
    line.done = machine.now();
  }
  return {
    // elsewhere: the call is in the other window, no microphone in this one
    machine, audio, lines, errors, speak, elsewhere: () => { call = ++calls; }, warm: () => audio.warm(), typed: () => audio.wake(),
    /** The user calls, or hangs up. */
    call(on: boolean): void { if (on === call > 0) return; call = on ? ++calls : 0; void microphone.apply(on ? micDescriptor({ id: `call-${calls}` }) : null); audio.sinkChanged(false); },
    dance(on: boolean): void { if (call) void microphone.apply(micDescriptor({ id: `call-${call}`, dance: on, revision: machine.now() })); },
    computer(on: boolean): void { void computer.setEnabled(on); }, get computerOn() { return computer.active; },
    out(on: boolean): void { machine.out(on); },
    get inCall() { return call > 0; }, hears: () => machine.now() - micAt < SECOND, hearsComputer: () => machine.now() - listeningAt < SECOND,
    async end(): Promise<void> { audio.dispose(); void microphone.dispose(); computer.dispose(); await machine.pass(MINUTE); machine.restore(); },
  };
}
type Page = ReturnType<typeof page>;

const SPEAKERS: FakeOutput = { id: 'spk', label: 'Speakers (Realtek)', openMs: 13_000, closeMs: 27_000, plugged: true };
const MONITOR: FakeOutput = { id: 'mon', label: 'Monitor (HDMI)', openMs: 120, closeMs: 60, plugged: true };
const HEADSET: FakeOutput = { id: 'buds', label: 'Headphones (AirPods Pro)', openMs: 900, closeMs: 200, plugged: true };

/** One night: a random start, a random list, a random order of what happens; then quiet, and the end is looked at. Returns what was wrong. */
async function night(seed: number): Promise<string[]> {
  const random = seeded(seed), pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const outputs = [SPEAKERS, MONITOR, HEADSET].filter((_, i) => i === 0 || random() < 0.7).map(one => ({ ...one, openMs: one.openMs * (0.3 + random() * 2) })).sort(() => random() - 0.5);
  const p: Page = page(outputs, random, random() < 0.5 ? [] : [pick(outputs).label, 'Gone (USB)'].sort(() => random() - 0.5), random() < 0.5);
  const { machine } = p, wrong: string[] = [], log: string[] = [];
  try {
    p.warm(); // the settings are read
    const steps = 4 + Math.floor(random() * 14);
    for (let i = 0; i < steps; i++) {
      await machine.pass(random() < 0.6 ? random() * 3 * SECOND : random() < 0.8 ? random() * 40 * SECOND : random() * 12 * MINUTE);
      const [what, act] = pick<[string, () => void]>([['call', () => p.call(true)], ['call', () => p.call(true)], ['hang up', () => p.call(false)], ['she speaks', () => { void p.speak(); }], ['she speaks', () => { void p.speak(); }], ['typed', () => p.typed()],
        ['out', () => p.out(true)], ['back', () => p.out(false)], ['computer on', () => p.computer(true)], ['computer off', () => p.computer(false)], ['dance', () => p.dance(random() < 0.6)],
        ['pulled', () => { const one = pick(outputs); if (outputs.filter(x => x.plugged).length > 1) machine.plug(one.id, false); }], ['plugged', () => machine.plug(pick(outputs).id, true)], ['default', () => machine.prefer(pick(outputs).id)],
        ['away', () => machine.user({ away: true })], ['here', () => machine.user({})]]);
      log.push(`${Math.round(machine.now() / 100) / 10}s ${what}`); act();
    }
    // It is quiet now. The user is there and in a call, and she answers: both sides are up.
    machine.user({}); p.call(true); if (random() < 0.5) p.computer(true);
    await machine.pass(5 * MINUTE);
    if (!p.hears()) wrong.push('her ears never came up in the call');
    if (p.computerOn && !p.hearsComputer()) wrong.push('the computer is listened to and nothing arrives');
    const stuck = p.lines.filter(line => line.done === null); if (stuck.length) wrong.push(`${stuck.length} line(s) still wait`);
    await machine.pass(random() * 10 * MINUTE); // nobody says anything for a while
    void p.speak(); const last = p.lines.at(-1)!;
    await machine.pass(2 * MINUTE);
    if (last.from === null) wrong.push(`her answer is not heard${last.failed ? `: ${last.failed}` : ''}`);
    else if (last.on !== 'buds' && last.from - last.asked > 2 * SECOND) wrong.push(`her answer in a quiet call came after ${last.from - last.asked} ms`);
    // Hung up, everything off, the user gone: the browser and Windows may rest.
    p.call(false); p.computer(false); p.out(false); machine.user({ gone: true });
    await machine.pass(12 * MINUTE);
    const held = Object.entries(machine.held).filter(([, count]) => count); if (held.length) wrong.push(`left open: ${JSON.stringify(machine.held)}`);
    if (machine.knocks.length) wrong.push(`the page's thread asked a sleeping output: ${machine.knocks.join(', ')}`);
  } finally { await p.end(); }
  return wrong.map(one => `seed ${seed}: ${one} [${log.join('; ')}]`);
}

test('any order of what can happen to her sound: nobody waits for good, both sides of the call come up, no sleeping output is asked on the page\'s thread, nothing stays open', async () => {
  const first = Number(process.env.SOUND_FIRST ?? 1), count = Number(process.env.SOUND_SEEDS ?? 40), wrong: string[] = [];
  for (let seed = first; seed < first + count; seed++) wrong.push(...await night(seed));
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} of ${count} nights`);
});

/** One scene on a page of its own. */
async function scene(outputs: FakeOutput[], order: string[], run: (p: Page) => Promise<void>, newsInLine = false): Promise<void> {
  const p = page(outputs.map(one => ({ ...one })), seeded(7), order, newsInLine);
  try { p.warm(); await p.machine.pass(20 * SECOND); await run(p); assert.deepEqual(p.machine.knocks, []); } finally { await p.end(); }
}

test('a call while the output of her list still sleeps: it wakes when the microphone opens, she is heard at once on the one that is awake, and speaking again does not drop it', async () => {
  await scene([MONITOR, SPEAKERS], [SPEAKERS.label], async p => {
    p.call(true); await p.machine.pass(3 * SECOND);
    for (let i = 0; i < 3; i++) { void p.speak(); await p.machine.pass(3 * SECOND); }
    for (const line of p.lines) assert.ok(line.from !== null && line.from - line.asked < 2 * SECOND && line.on === 'mon', JSON.stringify(line));
    await p.machine.pass(10 * SECOND);
    assert.equal(p.audio.output, 'spk', 'thirteen seconds after the call began, without waiting for another word of hers');
  });
});

test('she speaks again and again while her list\'s output opens: the wake goes on, she moves there when it is up', async () => {
  await scene([MONITOR, { ...SPEAKERS, openMs: 25_000 }], [SPEAKERS.label], async p => {
    p.call(true); await p.machine.pass(2 * SECOND);
    for (let i = 0; i < 4; i++) { void p.speak(); await p.machine.pass(6 * SECOND); }
    await p.machine.pass(3 * SECOND);
    assert.equal(p.audio.output, 'spk');
  });
});

test('a call, an hour after her last word or right after it: a wired output measured quick stays open for as long as the call; wireless ones are let go of', async () => {
  for (const spoken of [false, true]) for (const [device, open] of [[{ ...SPEAKERS, openMs: 2_000 }, true], [HEADSET, false]] as const) await scene([device], [], async p => {
    await p.machine.pass(60 * MINUTE);
    if (spoken) { p.typed(); void p.speak(); await p.machine.pass(10 * SECOND); } // the output is open when the call begins: nothing opens in it, so nothing asks for its name by itself
    p.call(true);
    await p.machine.pass(10 * MINUTE);
    assert.equal(p.machine.open.has(device.id), open, device.label);
    await p.machine.pass(35 * MINUTE);
    assert.equal(p.machine.open.has(device.id), open, device.label);
    void p.speak(); await p.machine.pass(10 * SECOND);
    const line = p.lines.at(-1)!; if (open) assert.ok(line.from! - line.asked < SECOND, 'her next words are heard at once');
  });
});

test('the call is in the other window and no name can be read in this one: the output is open from the call\'s first moments all the same', async () => {
  await scene([{ ...SPEAKERS, openMs: 2_000 }], [], async p => {
    await p.machine.pass(60 * MINUTE); assert.equal(p.machine.open.has('spk'), false);
    p.elsewhere(); await p.machine.pass(10 * MINUTE);
    assert.equal(p.machine.open.has('spk'), true);
    await p.machine.pass(35 * MINUTE); assert.equal(p.machine.open.has('spk'), false, 'nobody knows whether it is wireless: half an hour');
  });
});

test('just started, her speakers slow to wake: she is heard as soon as they are up; the tone that keeps them open from then on does not hold her back', async () => {
  const p = page([SPEAKERS], seeded(7));
  try {
    p.warm(); await p.machine.pass(500); p.typed(); void p.speak(); await p.machine.pass(20 * SECOND);
    assert.ok(p.audio.waking, 'kept from here on');
    const up = SPEAKERS.openMs - 500, waited = p.lines[0].from! - p.lines[0].asked;
    assert.ok(waited < up + 500, `${waited} ms`);
  } finally { await p.end(); }
});

/** She asks for the output, as a player does: when she got it, and on which device she begins (null: on none, it stands). */
async function begins(p: Page): Promise<{ waited: number; on: string | null }> {
  const asked = p.machine.now(); let got: { waited: number; on: string | null; release(): void } | null = null;
  p.typed(); void p.audio.acquire().then(lease => { got = { waited: p.machine.now() - asked, on: (lease.context as HeardContext).heard, release: lease.release }; }, () => {});
  for (let i = 0; i < 600 && !got; i++) await p.machine.pass(100);
  assert.ok(got, 'she got the output'); const { waited, on, release } = got as { waited: number; on: string | null; release(): void }; release(); return { waited, on };
}

test('the output she is on is pulled out while the one of her list opens, and nobody can say so yet: she begins on the new one, not on the one that is gone', async () => {
  for (const newsInLine of [true, false]) await scene([MONITOR, SPEAKERS], [SPEAKERS.label], async p => {
    p.call(true); await p.machine.pass(3 * SECOND);
    p.machine.plug('mon', false); await p.machine.pass(SECOND);
    const first = await begins(p);
    assert.equal(first.on, 'spk'); assert.ok(first.waited > 7 * SECOND && first.waited < 12 * SECOND, `${first.waited} ms`);
  }, newsInLine);
});

test('the same when nothing was heard for a while: the browser closed the output, moves the clock by itself and goes on doing so for a moment after her wake tone began. That moment is no proof', async () => {
  // Two minutes: the browser let go of the output, the window still runs its graph. Fifteen: the graph rests too (AUDIO_OUTPUT_IDLE_MS).
  for (const newsInLine of [true, false]) for (const quiet of [2 * MINUTE, 15 * MINUTE]) await scene([HEADSET, { ...SPEAKERS, plugged: false }], [SPEAKERS.label], async p => {
    void navigator.mediaDevices.getUserMedia({ audio: true }); // the names can be read, and nothing here keeps the output
    await p.machine.pass(quiet); assert.equal(p.audio.waking, false); assert.equal(p.machine.open.has('buds'), false);
    p.machine.plug('spk', true); await p.machine.pass(3 * SECOND);
    p.machine.plug('buds', false); await p.machine.pass(SECOND);
    const first = await begins(p);
    assert.equal(first.on, 'spk'); assert.ok(first.waited > 5 * SECOND && first.waited < 12 * SECOND, `${first.waited} ms`);
  }, newsInLine);
});

test('something else is plugged in while the output of her list opens: she begins at once where she is', async () => {
  for (const newsInLine of [true, false]) await scene([MONITOR, SPEAKERS, { ...HEADSET, plugged: false }], [SPEAKERS.label], async p => {
    p.call(true); await p.machine.pass(3 * SECOND);
    p.machine.plug('buds', true); await p.machine.pass(SECOND);
    const first = await begins(p);
    assert.equal(first.on, 'mon'); assert.ok(first.waited < 200, `${first.waited} ms`);
  }, newsInLine);
});

test('hung up, and the user gone, while the speakers of the call were still opening: once they are up nothing plays on them, and the browser closes them after its half minute', async () => {
  await scene([{ ...SPEAKERS, openMs: 40_000 }], [], async p => {
    await p.machine.pass(60 * MINUTE); assert.equal(p.machine.open.has('spk'), false);
    p.call(true); await p.machine.pass(10 * SECOND); p.call(false); p.machine.user({ gone: true }); // there, a slow output is held for her other words (output-hold/)
    await p.machine.pass(45 * SECOND); assert.equal(p.machine.open.has('spk'), true, 'it did open'); assert.equal(p.audio.waking, false);
    await p.machine.pass(60 * SECOND); assert.equal(p.machine.open.has('spk'), false);
  });
});
