// Her short sounds in a call belong to the voice of the character who is there now (src/voice/voice-call/call-controls.ts; found by reading,
// DeepSeek 2026-12-11, reproduced here). A change of character named the new voice before its clips had come, and the old one's clips
// stayed playable until then: the new character could answer "嗯" in the old one's voice. Every read of the clips is held by the test;
// the sound device only records what it is given. No voice is made and nothing is heard.
// 2026-12-14: her short sounds are brought to her loudness before they play (src/voice/loudness/), so a clip is told apart by its length, not by its level.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { CallControls } from '../src/voice/voice-call/call-controls';

type Voice = { key: string; provider: string; paid: boolean; level: number };
const OLD: Voice = { key: 'old', provider: 'bailian', paid: true, level: 0.25 }, NEW: Voice = { key: 'new', provider: 'bailian', paid: true, level: 0.5 };
const THIRD: Voice = { key: 'third', provider: 'fish', paid: true, level: 0.75 };
const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true };
const settle = async (ms = 0) => { for (let i = 0; i < 6; i++) await new Promise(done => setTimeout(done, ms)); };

async function call(t: TestContext, first: Voice, delayMs = 0) {
  let now = first, ready = true, changed: (view: unknown) => void = () => {}, held = false, openDevice: (() => void) | null = null, slowDevice = false;
  const view = (on = true) => ({ on, owner: 'controls', since: 1, ended: null, fillers: { provider: now.provider, paid: now.paid, ready, missing: ready ? 0 : 7, voiceKey: now.key } });
  const loads: { voice: Voice; arrive(): void; fail(): void }[] = [], played: number[] = [], stops: number[] = [], clipsOf = (of: Voice) => {
    const pcm = Buffer.from(new Int16Array(2_400 + Math.round(of.level * 400)).fill(Math.round(of.level * 32768)).buffer).toString('base64');
    return { voiceKey: of.key, provider: of.provider, clips: { mm: pcm, en: pcm } };
  };
  const answers: Record<string, () => unknown> = {
    getVoiceCall: () => view(), voiceCallFiller: () => ready ? { id: 'mm', delayMs, voiceKey: now.key } : null,
    voiceCallFillerClips: () => { const of = now; return held ? new Promise((resolve, reject) => loads.push({ voice: of, arrive: () => resolve(clipsOf(of)), fail: () => reject(Error('gone')) })) : clipsOf(of); },
  };
  const api = new Proxy({}, { get: (_t, name: string) => (listener: never) => { if (name === 'onVoiceCall') { changed = listener; return () => {}; } return Promise.resolve(answers[name]?.() ?? null); } });
  const context = { currentTime: 0, baseLatency: 0, outputLatency: 0, destination: {},
    createBuffer(_c: number, frames: number, rate: number) { const samples = new Float32Array(frames); return { samples, duration: frames / rate, getChannelData: () => samples }; },
    createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }),
    createBufferSource() { const source = { buffer: null as { samples: Float32Array } | null, onended: null, connect() {}, disconnect() {}, start() { played.push(Math.round((source.buffer!.samples.length - 2_400) / 400 * 100) / 100); }, stop() { stops.push(played.length); } }; return source; } };
  const audio = { acquire: () => slowDevice ? new Promise(done => { openDevice = () => done({ context, release() {} }); }) : Promise.resolve({ context, release() {} }), duck() {}, sinkChanged() {} };
  const controls = new CallControls({ windowKind: 'controls', api: api as never, audio: audio as never, voice: () => voice, media: () => ({ setCall() {}, setEchoGuard() {} }) as never, replyBusy: () => false, notify() {} });
  t.after(() => changed(view(false)));
  await controls.init(null);
  await settle();
  return { loads, played, stops,
    /** Another character is there now; the window is told (the host's voiceChanged()). */
    switchTo(next: Voice, options: { hold?: boolean; ready?: boolean } = {}) { now = next; held = options.hold === true; ready = options.ready !== false; changed(view()); },
    /** The user stopped talking: she may make one short sound for this turn. */
    async turn() { controls.heard({ type: 'voiced', at: 0 } as never); controls.replySound(false); controls.heard({ type: 'voiced', at: 0 } as never); controls.heard({ type: 'pause', quietMs: 0 } as never); await settle(); },
    set slowDevice(on: boolean) { slowDevice = on; }, openDevice: () => openDevice?.() };
}

test('the new character is there and her clips are still being read: no sound at all, never the old one\'s; hers once they are here', async t => {
  const world = await call(t, OLD);
  await world.turn();
  assert.deepEqual(world.played, [OLD.level], 'the old character\'s own sound, before the change');
  world.switchTo(NEW, { hold: true });
  await settle();
  assert.equal(world.loads.length, 1);
  await world.turn();
  assert.deepEqual(world.played, [OLD.level], 'nothing while the new clips are on their way');
  world.loads[0].arrive();
  await settle();
  await world.turn();
  assert.deepEqual(world.played, [OLD.level, NEW.level]);
});

test('a sound already chosen, already waiting for the device or already sounding in the old voice goes with her', async t => {
  const chosen = await call(t, OLD, 1_500);
  await chosen.turn(); // picked, its moment is 1.5 s away
  chosen.switchTo(NEW, { hold: true });
  await settle(300);
  assert.deepEqual(chosen.played, [], 'the pick was the old character\'s');

  const opening = await call(t, OLD);
  opening.slowDevice = true;
  await opening.turn();
  opening.switchTo(NEW, { hold: true });
  opening.openDevice();
  await settle();
  assert.deepEqual(opening.played, [], 'the device opened after the change: not even a blip');

  const sounding = await call(t, OLD);
  await sounding.turn();
  sounding.switchTo(NEW, { hold: true });
  assert.deepEqual([sounding.played, sounding.stops], [[OLD.level], [1]], 'the one that sounds is faded out at once');
});

test('two changes in a row: clips that come late for the character in between change nothing', async t => {
  const world = await call(t, OLD);
  world.switchTo(NEW, { hold: true });
  world.switchTo(THIRD, { hold: true });
  await settle();
  const [second, third] = world.loads;
  assert.deepEqual([second.voice.key, third.voice.key], ['new', 'third']);
  third.arrive(); await settle();
  second.arrive(); await settle();
  await world.turn();
  assert.deepEqual(world.played, [THIRD.level]);
  // The same with a late failure: it must not throw away what is right.
  const other = await call(t, OLD);
  other.switchTo(NEW, { hold: true }); other.switchTo(THIRD, { hold: true });
  await settle();
  other.loads[1].arrive(); await settle();
  other.loads[0].fail(); await settle();
  await other.turn();
  assert.deepEqual(other.played, [THIRD.level]);
});

test('a paid voice whose clips were never made is silent, and the same voice told again keeps its clips', async t => {
  const world = await call(t, OLD);
  world.switchTo(OLD, { hold: true });
  await settle();
  assert.equal(world.loads.length, 0, 'nothing is read again for the same voice');
  await world.turn();
  assert.deepEqual(world.played, [OLD.level]);
  world.switchTo(NEW, { ready: false });
  await settle();
  await world.turn();
  assert.deepEqual(world.played, [OLD.level]);
});
