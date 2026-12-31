import assert from 'node:assert/strict';
import test from 'node:test';
import { BUBBLE_FOLLOW_KNOBS } from '../shared/voice/bubble-follow/knobs';
import { BubbleFollowView } from '../src/voice/bubble-follow-view';
import { UnboundBubbleHold, type HeldBubbleEvent } from '../electron/unbound/bubble-hold';
import { DeviceSlow } from '../src/voice/device-slow';
import { DeviceClockWatch } from '../src/voice/device-watch';
import { TypingWake, bindTypingWake } from '../src/voice/typing-wake';
import { KEEP_AFTER_MS, TYPING_WAKE_COOLDOWN_MS, DEVICE_STUCK_MS } from '../src/voice/output-wake/knobs';
import { OutputSink, SINK_CHOOSE_TIMEOUT_MS } from '../src/voice/output-sink';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { validateSpeechDiagnosticRecord, type SpeechDiagnosticRecord } from '../shared/voice/speech-diagnostics';
import { ReadingJournal } from '../electron/memory/journal/extras';
import { buildJournalEntry, describeJournalEntry, readJournalLine, type JournalInput } from '../shared/memory/journal';
import { turns, watched } from './helpers/no-clock';

/*
 * 2026-12-01: the sound device sometimes needs 10 to 28 s to open after it slept; her words
 * waited for her voice for 10 s and then all came at once. These tests replay that moment with a fake clock and a fake audio context whose
 * clock stands still until the device "opens": her words must start at the reading rhythm after about 1.5 s, her voice must still sound when the
 * device is ready without the bubble going back or repeating, and a hot device must behave exactly as before.
 * Fake clocks, fake context, no audio, no Electron.
 */

/** A fake clock with timers that run in order while time advances. */
function clock() {
  let now = 0, ids = 0;
  const due = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => now,
    set(callback: () => void, ms: number) { const id = ++ids; due.set(id, { at: now + Math.max(0, ms), callback }); return id; },
    clear(handle: unknown) { due.delete(handle as number); },
    advance(ms: number) {
      const target = now + ms;
      for (;;) {
        const next = [...due.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        due.delete(next[0]); now = Math.max(now, next[1].at); next[1].callback();
      }
      now = target;
    },
    to(at: number) { this.advance(at - now); },
  };
}

// Three sentences of her reply: "……" until the voice or the pace reaches them.
const SENTENCES = ['这一句话说得比较长一些，所以要读一会儿。', '第二句。', '第三句也不算短，慢慢读吧。'];
const ENDS = SENTENCES.map((_, i) => SENTENCES.slice(0, i + 1).join('').length);
const BODY = SENTENCES.join('');
const hold = (chars: number) => Math.min(BUBBLE_FOLLOW_KNOBS.paceMaxMs, Math.max(BUBBLE_FOLLOW_KNOBS.paceMinMs, BUBBLE_FOLLOW_KNOBS.paceBaseMs + chars * BUBBLE_FOLLOW_KNOBS.pacePerCharMs));

interface Script {
  /** Context time at which the fake device starts to run (its clock stands still before). 0: it ran all along. */
  openAt: number;
  /** When her first sentence becomes audible. */
  heardAt: number;
  /** Without the device watch (the behaviour before this change). */
  watch?: boolean;
}

