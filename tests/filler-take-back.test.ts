// Her "嗯" when you go on talking (docs/claude/2026-12-27-voice-walk.md, 3): not heard yet, it is taken back; only just begun, it fades; half over, it ends by
// itself. At the end of a sentence it comes as often, and as soon, as before. The real microphone code, scheduler and player on one made-up clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallFillerScheduler, TAKE_BACK_FADE_MS, TAKE_BACK_MS } from '../src/voice/voice-call/filler-scheduler';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { FillerPlayer } from '../src/voice/voice-call/filler-player';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { mic } from './helpers/call-mic';

const LONG_MS = 450, BLOCK = 4096, RATE = 48000, BLOCK_MS = BLOCK / RATE * 1000;
interface Heard { from: number; to: number; faded: number | null }
/** She talks with somebody who speaks at these times (ms). `device`: how long the sound device takes to open. */
async function talk(speech: [number, number][], { device = 0, delay = VOICE_CALL_KNOBS.filler.delayMs, blip = [] as [number, number][], until = 0 } = {}): Promise<{ heard: Heard[]; due: number[] }> {
  const heard: Heard[] = [], due: number[] = [], timers: { at: number; fn: () => void }[] = []; let live: { end: number; stopped: boolean; one: Heard } | null = null;
  const later = (fn: () => void, ms: number) => { const one = { at: performance.now() + ms, fn }; timers.push(one); return one; };
  const context = { sampleRate: 24000, get currentTime() { return performance.now() / 1000; }, baseLatency: 0, outputLatency: 0, destination: {},
    createBuffer: (_: number, length: number) => ({ length, getChannelData: () => new Float32Array(length) }),
    createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime(_: number, at: number) { if (live) live.one.faded = Math.round(at * 1000 - performance.now()); } }, connect() {}, disconnect() {} }),
    createBufferSource: () => { const one: Heard = { from: 0, to: 0, faded: null }, node = { buffer: null, onended: null as (() => void) | null, connect() {}, disconnect() {},
      start() { one.from = performance.now(); one.to = one.from + LONG_MS; heard.push(one); live = { end: one.to, stopped: false, one }; later(() => { if (one.to === one.from + LONG_MS) node.onended?.(); }, LONG_MS); },
      stop(at: number) { one.to = at * 1000; later(() => node.onended?.(), at * 1000 - performance.now()); } }; return node; } };
  let rest: number[] = [];
  const probe = async (samples: Float32Array, rate: number) => { const size = Math.round(rate * 0.032), out: number[] = []; rest.push(...samples); for (; rest.length >= size; rest = rest.slice(size)) out.push(Math.max(...rest.slice(0, size)) > 0.05 ? 0.9 : 0.01); return out; };
  let scheduler!: CallFillerScheduler;
  await mic(async m => {
    const player = new FillerPlayer({ acquire: () => new Promise(resolve => { later(() => resolve({ context, release() {} }), device); }) } as never, () => ({ enabled: true, volume: 1 }) as never);
    player.use('fish', 'v'); for (const id of ['mm', 'wu'] as const) player.clips.set(id, new Float32Array(24 * LONG_MS));
    let turn = 0;
    scheduler = new CallFillerScheduler({ choose: async last => { due.push(performance.now()); return { id: last === 'mm' || turn++ % 2 ? 'wu' : 'mm', delayMs: delay }; },
      player: { play: id => { m.media.setEchoGuard(true); return player.play(id).then(started => { if (!started) m.media.setEchoGuard(false); void started?.ended.then(() => m.media.setEchoGuard(false)); return started; }); }, stop: ms => { player.stop(ms); m.media.setEchoGuard(false); } },
      replyBusy: () => false, beginning: () => m.media.beginning, timers: { set: later, clear: one => { const at = timers.indexOf(one as never); if (at >= 0) timers.splice(at, 1); } } });
    m.media.setCall(VOICE_CALL_KNOBS);
    const start = performance.now(), end = start + Math.max(until, ...speech.map(one => one[1])) + 2500, sounds = [...speech, ...blip];
    for (let block = start; block < end; block += BLOCK_MS) {
      const samples = Float32Array.from({ length: BLOCK }, (_, i) => { const t = block - start + i / RATE * 1000; return sounds.some(([a, b]) => t >= a && t < b) ? 0.2 * Math.sin(t * 1.5) : 0; });
      for (;;) { // what is due before this block is complete
        const next = timers.filter(one => one.at <= block + BLOCK_MS).sort((a, b) => a.at - b.at)[0]; if (!next) break;
        timers.splice(timers.indexOf(next), 1); const now = Math.max(performance.now(), next.at); Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => now } }); next.fn(); await m.settle();
      }
      const now = block + BLOCK_MS; Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => now } });
      m.media.pushVoicePcm(samples, RATE, now); await m.settle();
    }
    for (const one of heard) { one.from -= start; one.to -= start; }
  }, true, { callVad: { ready: true, start() {}, stop() {}, probe }, onCallEvent: (event: { type: string; quietMs: number }) => { if (event.type === 'voiced') scheduler.spoke(); else if (event.type === 'pause') scheduler.paused(event.quietMs); } } as never);
  return { heard, due };
}

