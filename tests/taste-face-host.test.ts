/** 尝出味道的脸, the host: the recognised taste goes to her face about when her line comes, once per bite; the reaction wiring picks and sends it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEED_FACE_LINE_WAIT_MS, FeedRecognitionHost, type FeedRecognitionHostOptions } from '../electron/senses/feed-recognition/host';
import { createReactions, type ReactionMoodPort } from '../electron/mood/reactions/wiring';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';
import { readTasteFaceCue } from '../shared/behaviors/taste-face';

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const look = (liking: string) => `{"edible":true,"name":"苦瓜","category":"正餐","liking":"${liking}","summary":"是一盘苦瓜"}`;

function rig(over: Partial<FeedRecognitionHostOptions> = {}) {
  const state = { now: 1_000_000, look: look('不爱吃'), available: true, line: (): Promise<string> => Promise.resolve('{"text":"……谢谢。"}') };
  const faces: string[][] = [];
  const timers = new Map<number, { at: number; callback: () => void }>();
  let next = 1, bites = 0;
  let food = { sessionId: 'b0', characterId: 'gene', at: state.now, delta: null };
  const host: FeedRecognitionHost = new FeedRecognitionHost({
    store: { get recognize() { return true; }, note: () => 0, fed: () => [], last: () => null },
    acceptedFood: () => food, character: () => ({ id: 'gene', persona: '', language: '' }), moodLabel: () => '', moodContext: () => '', moodPhase: () => 'idle',
    lift: () => {}, identity: () => 's', shrink: bytes => ({ dataUrl: 'data:image/jpeg;base64,AA', width: 1, height: 1, bytes: bytes.length }),
    recognize: () => Promise.resolve(state.look), line: () => state.line(), available: () => state.available, recording: () => true, free: () => true,
    publish: message => { queueMicrotask(() => host.done(true, { id: message.id, shown: true })); return true; }, speechStyle: () => {}, archive: async () => {},
    face: (...args) => { faces.push(args); },
    clock: () => state.now,
    timers: { set: (callback, ms) => { const id = next++; timers.set(id, { at: state.now + ms, callback }); return id; }, clear: handle => { timers.delete(handle as number); } },
    ...over,
  });
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const advance = async (ms: number) => {
    const end = state.now + ms;
    await flush();
    while (state.now < end) {
      state.now = Math.min(end, state.now + 50);
      for (const [id, timer] of [...timers]) if (timer.at <= state.now) { timers.delete(id); timer.callback(); }
      await flush();
    }
  };
  const bite = () => { food = { sessionId: `b${++bites}`, characterId: 'gene', at: state.now, delta: null }; return host.accept(true, { sessionId: food.sessionId, image: JPEG }); };
  return { state, faces, advance, bite };
}

test('the taste reaches her face once, with her line; loved, disliked and not food only', async () => {
  const r = rig();
  await r.bite();
  await r.advance(3_000);
  assert.deepEqual(r.faces, [['gene', 'b1', 'disliked']]);
  r.state.look = look('爱吃'); await r.bite(); await r.advance(3_000);
  r.state.look = '{"edible":false,"name":"","category":"不是吃的","liking":"不知道","summary":"不是吃的"}'; await r.bite(); await r.advance(3_000);
  r.state.look = look('一般'); await r.bite(); await r.advance(3_000);
  assert.deepEqual(r.faces.map(face => face[2]), ['disliked', 'loved', 'notFood']);
});

test('a slow or missing line does not hold her face back; no Claude for the line still shows it', async () => {
  const slow = rig();
  slow.state.line = () => new Promise<string>(() => {});
  await slow.bite();
  await slow.advance(FEED_FACE_LINE_WAIT_MS - 500);
  assert.equal(slow.faces.length, 0);
  await slow.advance(1_000);
  assert.equal(slow.faces.length, 1);
  let asked = 0;
  const off = rig({ available: () => ++asked === 1 });
  await off.bite();
  await off.advance(3_000);
  assert.equal(off.faces.length, 1);
});

test('the reaction wiring picks by her and sends the cue to the stage, whatever the 新的反应方式 switch; not while asleep', async () => {
  const view = { characterId: 'gene', expressions: true, parameters: structuredClone(DEFAULT_MOOD_PARAMETERS), fatigue: { phase: 'awake' },
    snapshot: { primary: 'calm', values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, phase: 'idle', intensity: { ...DEFAULT_MOOD_PARAMETERS.intensity, expression: 50 }, blush: null } } as unknown as MoodView;
  const mood: ReactionMoodPort = { get: () => view, isTestMoodActive: () => false, setReactionPort: () => {}, reactionBlush: () => ({ done: true }), lift: () => {} };
  const cues: unknown[] = [];
  const app = createReactions({ directory: () => null, defaultEnabled: false, mood: () => mood, persona: () => '', petVisible: () => true, available: () => true, // no-pet-ok: petVisible is the existing option name of createReactions
    actions: () => null, stage: cue => { cues.push(cue); return true; }, ask: async () => '{}' });
  app.taste('gene', 'snack-1-1', 'loved');
  app.taste('gene', 'snack-1-2', 'loved');
  app.taste('someone-else', 'snack-1-3', 'loved');
  (view as { fatigue: { phase: string } }).fatigue.phase = 'asleep';
  app.taste('gene', 'snack-1-4', 'loved');
  const read = cues.map(readTasteFaceCue);
  assert.deepEqual(read.map(cue => cue?.id), ['taste-snack-1-1', 'taste-snack-1-2']);
  assert.notEqual(read[0]!.way, read[1]!.way);
  await app.dispose();
});

test('a slow line for an older bite, or another character by then: no face for it', async () => {
  const r = rig();
  r.state.line = () => new Promise<string>(() => {});
  await r.bite();
  await r.advance(1_000);
  r.state.look = look('爱吃');
  await r.bite();
  await r.advance(FEED_FACE_LINE_WAIT_MS + 1_000);
  assert.deepEqual(r.faces.map(face => face[1]), ['b2']);
});

test('while she is busy the face waits with the line, and comes as it is shown', async () => {
  let free = false;
  const r = rig({ free: () => free });
  await r.bite();
  await r.advance(FEED_FACE_LINE_WAIT_MS + 9_000);
  assert.equal(r.faces.length, 0, 'still reading a reply: the face is not spent');
  free = true;
  await r.advance(500);
  assert.equal(r.faces.length, 1);
  for (const line of ['{"text":""}', 'nonsense']) {
    let later = false;
    const q = rig({ free: () => later });
    q.state.line = () => Promise.resolve(line);
    await q.bite();
    await q.advance(8_000);
    assert.equal(q.faces.length, 0);
    later = true;
    await q.advance(500);
    assert.equal(q.faces.length, 1, line);
  }
});

test('a slow line while she is busy: the face does not go ahead of it', async () => {
  const r = rig({ free: () => false });
  r.state.line = () => new Promise<string>(() => {});
  await r.bite();
  await r.advance(FEED_FACE_LINE_WAIT_MS + 2_000);
  assert.equal(r.faces.length, 0);
});