/** The companion window's bubble view, a device watch on a fake context, and a scripted reply; returns what the bubble was told. */
function replay(script: Script) {
  const c = clock();
  const caps: { at: number; cap: number | null }[] = [];
  const view = new BubbleFollowView({ now: c.now, setTimer: c.set, clearTimer: c.clear, apply: (_id, cap) => caps.push({ at: c.now(), cap }), mode: () => 'sentence' });
  const base = 100; // the context had run before it slept: its clock reads 100 s
  const probe = () => ({ running: true, time: base + Math.max(0, c.now() - script.openAt) / 1000 });
  const slow: string[] = [];
  const slowDevice = new DeviceSlow({ now: c.now, timers: c, probe, cloud: () => true, wake() {}, overdueMs: BUBBLE_FOLLOW_KNOBS.firstStallMs,
    slow: id => { slow.push(id); view.slow(id); } });
  view.engage('r1');
  if (script.watch !== false) slowDevice.asked('r1');
  c.advance(200); view.segment({ replyId: 'r1', index: 0, visibleText: BODY.slice(0, ENDS[0]) });
  c.advance(100); view.segment({ replyId: 'r1', index: 1, visibleText: BODY.slice(0, ENDS[1]) });
  c.advance(100); view.segment({ replyId: 'r1', index: 2, visibleText: BODY.slice(0, ENDS[2]) });
  // Her voice: sentence 0 starts when the device is ready, the next ones follow each other.
  const voice = (index: number, phase: 'start' | 'end') => { const fact = { replyId: 'r1', segmentIndex: index, phase }; slowDevice.heard(fact); view.heard(fact); };
  c.to(script.heardAt); voice(0, 'start');
  c.advance(2500); voice(0, 'end'); voice(1, 'start');
  c.advance(1200); voice(1, 'end'); voice(2, 'start');
  c.advance(2500); voice(2, 'end'); view.over('r1');
  c.advance(30_000);
  const at = (time: number) => { let cap: number | null = 0; for (const item of caps) if (item.at <= time) cap = item.cap; return cap; };
  return { caps, at, slow, c, note: slowDevice.watch.note('r1') };
}
const rank = (cap: number | null) => cap === null ? Infinity : cap;

test('13:28 replay: the device stands still for 12 s; her words go at the reading rhythm from about 1.5 s, her voice follows later and the bubble never goes back', () => {
  const r = replay({ openAt: 12_000, heardAt: 12_300 });
  assert.deepEqual(r.slow, ['r1'], 'the device was seen standing once');
  assert.equal(r.at(DEVICE_STUCK_MS - 1), 0, 'before the limit the bubble is still "……" (her words follow her voice)');
  // The first sentence shows the moment the device counts as stuck, each next one after the previous one's reading time.
  assert.equal(r.at(DEVICE_STUCK_MS), ENDS[0]);
  const second = DEVICE_STUCK_MS + hold(ENDS[0]), third = second + hold(ENDS[1] - ENDS[0]);
  assert.equal(r.at(second - 1), ENDS[0], 'the second sentence is not shown early');
  assert.equal(r.at(second), ENDS[1]);
  assert.equal(r.at(third - 1), ENDS[1]);
  assert.equal(r.at(third), ENDS[2], 'all three, one by one: not in a single step');
  assert.ok(third < 12_000, `the whole reply showed long before her voice (${third} ms)`);
  // When the voice starts (12.3 s) nothing goes back and nothing is shown twice: the caps only ever grow.
  const ranks = r.caps.map(item => rank(item.cap));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), 'the bubble only grows');
  assert.equal(r.at(12_400), ENDS[2], 'her voice reaching sentence 0 does not take anything back');
  assert.equal(r.caps.at(-1)!.cap, null, 'the reading over: all shown, for good');
  // The record says what happened: the device wait (a lower bound of about 12 s) and that her words went first because of the device.
  assert.ok(r.note!.deviceMs! >= 11_900 && r.note!.deviceMs! <= 12_000, `deviceMs ${r.note?.deviceMs}`);
  assert.equal(r.note!.textFirst, 'device');
});

test('a hot device: the bubble is exactly what it was before this change (nothing paced, her voice leads)', () => {
  const hot = replay({ openAt: 0, heardAt: 300 });
  const before = replay({ openAt: 0, heardAt: 300, watch: false });
  assert.deepEqual(hot.caps, before.caps, 'bit for bit the same bubble with or without the watch');
  assert.deepEqual(hot.slow, []);
  assert.equal(hot.at(299), 0, '"……" until her first sound');
  assert.equal(hot.at(300), ENDS[0]);
  assert.equal(hot.at(2799), ENDS[0]);
  assert.equal(hot.at(2800), ENDS[1]);
  assert.equal(hot.note!.deviceMs, 0, 'the clock was already running');
  assert.equal(hot.note!.textFirst, 'none');
});