test('at the end of a sentence: every pause gets its sound, as long as it is, and none later than its time', async () => {
  // Ten sentences, each after her sound had all its time; the turn is over when she has answered, here simply by the next one's own beginning.
  let sounds = 0;
  for (const length of [700, 820, 950, 1100, 1300, 1450, 1600, 1900, 2300, 2700]) {
    const { heard } = await talk([[200, 200 + length]]);
    assert.equal(heard.length, 1, `${length} ms`); assert.equal(Math.round(heard[0]!.to - heard[0]!.from), LONG_MS, 'whole');
    assert.ok(heard[0]!.from - (200 + length) <= VOICE_CALL_KNOBS.filler.delayMs + 2 * BLOCK_MS, `${heard[0]!.from - 200 - length} ms after the last word`);
    sounds += heard.length;
  }
  assert.equal(sounds, 10);
});

test('you go on before it is heard: it is not heard, and the end of what you say gets it instead', async () => {
  const first = (await talk([[200, 1200]])).heard[0]!.from; // when it would sound
  for (const early of [400, 200, 120, 100, 60]) { // the walk's own: 100 ms before it
    const again = first - early, { heard } = await talk([[200, 1200], [again, again + 900]]);
    assert.equal(heard.length, 1, `${early} ms before it: ${JSON.stringify(heard)}`); assert.ok(heard[0]!.from > again + 900, `${early} ms before it`);
    assert.equal(heard[0]!.faded, null);
  }
});

test('the sentence was cut already, and you begin again: it waits until that is certain', async () => {
  const delay = 1500, first = (await talk([[200, 1200]], { delay })).heard[0]!.from;
  for (const early of [170, 130, 100]) {
    const again = first - early, { heard } = await talk([[200, 1200], [again, again + 900]], { delay });
    assert.ok(heard.every(one => one.from > again + 900), `${early} ms before it: ${JSON.stringify(heard)}`); assert.equal(heard.length, 1);
  }
  // A cough of one window: nobody talks; it comes, a moment later at most.
  const { heard } = await talk([[200, 1200]], { delay, blip: [[first - 90, first - 40]] });
  assert.equal(heard.length, 1); assert.ok(heard[0]!.from - first <= 170, String(heard[0]!.from - first)); assert.equal(Math.round(heard[0]!.to - heard[0]!.from), LONG_MS);
});

test('it has only just begun: it fades; half over: it ends by itself', async () => {
  const first = (await talk([[200, 1200]])).heard[0]!.from; let faded = 0, whole = 0;
  for (const after of [-40, -20, 0, 20, 60, 120, 200, 300]) {
    const again = first + after, { heard } = await talk([[200, 1200], [again, again + 900]]), [one, next] = heard;
    const long = Math.round(one!.to - one!.from);
    if (one!.from > again + 900) continue; // taken back before it was heard
    if (one!.faded === null) { whole++; assert.equal(long, LONG_MS, `${after}`); assert.ok(after > 0); }
    else { faded++; assert.equal(one!.faded, TAKE_BACK_FADE_MS, 'softly'); assert.ok(long <= TAKE_BACK_MS + TAKE_BACK_FADE_MS + 6, `${after}: ${long}`); assert.ok(next && next.from > again + 900, 'and the end of the sentence still gets one'); }
  }
  assert.ok(faded >= 2 && whole >= 2, `${faded} faded, ${whole} whole`);
});