test('the device runs but the voice is late (synthesis slow): after about 5 s her words go at the reading rhythm, not all at once', () => {
  const r = replay({ openAt: 0, heardAt: 9_000 });
  const limit = 200 + BUBBLE_FOLLOW_KNOBS.firstStallMs; // the first sentence's text arrived at 200 ms
  assert.equal(BUBBLE_FOLLOW_KNOBS.firstStallMs, 5_000);
  assert.deepEqual(r.slow, [], 'the device was fine');
  assert.equal(r.at(limit - 1), 0);
  assert.equal(r.at(limit), ENDS[0], 'the first sentence, not the whole reply');
  assert.equal(r.at(limit + hold(ENDS[0]) - 1), ENDS[0]);
  assert.equal(r.at(limit + hold(ENDS[0])), ENDS[1]);
  const ranks = r.caps.map(item => rank(item.cap));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  assert.equal(r.note!.textFirst, 'synth');
  assert.equal(r.note!.deviceMs, 0);
});

test('a later stall still shows the rest at once (the pace only replaces the first-sentence limit)', () => {
  const c = clock();
  const caps: (number | null)[] = [];
  const view = new BubbleFollowView({ now: c.now, setTimer: c.set, clearTimer: c.clear, apply: (_id, cap) => caps.push(cap), mode: () => 'sentence' });
  view.engage('r1');
  view.segment({ replyId: 'r1', index: 0, visibleText: BODY.slice(0, ENDS[0]) }); view.segment({ replyId: 'r1', index: 1, visibleText: BODY.slice(0, ENDS[1]) });
  view.heard({ replyId: 'r1', segmentIndex: 0, phase: 'start' }); view.heard({ replyId: 'r1', segmentIndex: 0, phase: 'end' });
  c.advance(BUBBLE_FOLLOW_KNOBS.nextStallMs + 100);
  assert.equal(caps.at(-1), null, 'the second sentence never started: the rest shows');
});

test('a slow fact for a reply whose voice already sounded, or for another reply, changes nothing', () => {
  const c = clock();
  const caps: (number | null)[] = [];
  const view = new BubbleFollowView({ now: c.now, setTimer: c.set, clearTimer: c.clear, apply: (_id, cap) => caps.push(cap), mode: () => 'sentence' });
  view.engage('r1');
  view.segment({ replyId: 'r1', index: 0, visibleText: BODY.slice(0, ENDS[0]) }); view.segment({ replyId: 'r1', index: 1, visibleText: BODY.slice(0, ENDS[1]) });
  view.heard({ replyId: 'r1', segmentIndex: 0, phase: 'start' });
  const before = caps.length;
  view.slow('r1'); view.slow('other'); view.slow(42);
  assert.equal(caps.length, before);
  assert.equal(caps.at(-1), ENDS[0]);
});

test('full-screen Unbound: the same pace, every character sent once and in order, the voice later changes nothing', () => {
  const c = clock();
  const events: (HeldBubbleEvent & { at: number })[] = [];
  const hold1 = new UnboundBubbleHold({ emit: event => events.push({ ...event, at: c.now() }), now: c.now, setTimer: c.set, clearTimer: c.clear });
  hold1.connect({ follows: () => true, segmentEnd: (_id, index) => ENDS[index] ?? null });
  hold1.take({ id: 'r1', type: 'delta', text: BODY });
  hold1.take({ id: 'r1', type: 'done', text: '' });
  c.advance(DEVICE_STUCK_MS - 1);
  assert.deepEqual(events.map(event => event.type), ['hold'], 'still "……"');
  hold1.slow('r1'); // the reading window's fact, at 1.5 s
  assert.equal(events.at(-1)!.text, BODY.slice(0, ENDS[0]));
  c.advance(hold(ENDS[0]) + 5);
  c.advance(hold(ENDS[1] - ENDS[0]) + 5);
  const text = () => events.filter(event => event.type === 'delta').map(event => event.text).join('');
  assert.equal(text(), BODY, 'the whole reply, by the pace, long before her voice');
  assert.equal(events.filter(event => event.type === 'delta').length, 3, 'one sentence at a time');
  const count = events.length;
  hold1.heard('r1', 0, 'start'); hold1.heard('r1', 0, 'end'); hold1.heard('r1', 1, 'start');
  assert.equal(events.length, count, 'her voice arriving later sends nothing again and takes nothing back');
  assert.equal(text(), BODY);
});

// ---------------------------------------------------------------- the watch alone

test('the watch: a clock that moves is a device that runs (nothing fires); one that stands still fires once, at the limit, and its end is final', () => {
  const c = clock();
  let open = false, fired = 0;
  const watch = new DeviceClockWatch({ now: c.now, timers: c, probe: () => ({ running: true, time: open ? c.now() / 1000 : 5 }), onStuck: () => { fired++; } });
  watch.begin('a'); watch.begin('a');
  c.advance(DEVICE_STUCK_MS - 1); assert.equal(fired, 0);
  c.advance(200); assert.equal(fired, 1, 'once at the limit');
  c.advance(5_000); assert.equal(fired, 1, 'never again');
  open = true; c.advance(500);
  watch.end('a');
  assert.ok(watch.note('a')!.deviceMs! >= 6_500, 'the wait is a lower bound of when the clock was last seen standing');
  watch.begin('a');
  assert.equal(watch.note('a')!.textFirst, 'device', 'a finished reply is never watched again');
  assert.equal(watch.note('b'), null, 'a reply that was not watched has no note');
  assert.equal(watch.note(undefined), null);
});

test('the watch: no context, a context that is not running, or a probe that throws all count as the device not running; nothing throws', () => {
  for (const probe of [() => null, () => ({ running: false, time: 0 }), () => { throw new Error('gone'); }]) {
    const c = clock();
    let fired = 0;
    const watch = new DeviceClockWatch({ now: c.now, timers: c, probe, onStuck: () => { fired++; } });
    watch.begin('a');
    c.advance(DEVICE_STUCK_MS + 300);
    assert.equal(fired, 1);
    watch.end();
  }
});

test('the watch never outlives its limit when nobody reports the end', () => {
  const c = clock();
  const watch = new DeviceClockWatch({ now: c.now, timers: c, probe: () => ({ running: true, time: 1 }), onStuck() {} });
  watch.begin('a');
  c.advance(130_000);
  assert.equal(c.now(), 130_000);
  assert.ok(watch.note('a'));
});

// ---------------------------------------------------------------- typing wakes the device once in a while

test('typing: the first key wakes the output, then not again before the cooldown; it never reads what is typed', () => {
  const c = clock();
  let wakes = 0;
  const typing = new TypingWake({ now: c.now, wake: () => { wakes++; } });
  typing.noticed(); typing.noticed(); typing.noticed();
  assert.equal(wakes, 1, 'a burst of keys is one wake');
  c.advance(TYPING_WAKE_COOLDOWN_MS - 1); typing.noticed();
  assert.equal(wakes, 1);
  c.advance(2); typing.noticed();
  assert.equal(wakes, 2, 'a new stretch of typing wakes it again');
  assert.equal(TYPING_WAKE_COOLDOWN_MS, 20_000);
  assert.equal(typing.noticed.length, 0, 'it takes no argument: no key, no text');
  const throws = new TypingWake({ now: c.now, wake: () => { throw new Error('no audio'); } });
  assert.doesNotThrow(() => throws.noticed());
});

test('typing: a key or the start of choosing characters in the chat box counts, and nothing else does; the undo lets go', () => {
  const box = new EventTarget();
  let noticed = 0;
  const unbind = bindTypingWake(box, () => { noticed++; });
  box.dispatchEvent(new Event('keydown')); box.dispatchEvent(new Event('compositionstart'));
  assert.equal(noticed, 2);
  for (const other of ['keyup', 'input', 'focus', 'paste']) box.dispatchEvent(new Event(other));
  assert.equal(noticed, 2, 'only the first sign of typing, never the text');
  unbind();
  box.dispatchEvent(new Event('keydown'));
  assert.equal(noticed, 2);
});