test('the sound device is still opening when you go on: it never sounds', async () => {
  const first = (await talk([[200, 1200]], { device: 300 })).heard[0]!.from, again = first - 250;
  const { heard } = await talk([[200, 1200], [again, again + 900]], { device: 300 });
  assert.equal(heard.length, 1); assert.ok(heard[0]!.from > again + 900);
});

test('the system voice: what it has not begun is taken out of its queue, what was handed after it or sounds already is left alone', async () => {
  const g = globalThis as Record<string, any>, before = { s: g.speechSynthesis, u: g.SpeechSynthesisUtterance, w: g.window };
  let cancelled = 0; const said: any[] = [], engine = { speaking: false, pending: true, getVoices: () => [], speak(one: any) { said.push(one); }, cancel() { cancelled++; } };
  g.speechSynthesis = engine; g.SpeechSynthesisUtterance = class { constructor(public text: string) {} }; g.window = { ...before.w, speechSynthesis: engine };
  try {
    const { handToSystemEngine } = await import('../src/voice/system-engine');
    const player = new FillerPlayer({} as never, () => ({ enabled: true, volume: 1, rate: 1, voiceURI: '' }) as never);
    await player.play('mm'); player.stop(TAKE_BACK_FADE_MS); assert.equal(cancelled, 1, 'not begun');
    await player.play('mm'); engine.speaking = true; said.at(-1).onstart(); player.stop(); assert.equal(cancelled, 1, 'begun');
    engine.speaking = false; await player.play('mm'); handToSystemEngine({} as never); player.stop(); assert.equal(cancelled, 1, 'her reply came after it');
    // The scheduler: once the engine began it, it is left to end.
    let stops = 0, begin!: () => void; const timers: (() => void)[] = [];
    const s = new CallFillerScheduler({ choose: async () => ({ id: 'mm', delayMs: 0 }), replyBusy: () => false, now: () => 0, timers: { set: fn => timers.push(fn), clear() {} },
      player: { play: async () => ({ ended: new Promise(() => {}), began: new Promise<void>(resolve => { begin = resolve; }) }), stop: () => { stops++; } } });
    const flush = () => new Promise(resolve => setImmediate(resolve));
    s.paused(0); await flush(); timers.pop()!(); await flush(); begin(); await flush(); s.spoke(); assert.equal(stops, 0);
  } finally { g.speechSynthesis = before.s; g.SpeechSynthesisUtterance = before.u; g.window = before.w; }
});

test('the device opens late: one taken back, the next one sounds: the echo guard is up while it sounds', async () => {
  const opened: (() => void)[] = [], guard: boolean[] = []; let sounding = 0;
  const context = { destination: {}, currentTime: 0, createBuffer: () => ({ getChannelData: () => new Float32Array(9999) }), createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }), createBufferSource: () => ({ connect() {}, disconnect() {}, start() { sounding++; }, stop() {}, buffer: null, onended: null }) };
  const cc: any = new CallControls({ windowKind: 'controls', audio: { acquire: () => new Promise(done => opened.push(() => done({ context, release() {} }))), duck() {}, sinkChanged() {} }, voice: () => ({ enabled: true, volume: 1, rate: 1, voiceURI: '' }), media: () => ({ setEchoGuard: (on: boolean) => { guard.push(on); }, setCall() {}, beginning: false }), api: { noteJournalFact: async () => {} }, replyBusy: () => false, notify() {} } as any);
  cc.player.provider = 'fish'; cc.player.clips.set('en', new Float32Array(9600)); cc.pick = async () => ({ id: 'en', delayMs: 0 });
  const wait = () => new Promise(d => setTimeout(d, 15)); // pause-ok: a few turns of the event loop, nothing is measured
  cc.scheduler.paused(0); await wait(); cc.scheduler.spoke(); await wait(); cc.scheduler.paused(0); await wait();
  for (const go of opened.splice(0)) { go(); await wait(); }
  assert.equal(sounding, 1); assert.equal(guard.at(-1), true, 'her sound is in the room and the microphone does not know it');
});