test('the tone is kept for about 3 minutes after her last sound (the device stays open through a chat), not 20 seconds', () => {
  assert.ok(KEEP_AFTER_MS >= 150_000 && KEEP_AFTER_MS <= 200_000, `KEEP_AFTER_MS ${KEEP_AFTER_MS}`);
});

test('typing with no context built builds nothing; with one, the wake starts once and typing again inside the cooldown adds nothing', async () => {
  const c = clock();
  const ctx = { state: 'running', currentTime: 0, destination: {}, resume: async () => {}, suspend: async () => {}, close: async () => {} } as unknown as AudioContext;
  let built = 0, tones = 0;
  const audio = new SharedAudioOutput({ createContext: () => { built++; return ctx; }, now: c.now, timers: c, visibility: null, wake: { start: () => { tones++; return { startedAt: 0, stop() {} }; } } });
  const slow = new DeviceSlow({ now: c.now, timers: c, probe: () => audio.clockProbe(), cloud: () => true, slow() {}, wake: () => audio.wake() });
  slow.typed();
  await Promise.resolve();
  assert.equal(built, 0, 'no context, none built');
  assert.equal(audio.clockProbe(), null, 'and the probe never builds one either');
  audio.warm();
  assert.equal(built, 1);
  c.advance(TYPING_WAKE_COOLDOWN_MS + 1);
  slow.typed(); await Promise.resolve(); await Promise.resolve();
  assert.equal(tones, 1, 'the tone started for the typing');
  slow.typed(); slow.typed(); await Promise.resolve();
  assert.equal(tones, 1, 'a second key inside the cooldown does nothing');
  assert.deepEqual(audio.clockProbe(), { running: true, time: 0 });
  audio.dispose();
});

// ---------------------------------------------------------------- a context built in about 10 s is probably silent

test('a context that took about 10 s to build is replaced once, only while nothing holds the output; a quick build and a second slow build are left alone', async () => {
  const c = clock();
  const make = (buildMs: number[]) => {
    let built = 0;
    const audio = new SharedAudioOutput({ createContext: () => { c.advance(buildMs[Math.min(built, buildMs.length - 1)]); built++; return { state: 'running', currentTime: 0, destination: {}, resume: async () => {}, suspend: async () => {}, close: async () => {} } as unknown as AudioContext; },
      now: c.now, timers: c, visibility: null, wake: false });
    return { audio, built: () => built };
  };
  const slow = make([10_000]);
  slow.audio.warm();
  assert.equal(slow.audio.suspectedMute, true, 'the build took 10 s: suspected');
  const lease = await slow.audio.acquire(); // someone holds the output: no rebuild now
  c.advance(10); await Promise.resolve(); await Promise.resolve();
  assert.equal(slow.built(), 1, 'never rebuilt under a reading');
  lease.release();
  for (let i = 0; i < 25; i++) { c.advance(1_000); await Promise.resolve(); await Promise.resolve(); }
  assert.equal(slow.built(), 1, 'not within 30 s of the slow build: a rebuild right after can stall the window again');
  for (let i = 0; i < 10; i++) { c.advance(1_000); await Promise.resolve(); await Promise.resolve(); }
  assert.equal(slow.built(), 2, 'rebuilt once, when idle');
  assert.equal(slow.audio.suspectedMute, true, 'the rebuild was slow again');
  for (let i = 0; i < 20; i++) { c.advance(1_000); await Promise.resolve(); }
  assert.equal(slow.built(), 2, 'not again within 30 s of the build it would replace');
  for (let i = 0; i < 25; i++) { c.advance(1_000); await Promise.resolve(); await Promise.resolve(); }
  assert.equal(slow.built(), 3, 'a second replacement after the gap');
  for (let i = 0; i < 100; i++) { c.advance(1_000); await Promise.resolve(); }
  assert.equal(slow.built(), 3, 'never more than two replacements per window; the current one stays');
  slow.audio.dispose();
  const held = make([10_000]);
  held.audio.warm();
  const long = await held.audio.acquire(); // a reading longer than the 30 s: the replacement comes due under it
  for (let i = 0; i < 35; i++) { c.advance(1_000); await Promise.resolve(); await Promise.resolve(); }
  assert.equal(held.built(), 1, 'never under a reading, however long');
  long.release(); c.advance(10); await Promise.resolve();
  assert.equal(held.built(), 2);
  held.audio.dispose();
  const quick = make([300]);
  quick.audio.warm();
  for (let i = 0; i < 5; i++) { c.advance(1_000); await Promise.resolve(); }
  assert.equal(quick.audio.suspectedMute, false);
  assert.equal(quick.built(), 1);
  quick.audio.dispose();
});

// ---------------------------------------------------------------- choosing the device must never hold her voice

function sinkContext() {
  const log: string[] = [];
  const ctx = { state: 'running', sinkId: '', currentTime: 0, destination: {}, async resume() {}, async suspend() {}, async close() {}, async setSinkId(id: string) { log.push(id); this.sinkId = id; } };
  return { ctx, log };
}

test('choose(): one that never answers is given up after the limit and the context stays where it is; a normal one still moves it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ctx, log } = sinkContext();
  const hung = new OutputSink({ choose: () => new Promise<string | null>(() => {}), chooseTimeoutMs: 30 });
  const aligning = watched(hung.align(ctx as unknown as AudioContext));
  await turns();
  t.mock.timers.tick(29); await turns();
  assert.equal(aligning.done, false, 'still inside chooseTimeoutMs');
  t.mock.timers.tick(1); await turns();
  assert.equal(aligning.done, true, 'given up at chooseTimeoutMs');
  assert.equal(await aligning.promise, 'same');
  assert.deepEqual(log, []);
  const fine = new OutputSink({ choose: async () => 'device-2', chooseTimeoutMs: 30 });
  assert.equal(await fine.align(ctx as unknown as AudioContext), 'moved');
  assert.deepEqual(log, ['device-2']);
  const throwing = new OutputSink({ choose: () => { throw new Error('enumerateDevices'); }, chooseTimeoutMs: 30 });
  assert.equal(await throwing.align(ctx as unknown as AudioContext), 'moved', 'an error counts as the default, as before');
  assert.ok(SINK_CHOOSE_TIMEOUT_MS >= 1_000 && SINK_CHOOSE_TIMEOUT_MS <= 5_000);
});

test('her voice is handed out even when choosing the device hangs (acquire does not wait for it forever)', async () => {
  const { ctx } = sinkContext();
  const audio = new SharedAudioOutput({ createContext: () => ctx as unknown as AudioContext, visibility: null, wake: false,
    sink: { choose: () => new Promise<string | null>(() => {}), chooseTimeoutMs: 30 } });
  const lease = await Promise.race([audio.acquire(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('acquire hung')), 60_000).unref())]);
  assert.equal(lease.context, ctx as unknown as AudioContext);
  lease.release();
  audio.dispose();
});

// ---------------------------------------------------------------- the record and the journal line

test('the record carries deviceMs and textFirst (first sentence only, closed words); the host rejects anything else', () => {
  const base: SpeechDiagnosticRecord = { v: 1, provider: 'fish', voice: 'v', kind: 'reply', segmentIndex: 0, textLength: 8, outcome: 'ended', errorCode: null, t: { request: 1, playbackStart: 420 },
    hostFirstAudioMs: 200, baseLatencyMs: null, outputLatencyMs: null, clockLagMs: null, startLeadMs: null, deviceColdStartMs: null, sendToFirstAudioMs: null, interSegmentGapMs: null, stalls: 0, quickEnd: false };
  const record = { ...base, deviceMs: 11_900, textFirst: 'device' as const };
  assert.deepEqual(validateSpeechDiagnosticRecord(record), record);
  assert.deepEqual(validateSpeechDiagnosticRecord(base), base, 'older records stay valid');
  assert.equal(validateSpeechDiagnosticRecord({ ...record, textFirst: 'the words' }), null);
  assert.equal(validateSpeechDiagnosticRecord({ ...record, deviceMs: -1 }), null);
  assert.equal(validateSpeechDiagnosticRecord({ ...record, deviceMs: 'slow' }), null);
  // The window adds them to the first sentence of a watched reply and to nothing else.
  const c = clock();
  const slow = new DeviceSlow({ now: c.now, timers: c, probe: () => ({ running: true, time: c.now() / 1000 }), cloud: () => true, slow() {}, wake() {} });
  slow.asked('r1'); c.advance(300); slow.heard({ replyId: 'r1', phase: 'start' });
  assert.equal(slow.annotate(base, 'r1').textFirst, 'none');
  assert.equal(slow.annotate({ ...base, segmentIndex: 1 }, 'r1').textFirst, undefined, 'later sentences carry nothing');
  assert.equal(slow.annotate(base, 'other').textFirst, undefined, 'another reply carries nothing');
  assert.equal(slow.annotate({ ...base, kind: 'speech' }, 'r1').textFirst, undefined);
  const system = new DeviceSlow({ now: c.now, timers: c, probe: () => null, cloud: () => false, slow() {}, wake() {} });
  system.asked('r2'); c.advance(5_000);
  assert.equal(system.annotate(base, 'r2').textFirst, undefined, 'the system voice never uses the window\'s device: not watched');
});

test('the reading-time line says the device wait and that her words went first; older lines read as before', () => {
  const lines: JournalInput[] = [];
  const sink = { record: (input: JournalInput) => { lines.push(input); return null; }, accepting: () => true };
  const journal = new ReadingJournal(sink as never, () => 'c', { set: () => 1, clear() {} });
  journal.segment({ kind: 'reply', provider: 'fish', segmentIndex: 0, textLength: 8, outcome: 'ended', t: { request: 1, playbackStart: 12_900 }, deviceMs: 11_900, textFirst: 'device' });
  journal.flush();
  journal.segment({ kind: 'reply', provider: 'fish', segmentIndex: 0, textLength: 8, outcome: 'ended', t: { request: 1, playbackStart: 420 }, deviceMs: 0, textFirst: 'none' });
  journal.flush();
  journal.segment({ kind: 'reply', provider: 'fish', segmentIndex: 0, textLength: 8, outcome: 'ended', t: { request: 1, playbackStart: 420 } });
  journal.flush();
  const [slow, hot, old] = lines.map(line => buildJournalEntry(line, 1_700_000_000_000)!);
  const tr = (text: string, ...args: unknown[]) => text.replace(/\{(\d)\}/g, (_, index: string) => String(args[Number(index)]));
  assert.deepEqual([(slow as { deviceMs?: number }).deviceMs, (slow as { textFirst?: string }).textFirst], [11_900, 'device']);
  assert.match(describeJournalEntry(slow, tr), /声音设备用了 11\.9 秒才开好、字没有等声音：声音设备还没开好/);
  assert.deepEqual([(hot as { deviceMs?: number }).deviceMs, (hot as { textFirst?: string }).textFirst], [0, 'none']);
  assert.doesNotMatch(describeJournalEntry(hot, tr), /声音设备|字没有等声音/, 'a hot device says nothing extra');
  assert.equal('deviceMs' in old || 'textFirst' in old, false);
  assert.deepEqual(readJournalLine(JSON.stringify(slow)), slow, 'the line reads back through the whitelist');
  assert.equal('textFirst' in buildJournalEntry({ ...lines[0], textFirst: 'words' } as never, 1)!, false, 'an unknown word is dropped');
  assert.equal('deviceMs' in buildJournalEntry({ ...lines[0], deviceMs: -3 } as never, 1)!, false, 'a bad number is dropped');
});
